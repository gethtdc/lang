/** A primitive value that can appear in a directive config object. */
export type ConfigPrimitive = string | number | boolean | null;

/**
 * A value that can appear in a directive config object. Config objects nest:
 * values may be primitives, arrays of values, or further config objects, so
 * options such as section pagination can be written in `.htdc` source:
 *
 * ```text
 * /section body { pagination: { break: newPage; numbering: { start: 1 } } }
 * ```
 */
export type ConfigValue =
    | ConfigPrimitive
    | ConfigValue[]
    | { [key: string]: ConfigValue };

/** Key-value pairs parsed from a directive's trailing `{ ... }` object. */
export type DirectiveConfig = Record<string, ConfigValue>;

export interface Token {
    type: 'IDENT' | 'SYMBOL' | 'SPACE' | 'UNKNOWN';
    value: string;
    line: number;
    char: number;
}

/**
 * Flat AST rule types emitted by the low-level parser. Source directive names
 * are kept short (`h1`, `img`, `toc`, `hr`, `br`); `parseDocument` maps them
 * to HTDC Schema 1.0 node names. Container directives come in open/close
 * pairs (`section`/`endsection`, `table`/`endtable`, …) and the generic
 * `/end` closes the innermost open container.
 */
export type RuleTypesAST =
    | 'filename' | 'comment' | 'title' | 'subtitle'
    | 'author' | 'authors' | 'date' | 'lang' | 'keywords'
    | 'h1' | 'h2' | 'h3' | 'h4' | 'p'
    | 'list' | 'item' | 'endlist' | 'img'
    | 'section' | 'endsection'
    | 'abstract' | 'endabstract'
    | 'blockquote' | 'endblockquote'
    | 'figure' | 'endfigure'
    | 'toc' | 'code' | 'hr' | 'br'
    | 'footnote' | 'endfootnote'
    | 'table' | 'endtable' | 'tableHead' | 'tableBody' | 'tableFoot' | 'tableRow'
    | 'bibliography' | 'endbibliography' | 'entry'
    | 'extension' | 'end'
    | undefined;

export type ListsTypes = 'ul' | 'ol' | 'dl';

/** One cell of a parsed table row: inline source text plus its own config. */
export interface TableCellAST {
    /** Inline source text of the cell (empty string for an empty cell). */
    txt: string;
    /** Key-value pairs from the cell's trailing `{ ... }` config object. */
    config?: DirectiveConfig;
    /** True when the cell was written with the header marker (`= text`). */
    header?: boolean;
}

export interface RulesetAST {
    type: RuleTypesAST;
    txt: string;
    /** The optional `.type` suffix of a directive, e.g. `ul` in `/list.ul`. */
    variant?: string;
    /** Key-value pairs extracted from a trailing `{ ... }` config object. */
    config?: DirectiveConfig;
    /** Image width from the legacy positional form (or a config `width`). */
    width?: number;
    /** Cells of a `tableRow` rule. */
    cells?: TableCellAST[];
}
