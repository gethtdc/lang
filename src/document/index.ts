import { splitConfig } from "../config.js";
import { DEFAULT_IMAGE_WIDTH } from "../defaults.js";
import { parse } from "../parser/index.js";
import type { RulesetAST } from "../parser/types.js";
import { HTDC_SCHEMA_VERSION } from "../schema.js";
import type {
    DirectiveConfig,
    HTDCDocument,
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
    ParseDocumentOptions,
} from "../types.js";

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

function headingNode(el: RulesetAST): HTDCHeadingNode {
    const { id, config } = splitConfig(el.config);
    const nodeConfig: DirectiveConfig = { ...(config ?? {}) };

    // `enum: true` asks renderers to include the heading in numbering. The
    // actual number is resolved at render time, never stored in the document.
    if (el.type !== "h4") nodeConfig.enum = true;

    return {
        type: el.type as HTDCHeadingNode["type"],
        contents: [textNode(el.txt)],
        ...(id === undefined ? {} : { id }),
        ...(Object.keys(nodeConfig).length === 0 ? {} : { config: nodeConfig }),
    };
}

function paragraphNode(el: RulesetAST): HTDCParagraphNode {
    const { id, config } = splitConfig(el.config);

    return {
        type: "p",
        contents: parseInline(el.txt),
        ...(id === undefined ? {} : { id }),
        ...(config === undefined ? {} : { config }),
    };
}

function itemNode(el: RulesetAST): HTDCListItemNode {
    const { id, config } = splitConfig(el.config);

    return {
        type: "item",
        contents: parseInline(el.txt),
        ...(id === undefined ? {} : { id }),
        ...(config === undefined ? {} : { config }),
    };
}

function listNode(el: RulesetAST): HTDCListNode {
    const { id, config } = splitConfig(el.config);

    return {
        type: "list",
        listType: el.txt as HTDCListType,
        contents: [],
        ...(id === undefined ? {} : { id }),
        ...(config === undefined ? {} : { config }),
    };
}

function imageNode(el: RulesetAST): HTDCImageNode {
    const { id, config } = splitConfig(el.config);
    const width = el.width
        ?? (typeof config?.width === "number" ? config.width : undefined)
        ?? DEFAULT_IMAGE_WIDTH;
    const alt = typeof config?.title === "string" ? config.title : undefined;

    const nodeConfig: DirectiveConfig = { ...(config ?? {}), width };
    delete nodeConfig.title;

    return {
        type: "img",
        src: el.txt,
        ...(alt === undefined ? {} : { alt }),
        ...(id === undefined ? {} : { id }),
        config: nodeConfig,
    };
}

/**
 * Parse `.htdc` source into an {@link HTDCDocument}.
 *
 * The result follows the HTDC Schema envelope: `schemaVersion`, `meta`, and a
 * `root` AST. Title and subtitle are metadata, headings use `config.enum`,
 * and `*italic*` runs become text nodes with marks. Nothing is rendered to
 * HTML or PDF.
 */
export function parseDocument(src: string, options: ParseDocumentOptions = {}): HTDCDocument {
    const meta: Partial<HTDCMeta> = { ...options.meta };
    const root: HTDCDocument["root"] = [];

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
                    list = { type: "list", listType: "ul", contents: [] };
                    root.push(list);
                }

                flushItem();
                item = itemNode(el);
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
