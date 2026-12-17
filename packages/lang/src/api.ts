import type {
    HTDCBlockNode,
    HTDCHeadingNode,
    HTDCImageNode,
    HTDCListItemNode,
    HTDCListNode,
    HTDCListType,
    HTDCMeta,
    HTDCParagraphNode,
    HTDCSectionNode,
} from "@htdc/schema/types";

import {
    headingConfig,
    imageConfig,
    listConfig,
    nodeConfig,
    splitConfig,
} from "./config.js";
import { DEFAULT_IMAGE_WIDTH } from "./defaults.js";
import {
    listItemContents,
    parseInline,
    type HTDCDocument,
} from "./document/index.js";
import type { DirectiveConfig } from "./parser/types.js";
import { HTDC_SCHEMA_VERSION } from "./schema.js";

export type HTDCHeadingLevel = 1 | 2 | 3 | 4;

export interface ImgConfig {
    title?: string;
    width?: number;
}

const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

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
 */
export class HTDC {
    /** Base name declared by `/filename`. */
    public fileName: string | undefined;

    private meta: Partial<HTDCMeta>;
    private root: HTDCBlockNode[] = [];
    private container: HTDCBlockNode[] = this.root;
    private currentSection: HTDCSectionNode | undefined;
    private lists: HTDCListNode[] = [];

    constructor(meta?: Partial<HTDCMeta>) {
        this.meta = { ...meta };
        if (meta?.filename !== undefined) this.fileName = meta.filename;
    }

    #push(node: HTDCBlockNode) {
        this.container.push(node);
        return this;
    }

    #assertSectionHasContent(section: HTDCSectionNode | undefined) {
        if (section && section.contents.length === 0) {
            throw new Error(
                "A section must contain at least one block before it ends.",
            );
        }
    }

    #assertContainersHaveContent(nodes: HTDCBlockNode[]) {
        for (const node of nodes) {
            if (node.type === "section") {
                this.#assertSectionHasContent(node);
                this.#assertContainersHaveContent(node.contents);
            } else if (node.type === "list" && node.contents.length === 0) {
                throw new Error("A list must contain at least one list item.");
            }
        }
    }

    #heading(level: HTDCHeadingLevel, text: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const nodeHeadingConfig = headingConfig(rest, level);

        const node: HTDCHeadingNode = {
            type: `heading${level}` as HTDCHeadingNode["type"],
            contents: [{ type: "text", value: text }],
            ...(id === undefined ? {} : { id }),
            ...(nodeHeadingConfig === undefined ? {} : { config: nodeHeadingConfig }),
        };

        return this.#push(node);
    }

    /**
     * Start a new top-level section. Content added afterwards goes inside it
     * until {@link endSection} is called or another section starts.
     *
     * The name becomes the section ID when it matches the HTDC Schema ID
     * syntax and no explicit `id` is supplied in `config`.
     */
    section(name: string, config: DirectiveConfig = {}) {
        this.#assertSectionHasContent(this.currentSection);

        const { id, config: rest } = splitConfig(config);
        const sectionId = id ?? (ID_PATTERN.test(name) ? name : undefined);
        const sectionConfig = nodeConfig(
            sectionId === undefined && name !== ""
                ? { ...(rest ?? {}), id: name }
                : rest,
        );

        const section: HTDCSectionNode = {
            type: "section",
            ...(sectionId === undefined ? {} : { id: sectionId }),
            contents: [],
            ...(sectionConfig === undefined ? {} : { config: sectionConfig }),
        };

        this.root.push(section);
        this.currentSection = section;
        this.container = section.contents;
        this.lists = [];
        return this;
    }

    /** Return to the document root after a section. */
    endSection() {
        this.#assertSectionHasContent(this.currentSection);
        this.currentSection = undefined;
        this.container = this.root;
        this.lists = [];
        return this;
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

    p(text: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const paragraphConfig = nodeConfig(rest);
        const node: HTDCParagraphNode = {
            type: "paragraph",
            contents: parseInline(text),
            ...(id === undefined ? {} : { id }),
            ...(paragraphConfig === undefined ? {} : { config: paragraphConfig }),
        };

        return this.#push(node);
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
        this.lists.push(list);
        return this;
    }

    endList(listType: HTDCListType) {
        const list = this.lists.at(-1);
        if (!list) {
            throw new Error(`Cannot end a ${listType} list: no list is open.`);
        }

        if (list.listType !== listType) {
            throw new Error(`Cannot end a ${listType} list: the open list is ${list.listType}.`);
        }

        if (list.contents.length === 0) {
            throw new Error("A list must contain at least one list item before it ends.");
        }

        this.lists.pop();
        return this;
    }

    item(text: string, config: DirectiveConfig = {}) {
        const list = this.lists.at(-1);
        if (!list) {
            throw new Error("Cannot add a list item: no list is open. Call beginList() first.");
        }

        if (text.trim() === "") {
            throw new Error("A list item must contain non-whitespace text.");
        }

        const { id, config: rest } = splitConfig(config);
        const itemConfig = nodeConfig(rest);
        const item: HTDCListItemNode = {
            type: "listItem",
            contents: listItemContents(text, list.listType),
            ...(id === undefined ? {} : { id }),
            ...(itemConfig === undefined ? {} : { config: itemConfig }),
        };

        list.contents.push(item);
        return this;
    }

    img(src: string, config: ImgConfig = {}) {
        const width = config.width ?? DEFAULT_IMAGE_WIDTH;

        if (!Number.isFinite(width) || width <= 0 || width > 1) {
            throw new RangeError(
                `Image width must be greater than 0 and at most 1; received ${width}.`,
            );
        }

        const node: HTDCImageNode = {
            type: "image",
            src,
            ...(config.title === undefined ? {} : { alt: config.title }),
            config: imageConfig(undefined, width),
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

    /**
     * Produce the HTDC Document for everything added to this builder.
     *
     * A title is required by the schema; `toDocument` throws when none was
     * supplied. Extra metadata can be passed here and is merged last.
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
