import type {
    HTDCAbstractNode,
    HTDCBibliographyEntryNode,
    HTDCBibliographyNode,
    HTDCBibtexEntryType,
    HTDCBlockNode,
    HTDCBlockquoteNode,
    HTDCCodeBlockNode,
    HTDCExtensionNode,
    HTDCFigureNode,
    HTDCFootnoteNode,
    HTDCHeadingNode,
    HTDCImageNode,
    HTDCInlineNode,
    HTDCListItemNode,
    HTDCListNode,
    HTDCListType,
    HTDCMeta,
    HTDCParagraphNode,
    HTDCSectionNode,
    HTDCTableCellNode,
    HTDCTableNode,
    HTDCTableOfContentsNode,
    HTDCTableRowNode,
    HTDCTableSectionNode,
} from "@htdc/schema/types";

import {
    blockquoteConfig,
    captionConfig,
    codeBlockConfig,
    headingConfig,
    imageConfig,
    listConfig,
    nodeConfig,
    sectionConfig,
    splitConfig,
    tableCellConfig,
    tableOfContentsConfig,
} from "./config.js";
import { DEFAULT_IMAGE_WIDTH } from "./defaults.js";
import {
    listItemContents,
    parseInline,
    type HTDCDocument,
} from "./document/index.js";
import type { ConfigValue, DirectiveConfig } from "./parser/types.js";
import { HTDC_SCHEMA_VERSION } from "./schema.js";

export type HTDCHeadingLevel = 1 | 2 | 3 | 4;

export interface ImgConfig {
    title?: string;
    width?: number;
    [key: string]: ConfigValue | undefined;
}

/**
 * One table cell for the builder: inline source text, inline nodes, or an
 * object with mixed contents (leading inline nodes, then flow blocks),
 * a header flag, and cell config (`scope`, `colspan`, `rowspan`, …).
 */
export type TableCellInput =
    | string
    | HTDCInlineNode[]
    | {
        contents: string | Array<HTDCInlineNode | HTDCBlockNode>;
        header?: boolean;
        config?: DirectiveConfig;
    };

const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;
const BIBLIOGRAPHY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:+/-]*$/;
const EXTENSION_PART_PATTERN = /^[a-z0-9-]+$/;

type ContainerNode =
    | HTDCSectionNode
    | HTDCAbstractNode
    | HTDCBlockquoteNode
    | HTDCFigureNode
    | HTDCFootnoteNode;

type Frame =
    | { kind: "root"; contents: HTDCBlockNode[] }
    | { kind: "container"; name: string; node: ContainerNode }
    | { kind: "list"; node: HTDCListNode; currentItem?: HTDCListItemNode }
    | { kind: "table"; node: HTDCTableNode; group?: HTDCTableSectionNode }
    | { kind: "bibliography"; node: HTDCBibliographyNode };

/**
 * Chainable builder for an {@link HTDCDocument}.
 *
 * ```ts
 * const doc = new HTDC()
 *   .title("A Short Paper")
 *   .h1("Introduction")
 *   .p("Hello, *world*.");
 *
 * doc.fileName = "paper";
 * const document = doc.toDocument();
 * ```
 *
 * Containers (`section`, `abstract`, `blockquote`, `figure`, `footnote`,
 * lists, tables, bibliography) route subsequently added blocks into
 * themselves until their matching `end…` method is called. Inline source
 * text uses the same markup as `.htdc` files (`*italic*`, `**bold**`,
 * `` `code` ``, `[text](href)`, `@ref[id]`, `@cite[key]`, `@fn[id]`, …).
 */
export class HTDC {
    /** Base name declared by `/filename`. */
    public fileName: string | undefined;

    private meta: Partial<HTDCMeta>;
    private root: HTDCBlockNode[] = [];
    private frames: Frame[] = [{ kind: "root", contents: this.root }];

    constructor(meta?: Partial<HTDCMeta>) {
        this.meta = { ...meta };
        if (meta?.filename !== undefined) this.fileName = meta.filename;
    }

    #top(): Frame {
        return this.frames[this.frames.length - 1];
    }

    #contents(): unknown[] {
        const frame = this.#top();
        if (frame.kind === "root") return frame.contents;
        if (frame.kind === "container") return frame.node.contents;
        if (frame.kind === "list") {
            if (!frame.currentItem) {
                throw new Error(
                    "A block inside a list must follow a list item; call item() first.",
                );
            }
            return frame.currentItem.contents;
        }
        throw new Error(`Blocks cannot be placed directly inside a ${frame.kind}.`);
    }

    #push(node: HTDCBlockNode) {
        (this.#contents() as HTDCBlockNode[]).push(node);
        return this;
    }

    #begin(name: string, node: ContainerNode) {
        this.#push(node);
        this.frames.push({ kind: "container", name, node });
        return this;
    }

    #end(name: string) {
        const frame = this.#top();
        if (frame.kind !== "container" || frame.name !== name) {
            throw new Error(
                `Cannot end ${name}: the open container is `
                + `${frame.kind === "container" ? frame.name : frame.kind}.`,
            );
        }
        if (frame.node.contents.length === 0) {
            throw new Error(`A ${name} must contain at least one block before it ends.`);
        }
        this.frames.pop();
        return this;
    }

    #assertContainersHaveContent(nodes: HTDCBlockNode[]) {
        for (const node of nodes) {
            switch (node.type) {
                case "section":
                case "abstract":
                case "blockquote":
                case "figure":
                case "footnote":
                    if (node.contents.length === 0) {
                        throw new Error(`A ${node.type} must contain at least one block.`);
                    }
                    this.#assertContainersHaveContent(node.contents);
                    break;
                case "list":
                    if (node.contents.length === 0) {
                        throw new Error("A list must contain at least one list item.");
                    }
                    for (const item of node.contents) {
                        this.#assertContainersHaveContent(
                            item.contents.filter(
                                (child) => child.type !== "text"
                                    && child.type !== "ref"
                                    && child.type !== "citation"
                                    && child.type !== "footnoteRef"
                                    && child.type !== "lineBreak",
                            ) as HTDCBlockNode[],
                        );
                    }
                    break;
                case "table":
                    this.#assertTableValid(node);
                    break;
                case "bibliography":
                    if (node.contents.length === 0) {
                        throw new Error("A bibliography must contain at least one entry.");
                    }
                    break;
                default:
                    break;
            }
        }
    }

    #assertTableValid(node: HTDCTableNode) {
        const groups = node.contents;
        const heads = groups.filter((group) => group.type === "tableHead");
        const bodies = groups.filter((group) => group.type === "tableBody");
        const feet = groups.filter((group) => group.type === "tableFoot");
        if (bodies.length === 0) {
            throw new Error("A table must contain at least one body row.");
        }
        if (heads.length > 1 || (heads.length === 1 && groups[0].type !== "tableHead")) {
            throw new Error("A table may have one head group, and it must come first.");
        }
        if (feet.length > 1 || (feet.length === 1 && groups[groups.length - 1].type !== "tableFoot")) {
            throw new Error("A table may have one foot group, and it must come last.");
        }
        for (const group of groups) {
            if (group.contents.length === 0) {
                throw new Error(`A table ${group.type} group must contain at least one row.`);
            }
            for (const row of group.contents) {
                if (row.contents.length === 0) {
                    throw new Error("A table row must contain at least one cell.");
                }
            }
        }
    }

    #heading(level: HTDCHeadingLevel, text: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const nodeHeadingConfig = headingConfig(rest, level);
        const contents = parseInline(text);

        const node: HTDCHeadingNode = {
            type: `heading${level}` as HTDCHeadingNode["type"],
            contents: contents.length > 0 ? contents : [{ type: "text", value: text }],
            ...(id === undefined ? {} : { id }),
            ...(nodeHeadingConfig === undefined ? {} : { config: nodeHeadingConfig }),
        };

        return this.#push(node);
    }

    /**
     * Start a new section. Content added afterwards goes inside it until
     * {@link endSection} is called or another section starts. The name
     * becomes the section ID when it matches the HTDC Schema ID syntax and
     * no explicit `id` is supplied in `config`. Nested pagination options
     * go in `config.pagination`, e.g.
     * `{ pagination: { break: "newPage", numbering: { start: 1 } } }`.
     */
    section(name: string, config: DirectiveConfig = {}) {
        const frame = this.#top();
        if (frame.kind === "container" && frame.name === "section") {
            this.#end("section");
        }

        const { id, config: rest } = splitConfig(config);
        const sectionId = id ?? (ID_PATTERN.test(name) ? name : undefined);
        const nodeSectionConfig = sectionConfig(
            sectionId === undefined && name !== ""
                ? { ...(rest ?? {}), id: name }
                : rest,
        );

        const section: HTDCSectionNode = {
            type: "section",
            ...(sectionId === undefined ? {} : { id: sectionId }),
            contents: [],
            ...(nodeSectionConfig === undefined ? {} : { config: nodeSectionConfig }),
        };

        return this.#begin("section", section);
    }

    /** Return to the enclosing container after a section. */
    endSection() {
        return this.#end("section");
    }

    /** Start an abstract container. */
    beginAbstract(config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const nodeConfigValue = nodeConfig(rest);
        return this.#begin("abstract", {
            type: "abstract",
            contents: [],
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        });
    }

    endAbstract() {
        return this.#end("abstract");
    }

    /** Add an abstract holding one paragraph of inline source text. */
    abstract(text: string, config: DirectiveConfig = {}) {
        return this.beginAbstract(config).p(text).endAbstract();
    }

    /** Start a blockquote container, optionally with an attribution. */
    beginBlockquote(config: DirectiveConfig | string = {}) {
        const options = typeof config === "string" ? { attribution: config } : config;
        const { id, config: rest } = splitConfig(options);
        const nodeConfigValue = blockquoteConfig(rest);
        return this.#begin("blockquote", {
            type: "blockquote",
            contents: [],
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        });
    }

    endBlockquote() {
        return this.#end("blockquote");
    }

    /** Add a blockquote holding one paragraph of inline source text. */
    blockquote(text: string, config: DirectiveConfig | string = {}) {
        return this.beginBlockquote(config).p(text).endBlockquote();
    }

    /** Start a figure container with an optional caption. */
    beginFigure(caption?: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const captionText = caption
            ?? (typeof rest?.caption === "string" ? rest.caption : undefined);
        const nodeConfigValue = captionConfig(rest);
        return this.#begin("figure", {
            type: "figure",
            contents: [],
            ...(captionText === undefined || captionText.trim() === ""
                ? {}
                : { caption: parseInline(captionText) }),
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        });
    }

    endFigure() {
        return this.#end("figure");
    }

    /** Add a figure wrapping a single image. */
    figureImage(src: string, caption?: string, config: ImgConfig = {}) {
        const { title, width, ...figureOptions } = config;
        return this.beginFigure(caption, figureOptions as DirectiveConfig)
            .img(src, { title, width })
            .endFigure();
    }

    /** Start a footnote definition. The `id` is required by the schema. */
    beginFootnote(id: string, config: DirectiveConfig = {}) {
        if (!ID_PATTERN.test(id)) {
            throw new Error(
                `Invalid footnote id "${id}": ids must match [A-Za-z][A-Za-z0-9_-]*.`,
            );
        }
        if (this.frames.some(
            (frame) => frame.kind === "container" && frame.name === "footnote",
        )) {
            throw new Error("A footnote must not contain another footnote.");
        }
        const { config: rest } = splitConfig(config);
        const nodeConfigValue = nodeConfig(rest);
        return this.#begin("footnote", {
            type: "footnote",
            id,
            contents: [],
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        });
    }

    endFootnote() {
        return this.#end("footnote");
    }

    /** Add a footnote definition holding one paragraph of inline text. */
    footnote(id: string, text: string, config: DirectiveConfig = {}) {
        return this.beginFootnote(id, config).p(text).endFootnote();
    }

    title(text: string, _config: DirectiveConfig = {}) {
        this.meta.title = text;
        return this;
    }

    subtitle(text: string, _config: DirectiveConfig = {}) {
        this.meta.subtitle = text;
        return this;
    }

    author(name: string) {
        (this.meta.authors ??= []).push(name);
        return this;
    }

    authors(names: string[]) {
        this.meta.authors = [...names];
        return this;
    }

    date(value: string) {
        this.meta.date = value;
        return this;
    }

    lang(value: string) {
        this.meta.lang = value;
        return this;
    }

    keywords(...values: string[]) {
        this.meta.keywords = values;
        return this;
    }

    h1(text: string, config: DirectiveConfig = {}) {
        return this.#heading(1, text, config);
    }

    h2(text: string, config: DirectiveConfig = {}) {
        return this.#heading(2, text, config);
    }

    h3(text: string, config: DirectiveConfig = {}) {
        return this.#heading(3, text, config);
    }

    h4(text: string, config: DirectiveConfig = {}) {
        return this.#heading(4, text, config);
    }

    /** Add a paragraph from inline source text or ready inline nodes. */
    p(text: string | HTDCInlineNode[], config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const paragraphConfig = nodeConfig(rest);
        const node: HTDCParagraphNode = {
            type: "paragraph",
            contents: typeof text === "string" ? parseInline(text) : text,
            ...(id === undefined ? {} : { id }),
            ...(paragraphConfig === undefined ? {} : { config: paragraphConfig }),
        };

        return this.#push(node);
    }

    /** Add a generated table of contents. Entries resolve at render time. */
    toc(title?: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const titleText = title
            ?? (typeof rest?.title === "string" ? rest.title : undefined);
        const nodeConfigValue = tableOfContentsConfig(rest);
        const node: HTDCTableOfContentsNode = {
            type: "tableOfContents",
            ...(titleText === undefined || titleText.trim() === ""
                ? {}
                : { title: parseInline(titleText) }),
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        };
        return this.#push(node);
    }

    /** Add a verbatim code block, optionally with a language identifier. */
    code(value: string, languageOrConfig: string | DirectiveConfig = {}) {
        const options = typeof languageOrConfig === "string"
            ? { language: languageOrConfig }
            : languageOrConfig;
        const { id, config: rest } = splitConfig(options);
        const nodeConfigValue = codeBlockConfig(rest);
        const node: HTDCCodeBlockNode = {
            type: "codeBlock",
            value,
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        };
        return this.#push(node);
    }

    /** Add a thematic break between blocks. */
    thematicBreak(config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const nodeConfigValue = nodeConfig(rest);
        return this.#push({
            type: "thematicBreak",
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        });
    }

    /** Alias for {@link thematicBreak}. */
    hr(config: DirectiveConfig = {}) {
        return this.thematicBreak(config);
    }

    beginList(listType: HTDCListType, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const nodeListConfig = listConfig(rest, listType);
        const list: HTDCListNode = {
            type: "list",
            listType,
            contents: [],
            ...(id === undefined ? {} : { id }),
            ...(nodeListConfig === undefined ? {} : { config: nodeListConfig }),
        };

        this.#push(list);
        this.frames.push({ kind: "list", node: list });
        return this;
    }

    endList(listType: HTDCListType) {
        const frame = this.#top();
        if (frame.kind !== "list") {
            throw new Error(`Cannot end a ${listType} list: no list is open.`);
        }

        if (frame.node.listType !== listType) {
            throw new Error(
                `Cannot end a ${listType} list: the open list is ${frame.node.listType}.`,
            );
        }

        if (frame.node.contents.length === 0) {
            throw new Error("A list must contain at least one list item before it ends.");
        }

        this.frames.pop();
        return this;
    }

    item(text: string, config: DirectiveConfig = {}) {
        const frame = this.#top();
        if (frame.kind !== "list") {
            throw new Error("Cannot add a list item: no list is open. Call beginList() first.");
        }

        if (text.trim() === "") {
            throw new Error("A list item must contain non-whitespace text.");
        }

        const { id, config: rest } = splitConfig(config);
        const itemConfig = nodeConfig(rest);
        const item: HTDCListItemNode = {
            type: "listItem",
            contents: listItemContents(text, frame.node.listType),
            ...(id === undefined ? {} : { id }),
            ...(itemConfig === undefined ? {} : { config: itemConfig }),
        };

        frame.node.contents.push(item);
        frame.currentItem = item;
        return this;
    }

    /** Start a table with an optional caption. Add rows with {@link row}. */
    beginTable(caption?: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const captionText = caption
            ?? (typeof rest?.caption === "string" ? rest.caption : undefined);
        const nodeConfigValue = captionConfig(rest);
        const node: HTDCTableNode = {
            type: "table",
            contents: [],
            ...(captionText === undefined || captionText.trim() === ""
                ? {}
                : { caption: parseInline(captionText) }),
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        };
        this.#push(node);
        this.frames.push({ kind: "table", node });
        return this;
    }

    /** Alias for {@link beginTable}. */
    table(caption?: string, config: DirectiveConfig = {}) {
        return this.beginTable(caption, config);
    }

    endTable() {
        const frame = this.#top();
        if (frame.kind !== "table") {
            throw new Error("Cannot end a table: no table is open.");
        }
        this.#assertTableValid(frame.node);
        this.frames.pop();
        return this;
    }

    #tableGroup(type: HTDCTableSectionNode["type"], config: DirectiveConfig = {}) {
        const frame = this.#top();
        if (frame.kind !== "table") {
            throw new Error(`Cannot start a table ${type} group: no table is open.`);
        }
        const { id, config: rest } = splitConfig(config);
        const nodeConfigValue = nodeConfig(rest);
        const group = {
            type,
            contents: [],
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        } as HTDCTableSectionNode;
        frame.node.contents.push(group);
        frame.group = group;
        return this;
    }

    /** Start the table head row group. Rows added next are header rows. */
    head(config: DirectiveConfig = {}) {
        return this.#tableGroup("tableHead", config);
    }

    /** Start a table body row group. */
    body(config: DirectiveConfig = {}) {
        return this.#tableGroup("tableBody", config);
    }

    /** Start the table foot row group. */
    foot(config: DirectiveConfig = {}) {
        return this.#tableGroup("tableFoot", config);
    }

    /**
     * Add a table row. Cells are inline source text, inline nodes, or
     * `{ contents, header, config }` objects; cells in a head group are
     * header cells unless overridden. Rows added before any group go to an
     * implicit body group.
     */
    row(cells: TableCellInput[], config: DirectiveConfig = {}) {
        const frame = this.#top();
        if (frame.kind !== "table") {
            throw new Error("Cannot add a table row: no table is open. Call beginTable() first.");
        }
        if (cells.length === 0) {
            throw new Error("A table row must contain at least one cell.");
        }
        if (!frame.group) this.body();

        const group = (frame as { group: HTDCTableSectionNode }).group;
        const inHead = group.type === "tableHead";

        const cellNodes: HTDCTableCellNode[] = cells.map((cell) => {
            const input = typeof cell === "string" || Array.isArray(cell)
                ? { contents: cell }
                : cell;
            const header = input.header ?? inHead;
            const { id, config: rest } = splitConfig(input.config);
            const cellConfig = tableCellConfig(rest, header);
            const contents = typeof input.contents === "string"
                ? (input.contents.trim() === "" ? [] : parseInline(input.contents))
                : input.contents;
            return {
                type: header ? "tableHeaderCell" : "tableDataCell",
                contents,
                ...(id === undefined ? {} : { id }),
                ...(cellConfig === undefined ? {} : { config: cellConfig }),
            } as HTDCTableCellNode;
        });

        const { id, config: rest } = splitConfig(config);
        const rowConfig = nodeConfig(rest);
        const row: HTDCTableRowNode = {
            type: "tableRow",
            contents: cellNodes,
            ...(id === undefined ? {} : { id }),
            ...(rowConfig === undefined ? {} : { config: rowConfig }),
        };
        group.contents.push(row);
        return this;
    }

    /** Add a row of header cells. */
    headerRow(cells: TableCellInput[], config: DirectiveConfig = {}) {
        return this.row(
            cells.map((cell) => typeof cell === "string" || Array.isArray(cell)
                ? { contents: cell, header: true }
                : { ...cell, header: true }),
            config,
        );
    }

    /** Start a bibliography. Add entries with {@link entry}. */
    beginBibliography(config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const nodeConfigValue = nodeConfig(rest);
        const node: HTDCBibliographyNode = {
            type: "bibliography",
            contents: [],
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        };
        this.#push(node);
        this.frames.push({ kind: "bibliography", node });
        return this;
    }

    /** Alias for {@link beginBibliography}. */
    bibliography(config: DirectiveConfig = {}) {
        return this.beginBibliography(config);
    }

    endBibliography() {
        const frame = this.#top();
        if (frame.kind !== "bibliography") {
            throw new Error("Cannot end a bibliography: no bibliography is open.");
        }
        if (frame.node.contents.length === 0) {
            throw new Error("A bibliography must contain at least one entry before it ends.");
        }
        this.frames.pop();
        return this;
    }

    /** Add a BibTeX-based bibliography entry. Field values are plain strings. */
    entry(
        key: string,
        entryType: HTDCBibtexEntryType,
        fields: Record<string, string>,
        config: DirectiveConfig = {},
    ) {
        const frame = this.#top();
        if (frame.kind !== "bibliography") {
            throw new Error(
                "Cannot add a bibliography entry: no bibliography is open. "
                + "Call beginBibliography() first.",
            );
        }
        if (!BIBLIOGRAPHY_KEY_PATTERN.test(key)) {
            throw new Error(
                `Invalid bibliography key "${key}": keys must match `
                + "[A-Za-z0-9][A-Za-z0-9._:+/-]*.",
            );
        }
        if (Object.keys(fields).length === 0) {
            throw new Error(`Bibliography entry "${key}" needs at least one field.`);
        }

        const { id, config: rest } = splitConfig(config);
        const nodeConfigValue = nodeConfig(rest);
        const node: HTDCBibliographyEntryNode = {
            type: "bibliographyEntry",
            key,
            entryType,
            fields: { ...fields },
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        };
        frame.node.contents.push(node);
        return this;
    }

    /** Add a namespaced extension node with arbitrary JSON data. */
    extension(
        namespace: string,
        name: string,
        data?: unknown,
        config: DirectiveConfig = {},
    ) {
        if (!EXTENSION_PART_PATTERN.test(namespace) || !EXTENSION_PART_PATTERN.test(name)) {
            throw new Error(
                "Extension namespace and name must be lowercase [a-z0-9-] parts.",
            );
        }
        const { id, config: rest } = splitConfig(config);
        const nodeConfigValue = nodeConfig(rest);
        const node: HTDCExtensionNode = {
            type: "extension",
            namespace,
            name,
            ...(data === undefined ? {} : { data }),
            ...(id === undefined ? {} : { id }),
            ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
        };
        return this.#push(node);
    }

    img(src: string, config: ImgConfig = {}) {
        const { title, width: configWidth, ...rest } = config;
        const width = configWidth ?? DEFAULT_IMAGE_WIDTH;

        if (!Number.isFinite(width) || width <= 0 || width > 1) {
            throw new RangeError(
                `Image width must be greater than 0 and at most 1; received ${width}.`,
            );
        }

        const { id, config: options } = splitConfig(rest as DirectiveConfig);
        const node: HTDCImageNode = {
            type: "image",
            src,
            ...(title === undefined ? {} : { alt: title }),
            ...(id === undefined ? {} : { id }),
            config: imageConfig(options, width),
        };

        return this.#push(node);
    }

    /** Append a line-break node representing `count` consecutive breaks. */
    br(count: number = 1) {
        if (!Number.isInteger(count) || count < 0) {
            throw new RangeError("br(count) expects a non-negative integer.");
        }

        if (count === 0) return this;

        return this.#push({
            type: "lineBreak",
            ...(count === 1 ? {} : { config: { count } }),
        });
    }

    /** Alias for {@link br}. */
    lineBreak(count: number = 1) {
        return this.br(count);
    }

    /** Append a ready-made block node at the current position. */
    add(node: HTDCBlockNode) {
        return this.#push(node);
    }

    /**
     * Produce the HTDC Document for everything added to this builder.
     *
     * A title is required by the schema; `toDocument` throws when none was
     * supplied, and when a container, list, table, or bibliography was left
     * empty. Extra metadata can be passed here and is merged last.
     */
    toDocument(meta?: Partial<HTDCMeta>): HTDCDocument {
        this.#assertContainersHaveContent(this.root);

        const merged: Partial<HTDCMeta> = {
            ...this.meta,
            ...meta,
            ...(this.fileName === undefined ? {} : { filename: this.fileName }),
        };

        const title = merged.title?.trim();
        if (!title) {
            throw new Error("An HTDC document must have a title. Call title() before toDocument().");
        }

        return {
            schemaVersion: HTDC_SCHEMA_VERSION,
            meta: { ...merged, title },
            root: this.root,
        };
    }
}
