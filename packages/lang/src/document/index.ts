import type {
    HTDCAbstractNode,
    HTDCBibliographyEntryNode,
    HTDCBibliographyNode,
    HTDCBibtexEntryType,
    HTDCBlockNode,
    HTDCBlockquoteNode,
    HTDCCitationFormat,
    HTDCCitationNode,
    HTDCCodeBlockNode,
    HTDCDoc,
    HTDCExtensionNode,
    HTDCFigureNode,
    HTDCFootnoteNode,
    HTDCFootnoteRefNode,
    HTDCHeadingNode,
    HTDCImageNode,
    HTDCInlineNode,
    HTDCListItemNode,
    HTDCListNode,
    HTDCListType,
    HTDCMark,
    HTDCMeta,
    HTDCParagraphNode,
    HTDCRefFormat,
    HTDCRefNode,
    HTDCSectionNode,
    HTDCTableCellNode,
    HTDCTableNode,
    HTDCTableOfContentsNode,
    HTDCTableRowNode,
    HTDCTableSectionNode,
    HTDCTextNode,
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
} from "../config.js";
import { DEFAULT_IMAGE_WIDTH } from "../defaults.js";
import { parse } from "../parser/index.js";
import type { DirectiveConfig, ListsTypes, RulesetAST } from "../parser/types.js";
import { HTDC_SCHEMA_VERSION, type HTDCSchemaVersion } from "../schema.js";

/**
 * An HTDC Document emitted by this package.
 *
 * This is the `HTDCDoc` model from `@htdc/schema`, narrowed to the schema
 * version this producer emits.
 */
export interface HTDCDocument extends Omit<HTDCDoc, "schemaVersion"> {
    schemaVersion: HTDCSchemaVersion;
}

export interface ParseDocumentOptions {
    /**
     * Metadata supplied by the caller. Values parsed from the source take
     * precedence, so this can provide a fallback title or extra metadata.
     */
    meta?: Partial<HTDCMeta>;
}

const LIST_TYPE_BY_SOURCE: Record<ListsTypes, HTDCListType> = {
    ul: "unordered",
    ol: "ordered",
    dl: "definition",
};

const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;
const BIBLIOGRAPHY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:+/-]*$/;
const BIBTEX_ENTRY_TYPES: ReadonlySet<string> = new Set([
    "article", "book", "booklet", "conference", "inbook", "incollection",
    "inproceedings", "manual", "mastersthesis", "misc", "phdthesis",
    "proceedings", "techreport", "unpublished",
]);
const REF_FORMATS: ReadonlySet<string> = new Set(["label", "number", "title"]);
const CITATION_FORMATS: ReadonlySet<string> = new Set(["numeric", "author-year", "key"]);
const EXTENSION_PART_PATTERN = /^[a-z0-9-]+$/;

function sameMarks(a?: HTDCMark[], b?: HTDCMark[]): boolean {
    return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

function pushInline(nodes: HTDCInlineNode[], node: HTDCInlineNode): void {
    if (node.type === "text") {
        if (node.value === "") return;
        const last = nodes[nodes.length - 1];
        if (last?.type === "text" && sameMarks(last.marks, node.marks)) {
            last.value += node.value;
            return;
        }
    }
    nodes.push(node);
}

function pushText(nodes: HTDCInlineNode[], value: string, marks: HTDCMark[]): void {
    if (value === "") return;
    pushInline(nodes, {
        type: "text",
        value,
        ...(marks.length ? { marks: [...marks] } : {}),
    });
}

/** Add a mark to a mark set, deduplicating and resolving sub/superscript. */
function withMark(marks: HTDCMark[], mark: HTDCMark): HTDCMark[] {
    const next = marks.filter((existing) => {
        if (existing.type === mark.type) return false;
        // Subscript and superscript cannot combine on one node; the
        // innermost mark wins.
        if (mark.type === "subscript" && existing.type === "superscript") return false;
        if (mark.type === "superscript" && existing.type === "subscript") return false;
        return true;
    });
    next.push(mark);
    return next;
}

function applyMark(nodes: HTDCInlineNode[], mark: HTDCMark): HTDCInlineNode[] {
    return nodes.map((node) => {
        if (node.type === "lineBreak") return node;
        let marks = node.marks ?? [];
        for (const existing of marks) marks = withMark([], existing);
        return { ...node, marks: withMark(marks, mark) };
    });
}

/** Build a `ref` inline node targeting a section, heading, figure, or table. */
export function refNode(target: string, format?: HTDCRefFormat): HTDCRefNode {
    return {
        type: "ref",
        target,
        ...(format === undefined || format === "label" ? {} : { format }),
    };
}

/** Build a `citation` inline node for one or more bibliography keys. */
export function citationNode(
    keys: string[],
    format?: HTDCCitationFormat,
): HTDCCitationNode {
    return {
        type: "citation",
        keys: [...keys],
        ...(format === undefined || format === "numeric" ? {} : { format }),
    };
}

/** Build a `footnoteRef` inline node targeting a footnote definition. */
export function footnoteRefNode(target: string): HTDCFootnoteRefNode {
    return { type: "footnoteRef", target };
}

const ESCAPABLE = new Set(["*", "`", "~", "^", "[", "]", "(", ")", "@", "|", "\\"]);

function parseInlineRun(text: string, marks: HTDCMark[]): HTDCInlineNode[] {
    const nodes: HTDCInlineNode[] = [];
    let buffer = "";
    let i = 0;

    const flush = () => {
        pushText(nodes, buffer, marks);
        buffer = "";
    };
    const pushAll = (inner: HTDCInlineNode[]) => {
        for (const node of inner) pushInline(nodes, node);
    };

    while (i < text.length) {
        const char = text[i];
        const rest = text.slice(i);

        // Escapes and inline line breaks: \n, \*, \\, …
        if (char === "\\" && i + 1 < text.length) {
            const next = text[i + 1];
            if (next === "n") {
                flush();
                let count = 0;
                while (text.startsWith("\\n", i)) {
                    count++;
                    i += 2;
                }
                pushInline(nodes, {
                    type: "lineBreak",
                    ...(count === 1 ? {} : { config: { count } }),
                });
                continue;
            }
            if (ESCAPABLE.has(next)) {
                buffer += next;
                i += 2;
                continue;
            }
        }

        // @ref[id], @ref[id|title], @cite[key, key|author-year], @fn[id]
        const reference = /^@(ref|cite|fn|footnote)\[([^\]]+)\]/.exec(rest);
        if (reference) {
            const [, kind, body] = reference;
            const [targetPart, formatPart] = body.split("|").map((part) => part.trim());
            let node: HTDCInlineNode | undefined;

            if (kind === "ref" && ID_PATTERN.test(targetPart)
                && (formatPart === undefined || REF_FORMATS.has(formatPart))) {
                node = refNode(targetPart, formatPart as HTDCRefFormat | undefined);
            } else if (kind === "cite"
                && (formatPart === undefined || CITATION_FORMATS.has(formatPart))) {
                const keys = targetPart.split(",").map((key) => key.trim()).filter(Boolean);
                if (keys.length > 0 && keys.every((key) => BIBLIOGRAPHY_KEY_PATTERN.test(key))) {
                    node = citationNode(keys, formatPart as HTDCCitationFormat | undefined);
                }
            } else if ((kind === "fn" || kind === "footnote")
                && formatPart === undefined && ID_PATTERN.test(targetPart)) {
                node = footnoteRefNode(targetPart);
            }

            if (node) {
                flush();
                pushInline(nodes, {
                    ...node,
                    ...(marks.length ? { marks: [...marks] } : {}),
                } as HTDCInlineNode);
                i += reference[0].length;
                continue;
            }
        }

        // [text](href) link mark
        if (char === "[") {
            const link = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
            if (link) {
                flush();
                pushAll(applyMark(
                    parseInlineRun(link[1], marks),
                    { type: "link", href: link[2] },
                ));
                i += link[0].length;
                continue;
            }
        }

        // ***bold italic***
        if (rest.startsWith("***")) {
            const triple = /^\*\*\*([\s\S]+?)\*\*\*/.exec(rest);
            if (triple) {
                flush();
                pushAll(parseInlineRun(
                    triple[1],
                    withMark(withMark(marks, { type: "bold" }), { type: "italic" }),
                ));
                i += triple[0].length;
                continue;
            }
        }

        // **bold**, *italic*, `code`, ~subscript~, ^superscript^
        const delimiters: Array<[string, HTDCMark, boolean]> = [
            ["**", { type: "bold" }, true],
            ["*", { type: "italic" }, true],
            ["`", { type: "code" }, false],
            ["~", { type: "subscript" }, true],
            ["^", { type: "superscript" }, true],
        ];
        let matched = false;

        for (const [delimiter, mark, nested] of delimiters) {
            if (!rest.startsWith(delimiter)) continue;
            const close = text.indexOf(delimiter, i + delimiter.length);
            if (close <= i + delimiter.length) continue;

            flush();
            const inner = text.slice(i + delimiter.length, close);
            if (nested) {
                pushAll(parseInlineRun(inner, withMark(marks, mark)));
            } else {
                pushText(nodes, inner, withMark(marks, mark));
            }
            i = close + delimiter.length;
            matched = true;
            break;
        }
        if (matched) continue;

        buffer += char;
        i++;
    }

    flush();
    return nodes;
}

/**
 * Parse inline `.htdc` markup into inline nodes.
 *
 * Supported syntax: `*italic*`, `**bold**`, `` `code` ``, `[text](href)`,
 * `~subscript~`, `^superscript^`, `@ref[id]` / `@ref[id|title|number]`,
 * `@cite[key, …]` / `@cite[key|author-year|key]`, `@fn[id]`, and `\n` for an
 * inline line break. Marks nest (`***both***`, `*[text](href)*`) and apply
 * to reference nodes too. Unmatched delimiters are kept as literal text
 * instead of producing broken output; `\*` and friends escape a delimiter.
 */
export function parseInline(text: string): HTDCInlineNode[] {
    return parseInlineRun(text, []);
}

function textNode(value: string): HTDCTextNode {
    return { type: "text", value };
}

/** Inline contents for a heading/caption/title, never an empty array. */
function inlineContents(text: string): HTDCInlineNode[] {
    const contents = parseInline(text);
    return contents.length > 0 ? contents : [textNode(text)];
}

/**
 * Build the contents of a list item for Schema 1.0.
 *
 * Definition-list items use the source convention `Term: description`: the
 * term becomes the item's leading inline content and the description becomes
 * a following paragraph, as required by the schema. Other list items keep
 * their inline content directly.
 */
export function listItemContents(
    text: string,
    listType: HTDCListType,
): HTDCListItemNode["contents"] {
    if (listType !== "definition") return parseInline(text);

    const match = /^(.+?):\s+([\s\S]+)$/.exec(text.trim());
    if (!match || match[1].trim() === "" || match[2].trim() === "") {
        throw new Error(
            "Definition list items must use the form \"Term: description\" so the term and description can be separated.",
        );
    }

    return [
        ...parseInline(match[1].trim()),
        {
            type: "paragraph",
            contents: parseInline(match[2].trim()),
        },
    ];
}

function headingNode(el: RulesetAST): HTDCHeadingNode {
    const { id, config } = splitConfig(el.config);
    const level = Number(el.type?.slice(1)) as 1 | 2 | 3 | 4;
    const nodeHeadingConfig = headingConfig(config, level);

    return {
        type: `heading${level}` as HTDCHeadingNode["type"],
        contents: inlineContents(el.txt),
        ...(id === undefined ? {} : { id }),
        ...(nodeHeadingConfig === undefined ? {} : { config: nodeHeadingConfig }),
    };
}

function paragraphNode(el: RulesetAST): HTDCParagraphNode {
    const { id, config } = splitConfig(el.config);
    const paragraphConfig = nodeConfig(config);

    return {
        type: "paragraph",
        contents: parseInline(el.txt),
        ...(id === undefined ? {} : { id }),
        ...(paragraphConfig === undefined ? {} : { config: paragraphConfig }),
    };
}

function itemNode(el: RulesetAST, listType: HTDCListType): HTDCListItemNode | undefined {
    if (el.txt.trim() === "") return undefined;

    const { id, config } = splitConfig(el.config);
    const itemConfig = nodeConfig(config);

    return {
        type: "listItem",
        contents: listItemContents(el.txt, listType),
        ...(id === undefined ? {} : { id }),
        ...(itemConfig === undefined ? {} : { config: itemConfig }),
    };
}

function listNode(el: RulesetAST): HTDCListNode {
    const { id, config } = splitConfig(el.config);
    const listType = LIST_TYPE_BY_SOURCE[el.txt as ListsTypes];
    const nodeListConfig = listConfig(config, listType);

    return {
        type: "list",
        listType,
        contents: [],
        ...(id === undefined ? {} : { id }),
        ...(nodeListConfig === undefined ? {} : { config: nodeListConfig }),
    };
}

function imageNode(el: RulesetAST): HTDCImageNode {
    const { id, config } = splitConfig(el.config);
    const width = el.width
        ?? (typeof config?.width === "number" ? config.width : undefined)
        ?? DEFAULT_IMAGE_WIDTH;
    const alt = typeof config?.title === "string" ? config.title : undefined;

    if (!Number.isFinite(width) || width <= 0 || width > 1) {
        throw new Error(
            `Image width must be greater than 0 and at most 1; received ${width}.`,
        );
    }

    return {
        type: "image",
        src: el.txt,
        ...(alt === undefined ? {} : { alt }),
        ...(id === undefined ? {} : { id }),
        config: imageConfig(config, width),
    };
}

function sectionNode(el: RulesetAST): HTDCSectionNode {
    const { id, config } = splitConfig(el.config);
    const name = el.txt.trim();
    const sectionId = id ?? (ID_PATTERN.test(name) ? name : undefined);
    const nodeSectionConfig = sectionConfig(
        sectionId === undefined && name !== ""
            ? { ...(config ?? {}), id: name }
            : config,
    );

    return {
        type: "section",
        ...(sectionId === undefined ? {} : { id: sectionId }),
        contents: [],
        ...(nodeSectionConfig === undefined ? {} : { config: nodeSectionConfig }),
    };
}

function captionOf(el: RulesetAST): HTDCInlineNode[] | undefined {
    const fromConfig = typeof el.config?.caption === "string"
        ? el.config.caption
        : undefined;
    const caption = el.txt.trim() !== "" ? el.txt : fromConfig;
    return caption === undefined || caption.trim() === ""
        ? undefined
        : parseInline(caption);
}

function figureNode(el: RulesetAST): HTDCFigureNode {
    const { id, config } = splitConfig(el.config);
    const caption = captionOf(el);
    const nodeConfigValue = captionConfig(config);

    return {
        type: "figure",
        contents: [],
        ...(caption === undefined ? {} : { caption }),
        ...(id === undefined ? {} : { id }),
        ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
    };
}

function tableNode(el: RulesetAST): HTDCTableNode {
    const { id, config } = splitConfig(el.config);
    const caption = captionOf(el);
    const nodeConfigValue = captionConfig(config);

    return {
        type: "table",
        contents: [],
        ...(caption === undefined ? {} : { caption }),
        ...(id === undefined ? {} : { id }),
        ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
    };
}

function footnoteNode(el: RulesetAST): HTDCFootnoteNode {
    const { id, config } = splitConfig(el.config);
    const footnoteId = id ?? el.txt.trim();

    if (!ID_PATTERN.test(footnoteId)) {
        throw new Error(
            "A footnote requires an id: write \"/footnote <id>\" with an id "
            + "matching [A-Za-z][A-Za-z0-9_-]*.",
        );
    }

    const nodeConfigValue = nodeConfig(config);
    return {
        type: "footnote",
        id: footnoteId,
        contents: [],
        ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
    };
}

function bibliographyEntryNode(el: RulesetAST): HTDCBibliographyEntryNode {
    const { id, config } = splitConfig(el.config);
    const key = el.txt.trim();
    const entryType = el.variant ?? "misc";

    if (!BIBLIOGRAPHY_KEY_PATTERN.test(key)) {
        throw new Error(
            `Invalid bibliography key "${key}": keys must match `
            + "[A-Za-z0-9][A-Za-z0-9._:+/-]*.",
        );
    }
    if (!BIBTEX_ENTRY_TYPES.has(entryType)) {
        throw new Error(
            `Unknown bibliography entry type "${entryType}": expected a BibTeX `
            + "entry type such as article, book, or misc.",
        );
    }

    const fields: Record<string, string> = {};
    const rest: DirectiveConfig = {};

    for (const [name, value] of Object.entries(config ?? {})) {
        if (name === "screenOnly") {
            rest[name] = value;
            continue;
        }
        if (!/^[a-z][a-z0-9-]*$/.test(name)) {
            throw new Error(
                `Invalid bibliography field name "${name}": field names are `
                + "lowercase, matching [a-z][a-z0-9-]*.",
            );
        }
        if (value === null || typeof value === "object") {
            throw new Error(
                `Bibliography field "${name}" must be a plain string value.`,
            );
        }
        fields[name] = String(value);
    }

    if (Object.keys(fields).length === 0) {
        throw new Error(
            `Bibliography entry "${key}" needs at least one field, `
            + "e.g. { author: \"…\"; title: \"…\"; year: 2026 }.",
        );
    }

    const nodeConfigValue = nodeConfig(rest);
    return {
        type: "bibliographyEntry",
        key,
        entryType: entryType as HTDCBibtexEntryType,
        fields,
        ...(id === undefined ? {} : { id }),
        ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
    };
}

function extensionNode(el: RulesetAST): HTDCExtensionNode {
    const { id, config } = splitConfig(el.config);
    const variant = el.variant ?? "";
    const dot = variant.indexOf(".");
    const namespace = dot < 0 ? variant : variant.slice(0, dot);
    const name = dot < 0 ? "" : variant.slice(dot + 1);

    if (!EXTENSION_PART_PATTERN.test(namespace) || !EXTENSION_PART_PATTERN.test(name)) {
        throw new Error(
            "An extension requires a namespace and name: write "
            + "\"/extension.<namespace>.<name>\" with lowercase [a-z0-9-] parts.",
        );
    }

    const rest: DirectiveConfig = { ...(config ?? {}) };
    const data = "data" in rest
        ? rest.data
        : (el.txt.trim() === "" ? undefined : el.txt);
    delete rest.data;

    const nodeConfigValue = nodeConfig(rest);
    return {
        type: "extension",
        namespace,
        name,
        ...(data === undefined ? {} : { data }),
        ...(id === undefined ? {} : { id }),
        ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
    };
}

type ContainerNode =
    | HTDCSectionNode
    | HTDCAbstractNode
    | HTDCBlockquoteNode
    | HTDCFigureNode
    | HTDCFootnoteNode;

type Frame =
    | { kind: "root"; contents: HTDCBlockNode[] }
    | { kind: "container"; name: string; node: ContainerNode }
    | {
        kind: "list";
        node: HTDCListNode;
        currentItem?: HTDCListItemNode;
        parentContents: unknown[];
    }
    | { kind: "table"; node: HTDCTableNode; group?: HTDCTableSectionNode }
    | { kind: "bibliography"; node: HTDCBibliographyNode };

/**
 * Parse `.htdc` source into an {@link HTDCDocument}.
 *
 * The result follows HTDC Schema 1.0: `schemaVersion`, `meta`, and a `root`
 * AST covering the full Schema 1.0 inventory — sections (with nested
 * pagination config), abstract, blockquote, figure, table of contents, code
 * blocks, footnotes, lists, tables, bibliography, images, breaks, and
 * extensions, with inline references, citations, footnote references, and
 * all six marks. Nothing is rendered to HTML or PDF.
 */
export function parseDocument(src: string, options: ParseDocumentOptions = {}): HTDCDocument {
    const meta: Partial<HTDCMeta> = { ...options.meta };
    const root: HTDCBlockNode[] = [];
    const frames: Frame[] = [{ kind: "root", contents: root }];

    const top = () => frames[frames.length - 1];

    /** The array a new block at the current position belongs to. */
    const currentContents = (): unknown[] => {
        const frame = top();
        if (frame.kind === "root") return frame.contents;
        if (frame.kind === "container") return frame.node.contents;
        if (frame.kind === "list") {
            if (!frame.currentItem) {
                throw new Error(
                    "A block inside a list must follow a list item; "
                    + "start an item with \"- \" first.",
                );
            }
            return frame.currentItem.contents;
        }
        throw new Error(`Blocks cannot be placed directly inside a ${frame.kind}.`);
    };

    const pushBlock = (node: HTDCBlockNode): void => {
        (currentContents() as HTDCBlockNode[]).push(node);
    };

    const closeFrame = (expected: string): void => {
        const frame = top();
        const matches = frame.kind === "container"
            ? frame.name === expected
            : frame.kind === expected;
        if (!matches) {
            throw new Error(`"/end${expected}" does not close the open ${frame.kind}.`);
        }
        frames.pop();

        if (frame.kind === "container" && frame.node.contents.length === 0) {
            throw new Error(`A ${frame.name} must contain at least one block.`);
        }
        if (frame.kind === "list" && frame.node.contents.length === 0) {
            // Schema 1.0 lists must contain at least one item. A list
            // directive with no items contributes no content, so it is
            // omitted from the document.
            const index = frame.parentContents.indexOf(frame.node);
            if (index >= 0) frame.parentContents.splice(index, 1);
        }
        if (frame.kind === "table") {
            const groups = frame.node.contents;
            const heads = groups.filter((group) => group.type === "tableHead");
            const bodies = groups.filter((group) => group.type === "tableBody");
            const feet = groups.filter((group) => group.type === "tableFoot");
            if (bodies.length === 0) {
                throw new Error("A table must contain at least one body row (/body).");
            }
            if (heads.length > 1 || (heads.length === 1 && groups[0].type !== "tableHead")) {
                throw new Error("A table may have one /head group, and it must come first.");
            }
            if (feet.length > 1 || (feet.length === 1 && groups[groups.length - 1].type !== "tableFoot")) {
                throw new Error("A table may have one /foot group, and it must come last.");
            }
            for (const group of groups) {
                if (group.contents.length === 0) {
                    throw new Error(`A table ${group.type} group must contain at least one row.`);
                }
            }
        }
        if (frame.kind === "bibliography" && frame.node.contents.length === 0) {
            throw new Error("A bibliography must contain at least one /entry.");
        }
    };

    for (const el of parse(src)) {
        switch (el.type) {
            case "comment":
                break;

            case "filename":
                meta.filename = el.txt;
                break;

            case "title":
                meta.title = el.txt;
                break;

            case "subtitle":
                meta.subtitle = el.txt;
                break;

            case "author":
                (meta.authors ??= []).push(el.txt);
                break;

            case "authors":
                meta.authors = el.txt.split(";").map((name) => name.trim()).filter(Boolean);
                break;

            case "date":
                meta.date = el.txt;
                break;

            case "lang":
                meta.lang = el.txt;
                break;

            case "keywords":
                meta.keywords = el.txt.split(",").map((word) => word.trim()).filter(Boolean);
                break;

            case "h1":
            case "h2":
            case "h3":
            case "h4":
                pushBlock(headingNode(el));
                break;

            case "p":
                pushBlock(paragraphNode(el));
                break;

            case "section": {
                const node = sectionNode(el);
                pushBlock(node);
                frames.push({ kind: "container", name: "section", node });
                break;
            }

            case "abstract": {
                const { id, config } = splitConfig(el.config);
                const nodeConfigValue = nodeConfig(config);
                const node: HTDCAbstractNode = {
                    type: "abstract",
                    contents: [],
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                };
                pushBlock(node);
                frames.push({ kind: "container", name: "abstract", node });
                break;
            }

            case "blockquote": {
                const { id, config } = splitConfig(el.config);
                const nodeConfigValue = blockquoteConfig(config);
                const node: HTDCBlockquoteNode = {
                    type: "blockquote",
                    contents: [],
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                };
                pushBlock(node);
                frames.push({ kind: "container", name: "blockquote", node });
                break;
            }

            case "figure": {
                const node = figureNode(el);
                pushBlock(node);
                frames.push({ kind: "container", name: "figure", node });
                break;
            }

            case "footnote": {
                if (frames.some(
                    (frame) => frame.kind === "container" && frame.name === "footnote",
                )) {
                    throw new Error("A footnote must not contain another footnote.");
                }
                const node = footnoteNode(el);
                pushBlock(node);
                frames.push({ kind: "container", name: "footnote", node });
                break;
            }

            case "endsection":
                closeFrame("section");
                break;
            case "endabstract":
                closeFrame("abstract");
                break;
            case "endblockquote":
                closeFrame("blockquote");
                break;
            case "endfigure":
                closeFrame("figure");
                break;
            case "endfootnote":
                closeFrame("footnote");
                break;
            case "endlist":
                closeFrame("list");
                break;
            case "endtable":
                closeFrame("table");
                break;
            case "endbibliography":
                closeFrame("bibliography");
                break;

            case "toc": {
                const { id, config } = splitConfig(el.config);
                const titleText = el.txt.trim() !== ""
                    ? el.txt
                    : (typeof config?.title === "string" ? config.title : undefined);
                const nodeConfigValue = tableOfContentsConfig(config);
                const node: HTDCTableOfContentsNode = {
                    type: "tableOfContents",
                    ...(titleText === undefined || titleText.trim() === ""
                        ? {}
                        : { title: parseInline(titleText) }),
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                };
                pushBlock(node);
                break;
            }

            case "code": {
                const { id, config } = splitConfig(el.config);
                const nodeConfigValue = codeBlockConfig(config, el.variant);
                const node: HTDCCodeBlockNode = {
                    type: "codeBlock",
                    value: el.txt,
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                };
                pushBlock(node);
                break;
            }

            case "hr": {
                const { id, config } = splitConfig(el.config);
                const nodeConfigValue = nodeConfig(config);
                pushBlock({
                    type: "thematicBreak",
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                });
                break;
            }

            case "br": {
                const { id, config } = splitConfig(el.config);
                const rawCount = el.txt.trim() !== ""
                    ? Number(el.txt.trim())
                    : (typeof config?.count === "number" ? config.count : 1);
                if (!Number.isInteger(rawCount) || rawCount < 1) {
                    throw new Error(
                        `"/br" count must be an integer of at least 1; received "${el.txt}".`,
                    );
                }
                const rest: DirectiveConfig = { ...(config ?? {}) };
                delete rest.count;
                const nodeConfigValue = nodeConfig({
                    ...rest,
                    ...(rawCount === 1 ? {} : { count: rawCount }),
                });
                pushBlock({
                    type: "lineBreak",
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                });
                break;
            }

            case "extension":
                pushBlock(extensionNode(el));
                break;

            case "list": {
                const node = listNode(el);
                const parentContents = currentContents();
                (parentContents as HTDCBlockNode[]).push(node);
                frames.push({ kind: "list", node, parentContents });
                break;
            }

            case "item": {
                let frame = top();
                if (frame.kind !== "list") {
                    // An item outside a list still becomes content instead of
                    // being silently dropped.
                    const node: HTDCListNode = {
                        type: "list",
                        listType: "unordered",
                        contents: [],
                    };
                    const parentContents = currentContents();
                    (parentContents as HTDCBlockNode[]).push(node);
                    frames.push({ kind: "list", node, parentContents });
                    frame = top();
                }
                if (frame.kind !== "list") break;

                const item = itemNode(el, frame.node.listType);
                if (item) {
                    frame.node.contents.push(item);
                    frame.currentItem = item;
                }
                break;
            }

            case "img":
                pushBlock(imageNode(el));
                break;

            case "table": {
                const node = tableNode(el);
                pushBlock(node);
                frames.push({ kind: "table", node });
                break;
            }

            case "tableHead":
            case "tableBody":
            case "tableFoot": {
                const frame = top();
                if (frame.kind !== "table") {
                    throw new Error(`"/${el.type}" is only valid inside a "/table".`);
                }
                const { id, config } = splitConfig(el.config);
                const nodeConfigValue = nodeConfig(config);
                const group = {
                    type: el.type,
                    contents: [],
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                } as HTDCTableSectionNode;
                frame.node.contents.push(group);
                frame.group = group;
                break;
            }

            case "tableRow": {
                const frame = top();
                if (frame.kind !== "table") {
                    throw new Error("Table rows are only valid inside a \"/table\".");
                }
                if (!frame.group) {
                    const group: HTDCTableSectionNode = { type: "tableBody", contents: [] };
                    frame.node.contents.push(group);
                    frame.group = group;
                }

                const inHead = frame.group.type === "tableHead";
                const cells: HTDCTableCellNode[] = (el.cells ?? []).map((cell) => {
                    const header = cell.header === true || inHead || cell.config?.scope !== undefined;
                    const { id, config } = splitConfig(cell.config);
                    const cellConfig = tableCellConfig(config, header);
                    return {
                        type: header ? "tableHeaderCell" : "tableDataCell",
                        contents: cell.txt.trim() === "" ? [] : parseInline(cell.txt),
                        ...(id === undefined ? {} : { id }),
                        ...(cellConfig === undefined ? {} : { config: cellConfig }),
                    } as HTDCTableCellNode;
                });

                if (cells.length === 0) {
                    throw new Error("A table row must contain at least one cell.");
                }

                const row: HTDCTableRowNode = { type: "tableRow", contents: cells };
                frame.group.contents.push(row);
                break;
            }

            case "bibliography": {
                const { id, config } = splitConfig(el.config);
                const nodeConfigValue = nodeConfig(config);
                const node: HTDCBibliographyNode = {
                    type: "bibliography",
                    contents: [],
                    ...(id === undefined ? {} : { id }),
                    ...(nodeConfigValue === undefined ? {} : { config: nodeConfigValue }),
                };
                pushBlock(node);
                frames.push({ kind: "bibliography", node });
                break;
            }

            case "entry": {
                const frame = top();
                if (frame.kind !== "bibliography") {
                    throw new Error('"/entry" is only valid inside a "/bibliography".');
                }
                frame.node.contents.push(bibliographyEntryNode(el));
                break;
            }

            default:
                break;
        }
    }

    if (frames.length > 1) {
        const frame = top();
        throw new Error(
            `Unclosed ${frame.kind === "container" ? frame.name : frame.kind} at end of document.`,
        );
    }

    const title = meta.title?.trim();
    if (!title) {
        throw new Error("An HTDC document must have a /title directive (or a meta.title option).");
    }

    return {
        schemaVersion: HTDC_SCHEMA_VERSION,
        meta: { ...meta, title },
        root,
    };
}

/** Alias for {@link parseDocument}. */
export function htdc2doc(src: string, options?: ParseDocumentOptions): HTDCDocument {
    return parseDocument(src, options);
}

/** Alias for {@link htdc2doc}. */
export const htdc2document = htdc2doc;
