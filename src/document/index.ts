import type {
    HTDCBlockNode,
    HTDCDoc,
    HTDCHeadingNode,
    HTDCImageNode,
    HTDCInlineNode,
    HTDCListItemNode,
    HTDCListNode,
    HTDCListType,
    HTDCMark,
    HTDCMeta,
    HTDCParagraphNode,
    HTDCTextNode,
} from "@htdc/schema/types";

import {
    headingConfig,
    imageConfig,
    listConfig,
    nodeConfig,
    splitConfig,
} from "../config.js";
import { DEFAULT_IMAGE_WIDTH } from "../defaults.js";
import { parse } from "../parser/index.js";
import type { ListsTypes, RulesetAST } from "../parser/types.js";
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

function pushText(nodes: HTDCTextNode[], value: string, marks?: HTDCMark[]): void {
    if (value === "") return;

    const last = nodes[nodes.length - 1];
    if (last && marks === undefined && last.marks === undefined) {
        last.value += value;
        return;
    }

    nodes.push({
        type: "text",
        value,
        ...(marks?.length ? { marks } : {}),
    });
}

/**
 * Split `*italic*` runs into text nodes with marks.
 *
 * Asterisks are paired in order. An unmatched asterisk is kept as literal
 * text instead of producing broken output.
 */
export function parseInline(text: string): HTDCInlineNode[] {
    const nodes: HTDCTextNode[] = [];
    let textBuffer = "";
    let italicBuffer = "";
    let italic = false;

    for (const char of text) {
        if (char !== "*") {
            if (italic) italicBuffer += char;
            else textBuffer += char;
            continue;
        }

        if (italic) {
            pushText(nodes, italicBuffer, [{ type: "italic" }]);
            italicBuffer = "";
            italic = false;
        } else {
            pushText(nodes, textBuffer);
            textBuffer = "";
            italic = true;
        }
    }

    if (italic) {
        // No closing asterisk: treat the opening one as literal text.
        textBuffer += "*" + italicBuffer;
    }

    pushText(nodes, textBuffer);
    return nodes;
}

function textNode(value: string): HTDCTextNode {
    return { type: "text", value };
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
        contents: [textNode(el.txt)],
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

/**
 * Parse `.htdc` source into an {@link HTDCDocument}.
 *
 * The result follows HTDC Schema 1.0: `schemaVersion`, `meta`, and a `root`
 * AST. Title and subtitle are metadata, headings use `config.numbered`, and
 * `*italic*` runs become text nodes with marks. Nothing is rendered to HTML
 * or PDF.
 */
export function parseDocument(src: string, options: ParseDocumentOptions = {}): HTDCDocument {
    const meta: Partial<HTDCMeta> = { ...options.meta };
    let root: HTDCBlockNode[] = [];

    let list: HTDCListNode | undefined;
    let item: HTDCListItemNode | undefined;

    const flushItem = () => {
        if (!list || !item) return;
        list.contents.push(item);
        item = undefined;
    };

    const endList = () => {
        flushItem();
        list = undefined;
    };

    for (const el of parse(src)) {
        if (el.type !== "item" && list) endList();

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

            case "h1":
            case "h2":
            case "h3":
            case "h4":
                root.push(headingNode(el));
                break;

            case "p":
                root.push(paragraphNode(el));
                break;

            case "item":
                if (!list) {
                    // An item outside a list still becomes content instead of
                    // being silently dropped.
                    list = { type: "list", listType: "unordered", contents: [] };
                    root.push(list);
                }

                flushItem();
                item = itemNode(el, list.listType);
                break;

            case "img":
                root.push(imageNode(el));
                break;

            case "list":
                list = listNode(el);
                root.push(list);
                break;
        }
    }

    endList();

    // Schema 1.0 lists must contain at least one item. A list directive with
    // no items contributes no content, so it is omitted from the document.
    root = root.filter((node) => node.type !== "list" || node.contents.length > 0);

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
