# HTDC Lang

The language processor for [HTDC](https://htdc.sadgabi20.dev/) (**HyperText Document Composition**).

It parses `.htdc` markup into an **HTDC Document** (an *HTDC Doc*): the JSON-serializable model defined by [HTDC Schema 1.0](https://github.com/gethtdc/schema). The document model types come from [`@htdc/schema`](https://www.npmjs.com/package/@htdc/schema), which is a dependency of this package. The package stops there — it does **not** emit HTML, PDF, or any other rendered format. Rendering is left to separate consumers.

```ts
import { htdc2doc } from "@htdc/lang";

const document = htdc2doc(`
/filename my-paper
/title A Short Paper
/subtitle Made with HTDC

/h1 Introduction
Write normally. Use *asterisks* for italics.

/list.ul
- First item
- Second item
`);

console.log(JSON.stringify(document, null, 2));
```

Output:

```json
{
  "schemaVersion": "1.0",
  "meta": {
    "filename": "my-paper",
    "title": "A Short Paper",
    "subtitle": "Made with HTDC"
  },
  "root": [
    {
      "type": "heading1",
      "contents": [{ "type": "text", "value": "Introduction" }],
      "config": { "numbered": true }
    },
    {
      "type": "paragraph",
      "contents": [
        { "type": "text", "value": "Write normally. Use " },
        { "type": "text", "value": "asterisks", "marks": [{ "type": "italic" }] },
        { "type": "text", "value": " for italics." }
      ]
    },
    {
      "type": "list",
      "listType": "unordered",
      "contents": [
        { "type": "listItem", "contents": [{ "type": "text", "value": "First item" }] },
        { "type": "listItem", "contents": [{ "type": "text", "value": "Second item" }] }
      ]
    }
  ]
}
```

## Install

```sh
pnpm add @htdc/lang
```

The package is ESM-only and requires Node.js 20 or newer. It emits HTDC Schema `1.0` documents and depends on `@htdc/schema` `^1.0.0` for the document model types.

## The HTDC Document

`parseDocument` / `htdc2doc` returns an `HTDCDocument` following the HTDC Schema 1.0 envelope. `HTDCDocument` is the `HTDCDoc` type from `@htdc/schema/types`, narrowed to the emitted schema version; the schema node, inline, mark, and metadata types are re-exported from `@htdc/lang`:

```ts
interface HTDCDocument {
  schemaVersion: "1.0";
  meta: HTDCMeta;
  root: HTDCBlockNode[];
}

interface HTDCMeta {
  title: string;
  subtitle?: string;
  authors?: string[];
  date?: string;
  lang?: string;
  keywords?: string[];
  filename?: string;
}
```

`meta.title` is required and must be non-empty. The parser throws when the source has no `/title` (unless a fallback is supplied through `options.meta`).

### Block nodes

`root` is an ordered array of block nodes. Lang currently produces this subset of the HTDC Schema 1.0 block inventory:

| Node | Shape |
| --- | --- |
| `section` | `{ type: "section", id?, contents: Block[], config? }` |
| `heading1`–`heading4` | `{ type: "heading1", contents: Inline[], id?, config? }` |
| `paragraph` | `{ type: "paragraph", contents: Inline[], id?, config? }` |
| `list` | `{ type: "list", listType: "unordered" \| "ordered" \| "definition", contents: ListItem[], id?, config? }` |
| `listItem` | `{ type: "listItem", contents: Array<Inline \| Block>, id?, config? }` |
| `image` | `{ type: "image", src, alt?, id?, config? }` |
| `lineBreak` | `{ type: "lineBreak", config?: { count } }` |

Headings `heading1`–`heading3` carry `config.numbered: true`, which asks renderers to include them in automatic numbering. The actual number is resolved at render time and is never stored in the document. `heading4` is unnumbered by default. The pre-1.0 `enum` config option is still accepted as an alias for `numbered`.

### Inline nodes and marks

Lang currently produces inline text nodes. Italics are represented as marks, not markup:

```ts
interface HTDCTextNode {
  type: "text";
  value: string;
  marks?: HTDCMark[];
}

type HTDCMark =
  | { type: "italic" }
  | { type: "bold" }
  | { type: "code" }
  | { type: "link"; href: string }
  | { type: "subscript" }
  | { type: "superscript" };
```

Only `italic` is produced from `.htdc` source today; the other mark types are defined by HTDC Schema 1.0 but do not have `.htdc` syntax yet. Schema 1.0 also defines `ref`, `citation`, and `footnoteRef` inline nodes, which Lang does not produce yet.

### Config and IDs

A directive's config object is preserved on the node, with known Schema 1.0 fields normalized. A valid string `id` is lifted to the node's `id` field:

```text
/h1 Introduction { id: intro; class: opening }
```

```json
{
  "type": "heading1",
  "id": "intro",
  "contents": [{ "type": "text", "value": "Introduction" }],
  "config": { "class": "opening", "numbered": true }
}
```

For images, `width` is kept in `config` and `title` becomes the node's `alt` text:

```text
/img ./photo.png { width: 50%; title: "A destroyer at sea" }
```

```json
{
  "type": "image",
  "src": "./photo.png",
  "alt": "A destroyer at sea",
  "config": { "width": 0.5 }
}
```

## API

| Export | Purpose |
| --- | --- |
| `htdc2doc(src, options?)` | Parse `.htdc` source into an `HTDCDocument`. |
| `parseDocument(src, options?)` | Same as `htdc2doc`. |
| `parse(src)` | Low-level parser: returns the flat AST. |
| `tokenize(src)` | Lexer used by the parser. |
| `parseInline(text)` | Split `*italic*` text into inline text nodes with marks. |
| `HTDC` | Chainable builder that produces an `HTDCDocument`. |
| `HTDC_SCHEMA_VERSION` | The emitted schema version (`"1.0"`). |

`options` accepts fallback metadata:

```ts
interface ParseDocumentOptions {
  meta?: Partial<HTDCMeta>;
}
```

Metadata parsed from the source takes precedence over `options.meta`, so the option can provide a title fallback or extra fields such as `lang`.

## Building a document programmatically

```ts
import { HTDC } from "@htdc/lang";

const doc = new HTDC();

doc.fileName = "my-paper";

doc.title("A Short Paper");
doc.subtitle("Made with HTDC");

doc.h1("Introduction");
doc.p("Write paragraphs with *italics*.");

doc.beginList("unordered");
doc.item("First item");
doc.item("Second item");
doc.endList("unordered");

doc.img("./img/photo.png", { width: 0.5, title: "Photo" });

const document = doc.toDocument();
```

Builder methods are chainable. Metadata helpers include `author`, `authors`, `date`, `lang`, and `keywords`. `section(name)` starts a section and routes subsequent blocks into it; `endSection()` returns to the root. `beginList` and `endList` use the Schema 1.0 list types (`"unordered"`, `"ordered"`, and `"definition"`). Definition-list items use the same `Term: description` convention as `.htdc` source. `br(count)` emits one `lineBreak` node, with `config.count` when `count` is greater than 1.

## Examples

Runnable examples live in [`examples/`](../../examples) at the repository root — they are development material and are not part of the published package. From the repository root:

```sh
pnpm example           # parse examples/sample.htdc and print the document
pnpm example:builder   # build a document with the HTDC builder
pnpm examples          # run both
```

To parse any other file:

```sh
node examples/parse.js path/to/document.htdc
```

The example scripts import `@htdc/lang` by package name, so they also verify the package's `exports` map.

## `.htdc` syntax

A directive has the form:

```text
/name.type? txt? {configObject}?
```

Supported directives:

- `/filename`, `/title`, `/subtitle`
- `/h1` through `/h4`
- `/list.ul`, `/list.ol`, `/list.dl`
- `/img <path>` with optional `{ width, title }`

Plain text lines become paragraphs. Consecutive lines are joined with a single space. A blank line or a directive closes the current paragraph or list. `*text*` becomes an italic mark. Comments use `/* ... */`.

The source directives keep their short names, but the emitted document uses HTDC Schema 1.0 node names: `/h1`–`/h4` emit `heading1`–`heading4`, paragraphs emit `paragraph`, `/list.ul`, `/list.ol`, and `/list.dl` emit `list` nodes with `listType` `"unordered"`, `"ordered"`, and `"definition"`, list entries emit `listItem`, and `/img` emits `image`.

Definition-list items use `Term: description`. The term becomes the `listItem`'s leading inline content and the description becomes a following `paragraph`, matching the Schema 1.0 definition-list model:

```text
/list.dl
- Schema: The document model.
- Mark: A non-structural annotation on inline text.
```

Config objects accept flat `key: value` pairs separated by `;`, `,`, or newlines. Values may be numbers (`0.25`), percentages (`50%` → `0.5`), booleans, `null`, or quoted strings.

## Development

This package lives in the `packages/lang` directory of a pnpm workspace. From the repository root:

```sh
pnpm install
pnpm build
pnpm test
pnpm examples
pnpm pack:dry-run
```

Tests and examples live at the repository root (`test/`, `examples/`) and run against this package by name through the workspace; they are not published. The published tarball contains only `dist`, this README, the license, and `package.json`.

## License

[MIT](LICENSE) © 2026 HTDC
