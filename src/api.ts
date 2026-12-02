import { splitConfig } from "./config.js";
import { DEFAULT_IMAGE_WIDTH } from "./defaults.js";
import { parseInline } from "./document/index.js";
import { HTDC_SCHEMA_VERSION } from "./schema.js";
import type {
    DirectiveConfig,
    HTDCBlockNode,
    HTDCDocument,
    HTDCHeadingNode,
    HTDCImageNode,
    HTDCListItemNode,
    HTDCListNode,
    HTDCListType,
    HTDCMeta,
    HTDCParagraphNode,
    HTDCSectionNode,
    ImgConfig,
} from "./types.js";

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
    private lists: HTDCListNode[] = [];

    constructor(meta?: Partial<HTDCMeta>) {
        this.meta = { ...meta };
        if (meta?.filename !== undefined) this.fileName = meta.filename;
    }

    #push(node: HTDCBlockNode) {
        this.container.push(node);
        return this;
    }

    #heading(level: 1 | 2 | 3 | 4, text: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const nodeConfig: DirectiveConfig = { ...(rest ?? {}) };

        if (level !== 4) nodeConfig.enum = true;

        const node: HTDCHeadingNode = {
            type: `h${level}` as HTDCHeadingNode["type"],
            contents: [{ type: "text", value: text }],
            ...(id === undefined ? {} : { id }),
            ...(Object.keys(nodeConfig).length === 0 ? {} : { config: nodeConfig }),
        };

        return this.#push(node);
    }

    /**
     * Start a new top-level section. Content added afterwards goes inside it
     * until {@link endSection} is called or another section starts.
     */
    section(name: string, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const sectionId = id ?? name;

        const section: HTDCSectionNode = {
            type: "section",
            ...(sectionId === "" ? {} : { id: sectionId }),
            contents: [],
            ...(rest === undefined ? {} : { config: rest }),
        };

        this.root.push(section);
        this.container = section.contents;
        this.lists = [];
        return this;
    }

    /** Return to the document root after a section. */
    endSection() {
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
        const node: HTDCParagraphNode = {
            type: "p",
            contents: parseInline(text),
            ...(id === undefined ? {} : { id }),
            ...(rest === undefined ? {} : { config: rest }),
        };

        return this.#push(node);
    }

    beginList(listType: HTDCListType, config: DirectiveConfig = {}) {
        const { id, config: rest } = splitConfig(config);
        const list: HTDCListNode = {
            type: "list",
            listType,
            contents: [],
            ...(id === undefined ? {} : { id }),
            ...(rest === undefined ? {} : { config: rest }),
        };

        this.#push(list);
        this.lists.push(list);
        return this;
    }

    endList(listType: HTDCListType) {
        const list = this.lists.pop();
        if (!list) {
            throw new Error(`Cannot end a ${listType} list: no list is open.`);
        }

        if (list.listType !== listType) {
            this.lists.push(list);
            throw new Error(`Cannot end a ${listType} list: the open list is ${list.listType}.`);
        }

        return this;
    }

    item(text: string, config: DirectiveConfig = {}) {
        const list = this.lists.at(-1);
        if (!list) {
            throw new Error("Cannot add a list item: no list is open. Call beginList() first.");
        }

        const { id, config: rest } = splitConfig(config);
        const item: HTDCListItemNode = {
            type: "item",
            contents: parseInline(text),
            ...(id === undefined ? {} : { id }),
            ...(rest === undefined ? {} : { config: rest }),
        };

        list.contents.push(item);
        return this;
    }

    img(src: string, config: ImgConfig = {}) {
        const width = config.width ?? DEFAULT_IMAGE_WIDTH;
        const node: HTDCImageNode = {
            type: "img",
            src,
            ...(config.title === undefined ? {} : { alt: config.title }),
            config: { width },
        };

        return this.#push(node);
    }

    /** Append `count` line-break nodes. */
    br(count: number = 1) {
        if (!Number.isInteger(count) || count < 0) {
            throw new RangeError("br(count) expects a non-negative integer.");
        }

        for (let i = 0; i < count; i++) {
            this.#push({ type: "br" });
        }

        return this;
    }

    /**
     * Produce the HTDC Document for everything added to this builder.
     *
     * A title is required by the schema; `toDocument` throws when none was
     * supplied. Extra metadata can be passed here and is merged last.
     */
    toDocument(meta?: Partial<HTDCMeta>): HTDCDocument {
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
