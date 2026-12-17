import type {
    HTDCBlockquoteConfig,
    HTDCCodeBlockConfig,
    HTDCFigureConfig,
    HTDCHeadingConfig,
    HTDCImageConfig,
    HTDCListConfig,
    HTDCListType,
    HTDCNodeConfig,
    HTDCOrderedListMarker,
    HTDCPagination,
    HTDCSectionConfig,
    HTDCTableCellConfig,
    HTDCTableConfig,
    HTDCTableOfContentsConfig,
} from "@htdc/schema/types";

import type { DirectiveConfig } from "./parser/types.js";

const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

const ORDERED_LIST_MARKERS: ReadonlySet<string> = new Set([
    "decimal",
    "decimal-parenthesis",
    "lower-alpha",
    "lower-alpha-parenthesis",
    "upper-alpha",
    "upper-alpha-parenthesis",
    "lower-roman",
    "lower-roman-parenthesis",
    "upper-roman",
    "upper-roman-parenthesis",
    "hierarchical-decimal",
]);

const SECTION_BREAKS: ReadonlySet<string> = new Set([
    "continuous",
    "newPage",
    "oddPage",
    "evenPage",
]);

const PAGE_NUMBER_FORMATS: ReadonlySet<string> = new Set([
    "decimal",
    "lower-alpha",
    "upper-alpha",
    "lower-roman",
    "upper-roman",
]);

const TABLE_CELL_SCOPES: ReadonlySet<string> = new Set([
    "row",
    "col",
    "rowgroup",
    "colgroup",
]);

/**
 * Move a valid string `id` out of a directive config and into the node itself.
 *
 * HTDC Schema 1.0 treats `id` as a node field, while `.htdc` config objects
 * are key-value maps, so `{ id: intro; class: opening }` becomes
 * `{ id: "intro", config: { class: "opening" } }`. An ID that does not match
 * the schema syntax stays in `config`, where consumers ignore it, instead of
 * producing an invalid node ID.
 */
export function splitConfig(config?: DirectiveConfig): { id?: string; config?: DirectiveConfig } {
    if (!config) return {};

    const rest = { ...config };
    let id: string | undefined;

    if (typeof rest.id === "string" && ID_PATTERN.test(rest.id)) {
        id = rest.id;
        delete rest.id;
    }

    return {
        ...(id === undefined ? {} : { id }),
        ...(Object.keys(rest).length === 0 ? {} : { config: rest }),
    };
}

function sanitizeScreenOnly(config: DirectiveConfig): DirectiveConfig {
    const sanitized = { ...config };

    if ("screenOnly" in sanitized && typeof sanitized.screenOnly !== "boolean") {
        delete sanitized.screenOnly;
    }

    return sanitized;
}

function omitWhenEmpty<T extends object>(config: T): T | undefined {
    return Object.keys(config).length === 0 ? undefined : config;
}

function isRecord(value: unknown): value is DirectiveConfig {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Convert flat directive options to a schema node config.
 *
 * Unknown keys are preserved because HTDC Schema 1.0 requires consumers to
 * ignore unknown config fields. Known fields with invalid values are dropped
 * so the producer does not emit a document its own schema validator would
 * reject.
 */
export function nodeConfig(config?: DirectiveConfig): HTDCNodeConfig | undefined {
    if (!config) return undefined;
    return omitWhenEmpty(sanitizeScreenOnly(config));
}

/**
 * Convert heading options, translating the pre-1.0 `enum` option to
 * `config.numbered`. Levels 1-3 are numbered by default; level 4 is not.
 */
export function headingConfig(
    config: DirectiveConfig | undefined,
    level: 1 | 2 | 3 | 4,
): HTDCHeadingConfig | undefined {
    const sanitized = sanitizeScreenOnly(config ?? {});
    const legacyEnum = sanitized.enum;
    delete sanitized.enum;

    if (typeof sanitized.numbered !== "boolean") {
        delete sanitized.numbered;
        if (typeof legacyEnum === "boolean") sanitized.numbered = legacyEnum;
    }

    if (sanitized.numbered === undefined && level !== 4) {
        sanitized.numbered = true;
    }

    return omitWhenEmpty(sanitized as HTDCHeadingConfig);
}

/** Convert list options and drop marker/start values Schema 1.0 rejects. */
export function listConfig(
    config: DirectiveConfig | undefined,
    listType: HTDCListType,
): HTDCListConfig | undefined {
    if (!config) return undefined;

    const sanitized = sanitizeScreenOnly(config);

    if (
        listType !== "ordered" ||
        typeof sanitized.marker !== "string" ||
        !ORDERED_LIST_MARKERS.has(sanitized.marker)
    ) {
        delete sanitized.marker;
    }

    if (
        listType !== "ordered" ||
        typeof sanitized.start !== "number" ||
        !Number.isInteger(sanitized.start) ||
        sanitized.start < 0
    ) {
        delete sanitized.start;
    }

    return omitWhenEmpty(sanitized as HTDCListConfig & { marker?: HTDCOrderedListMarker });
}

/** Convert image options; `title` is handled by the caller as `alt`. */
export function imageConfig(
    config: DirectiveConfig | undefined,
    width: number,
): HTDCImageConfig {
    const sanitized = sanitizeScreenOnly(config ?? {});
    delete sanitized.title;

    return {
        ...sanitized,
        width,
    };
}

/**
 * Validate a nested `pagination` config object, dropping fields Schema 1.0
 * rejects. Returns `undefined` when nothing valid remains, since an absent
 * pagination and an empty one mean the same thing.
 */
export function paginationConfig(value: unknown): HTDCPagination | undefined {
    if (!isRecord(value)) return undefined;

    const pagination: HTDCPagination = {};

    if (typeof value.break === "string" && SECTION_BREAKS.has(value.break)) {
        pagination.break = value.break as HTDCPagination["break"];
    }

    if (isRecord(value.numbering)) {
        const numbering: NonNullable<HTDCPagination["numbering"]> = {};

        if (
            typeof value.numbering.format === "string" &&
            PAGE_NUMBER_FORMATS.has(value.numbering.format)
        ) {
            numbering.format = value.numbering.format as typeof numbering.format;
        }
        if (
            typeof value.numbering.start === "number" &&
            Number.isInteger(value.numbering.start) &&
            value.numbering.start >= 1
        ) {
            numbering.start = value.numbering.start;
        }
        if (typeof value.numbering.include === "boolean") {
            numbering.include = value.numbering.include;
        }

        if (Object.keys(numbering).length > 0) pagination.numbering = numbering;
    }

    return omitWhenEmpty(pagination);
}

/** Convert section options, validating the nested `pagination` object. */
export function sectionConfig(
    config: DirectiveConfig | undefined,
): HTDCSectionConfig | undefined {
    if (!config) return undefined;

    const sanitized = sanitizeScreenOnly(config);
    const pagination = paginationConfig(sanitized.pagination);
    delete sanitized.pagination;
    if (pagination !== undefined) sanitized.pagination = pagination as DirectiveConfig;

    return omitWhenEmpty(sanitized as HTDCSectionConfig);
}

/** Convert figure/table options (`label`, `numbered`); caption is a field. */
export function captionConfig(
    config: DirectiveConfig | undefined,
): HTDCFigureConfig | HTDCTableConfig | undefined {
    if (!config) return undefined;

    const sanitized = sanitizeScreenOnly(config);
    delete sanitized.caption;

    if (typeof sanitized.label !== "string") delete sanitized.label;
    if (typeof sanitized.numbered !== "boolean") delete sanitized.numbered;

    return omitWhenEmpty(sanitized as HTDCFigureConfig);
}

/** Convert blockquote options; `attribution` must be a plain string. */
export function blockquoteConfig(
    config: DirectiveConfig | undefined,
): HTDCBlockquoteConfig | undefined {
    if (!config) return undefined;

    const sanitized = sanitizeScreenOnly(config);
    if (typeof sanitized.attribution !== "string") delete sanitized.attribution;

    return omitWhenEmpty(sanitized as HTDCBlockquoteConfig);
}

/** Convert code-block options; `language` must be a non-empty string. */
export function codeBlockConfig(
    config: DirectiveConfig | undefined,
    language?: string,
): HTDCCodeBlockConfig | undefined {
    const sanitized = sanitizeScreenOnly(config ?? {});

    if (typeof sanitized.language !== "string" || sanitized.language.trim() === "") {
        delete sanitized.language;
        if (language !== undefined && language.trim() !== "") {
            sanitized.language = language.trim();
        }
    }

    return omitWhenEmpty(sanitized as HTDCCodeBlockConfig);
}

/** Convert table-of-contents options; `depth` is an integer from 1 to 4. */
export function tableOfContentsConfig(
    config: DirectiveConfig | undefined,
): HTDCTableOfContentsConfig | undefined {
    if (!config) return undefined;

    const sanitized = sanitizeScreenOnly(config);
    delete sanitized.title;

    if (
        typeof sanitized.depth !== "number" ||
        !Number.isInteger(sanitized.depth) ||
        sanitized.depth < 1 ||
        sanitized.depth > 4
    ) {
        delete sanitized.depth;
    }

    return omitWhenEmpty(sanitized as HTDCTableOfContentsConfig);
}

/**
 * Convert table-cell options. `scope` is meaningful only on header cells;
 * `colspan`/`rowspan` are integers of at least 1.
 */
export function tableCellConfig(
    config: DirectiveConfig | undefined,
    header: boolean,
): HTDCTableCellConfig | undefined {
    if (!config) return undefined;

    const sanitized = sanitizeScreenOnly(config);

    if (
        !header ||
        typeof sanitized.scope !== "string" ||
        !TABLE_CELL_SCOPES.has(sanitized.scope)
    ) {
        delete sanitized.scope;
    }

    for (const span of ["colspan", "rowspan"] as const) {
        const value = sanitized[span];
        if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
            delete sanitized[span];
        }
    }

    return omitWhenEmpty(sanitized as HTDCTableCellConfig);
}
