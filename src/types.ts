import type { HTDCSchemaVersion } from "./schema.js";

/** A value that can appear in a directive config object. */
export type ConfigPrimitive = string | number | boolean | null;

/** Flat key-value pairs parsed from a directive's trailing `{ ... }` object. */
export type DirectiveConfig = Record<string, ConfigPrimitive>;

/** A non-structural annotation on inline text. */
export type HTDCMark =
    | { type: 'italic' }
    | { type: 'bold' }
    | { type: 'code' }
    | { type: 'link'; href: string };

/** Inline content inside a block node. */
export interface HTDCTextNode {
    type: 'text';
    value: string;
    /** Applied to the whole text node; omitted when there are no marks. */
    marks?: HTDCMark[];
}

/** Inline nodes defined by the schema. Only text is produced today. */
export type HTDCInlineNode = HTDCTextNode;

export interface HTDCNodeBase {
    /** Document-scoped identifier, used as a reference target. */
    id?: string;
    /** Node-specific options. */
    config?: DirectiveConfig;
}

export interface HTDCSectionNode extends HTDCNodeBase {
    type: 'section';
    contents: HTDCBlockNode[];
}

export type HTDCHeadingLevel = 1 | 2 | 3 | 4;

export interface HTDCHeadingNode extends HTDCNodeBase {
    type: 'h1' | 'h2' | 'h3' | 'h4';
    contents: HTDCInlineNode[];
}

export interface HTDCParagraphNode extends HTDCNodeBase {
    type: 'p';
    contents: HTDCInlineNode[];
}

export type HTDCListType = 'ul' | 'ol' | 'dl';

export interface HTDCListItemNode extends HTDCNodeBase {
    type: 'item';
    contents: HTDCInlineNode[];
}

export interface HTDCListNode extends HTDCNodeBase {
    type: 'list';
    listType: HTDCListType;
    contents: HTDCListItemNode[];
}

export interface HTDCImageNode extends HTDCNodeBase {
    type: 'img';
    src: string;
    /** Alternative text, taken from the `title` option when present. */
    alt?: string;
}

export interface HTDCBreakNode {
    type: 'br';
}

/** A block node in the document AST. */
export type HTDCBlockNode =
    | HTDCSectionNode
    | HTDCHeadingNode
    | HTDCParagraphNode
    | HTDCListNode
    | HTDCImageNode
    | HTDCBreakNode;

/** Document metadata, as defined by the HTDC Schema envelope. */
export interface HTDCMeta {
    /** Human-readable document title. Required and non-empty. */
    title: string;
    subtitle?: string;
    authors?: string[];
    /** ISO 8601 date or date-time. */
    date?: string;
    /** BCP 47 language tag. */
    lang?: string;
    keywords?: string[];
    /** Suggested output filename, without extension. */
    filename?: string;
}

/**
 * An HTDC Document (HTDC Doc): the JSON-serializable contract between
 * producers such as this parser and consumers such as renderers.
 *
 * The package stops at this representation. It does not emit HTML or PDF.
 */
export interface HTDCDocument {
    schemaVersion: HTDCSchemaVersion;
    meta: HTDCMeta;
    root: HTDCBlockNode[];
}

/** Alias matching the name used by the schema specification. */
export type HTDCDoc = HTDCDocument;

export interface ParseDocumentOptions {
    /**
     * Metadata supplied by the caller. Values parsed from the source take
     * precedence, so this can provide a fallback title or extra metadata.
     */
    meta?: Partial<HTDCMeta>;
}

export interface ImgConfig {
    title?: string;
    width?: number;
}
