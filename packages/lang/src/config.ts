import type {
    HTDCHeadingConfig,
    HTDCImageConfig,
    HTDCListConfig,
    HTDCListType,
    HTDCNodeConfig,
    HTDCOrderedListMarker,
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

/**
 * Move a valid string `id` out of a directive config and into the node itself.
 *
 * HTDC Schema 1.0 treats `id` as a node field, while `.htdc` config objects
 * are flat key-value maps, so `{ id: intro; class: opening }` becomes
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

/**
 * Convert flat directive options to a schema node config.
 *
 * Unknown keys are preserved because HTDC Schema 1.0 requires consumers to
 * ignore unknown config fields. Known fields with invalid primitive values
 * are dropped so the producer does not emit a document its own schema
 * validator would reject.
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
