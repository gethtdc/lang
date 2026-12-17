export { HTDC } from "./api.js";
export type { HTDCHeadingLevel, ImgConfig } from "./api.js";
export { splitConfig } from "./config.js";
export { DEFAULT_IMAGE_WIDTH } from "./defaults.js";

export {
    htdc2doc,
    htdc2document,
    parseDocument,
    parseInline,
} from "./document/index.js";
export type { HTDCDocument, ParseDocumentOptions } from "./document/index.js";

export { parse, tokenize } from "./parser/index.js";

export type {
    ConfigPrimitive,
    DirectiveConfig,
    ListsTypes,
    RulesetAST,
    RuleTypesAST,
    Token,
} from "./parser/types.js";

export { HTDC_SCHEMA_VERSION } from "./schema.js";
export type { HTDCSchemaVersion } from "./schema.js";

export type * from "@htdc/schema/types";
export type { HTDCBlockNodeBase as HTDCNodeBase } from "@htdc/schema/types";
