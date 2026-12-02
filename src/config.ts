import type { DirectiveConfig } from "./types.js";

/**
 * Move a string `id` out of a directive config and into the node itself.
 *
 * The schema treats `id` as a node field, while `.htdc` config objects are
 * flat key-value maps, so `{ id: intro; class: opening }` becomes
 * `{ id: "intro", config: { class: "opening" } }`.
 */
export function splitConfig(config?: DirectiveConfig): { id?: string; config?: DirectiveConfig } {
    if (!config) return {};

    const rest = { ...config };
    let id: string | undefined;

    if (typeof rest.id === "string") {
        id = rest.id;
        delete rest.id;
    }

    return {
        ...(id === undefined ? {} : { id }),
        ...(Object.keys(rest).length === 0 ? {} : { config: rest }),
    };
}
