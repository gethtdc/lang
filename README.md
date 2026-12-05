# HTDC Lang

The language processor for [HTDC](https://htdc.sadgabi20.dev/) (**HyperText Document Compositor**).

It parses `.htdc` markup into an **HTDC Document** (an *HTDC Doc*): the JSON-serializable model defined by the [HTDC Schema](https://github.com/gethtdc/schema). The package stops there — it does **not** emit HTML, PDF, or any other rendered format. Rendering is left to separate consumers.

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
  "schemaVersion": "0.1",
  "meta": {
    "filename": "my-paper",
    "title": "A Short Paper",
    "subtitle": "Made with HTDC"
  },
  "root": [
    {
      "type": "h1",
      "contents": [{ "type": "text", "value": "Introduction" }],
      "config": { "enum": true }
    },
    {
      "type": "p",
      "contents": [
        { "type": "text", "value": "Write normally. Use " },
        { "type": "text", "value": "asterisks", "marks": [{ "type": "italic" }] },
        { "type": "text", "value": " for italics." }
      ]
    },
    {
      "type": "list",
      "listType": "ul",
      "contents": [
        { "type": "item", "contents": [{ "type": "text", "value": "First item" }] },
        { "type": "item", "contents": [{ "type": "text", "value": "Second item" }] }
      ]
    }
  ]
}
```

## Install

```sh
pnpm add @htdc/lang
```

The package is ESM-only and requires Node.js 20 or newer.

## The HTDC Document

`parseDocument` / `htdc2doc` returns an `HTDCDocument` following the HTDC Schema envelope:

```ts
interface HTDCDocument {
  schemaVersion: "0.1";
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

`root` is an ordered array of block nodes:

| Node | Shape |
| --- | --- |
| `section` | `{ type: "section", id?, contents: Block[], config? }` |
| `h1`–`h4` | `{ type: "h1", contents: Inline[], id?, config? }` |
| `p` | `{ type: "p", contents: Inline[], id?, config? }` |
| `list` | `{ type: "list", listType: "ul" \| "ol" \| "dl", contents: Item[], id?, config? }` |
| `item` | `{ type: "item", contents: Inline[], id?, config? }` |
| `img` | `{ type: "img", src, alt?, id?, config? }` |
| `br` | `{ type: "br" }` |

Headings `h1`–`h3` carry `config.enum: true`, which asks renderers to include them in automatic numbering. The actual number is resolved at render time and is never stored in the document. `h4` is unnumbered.

### Inline nodes and marks

Inline content is an array of text nodes. Italics are represented as marks, not markup:

```ts
type HTDCInlineNode = {
  type: "text";
  value: string;
  marks?: HTDCMark[];
};

type HTDCMark =
  | { type: "italic" }
  | { type: "bold" }
  | { type: "code" }
  | { type: "link"; href: string };
```

Only `italic` is produced from `.htdc` source today; the other mark types are reserved by the schema.

### Config and IDs

A directive's config object is preserved on the node. A string `id` is lifted to the node's `id` field:

```text
/h1 Introduction { id: intro; class: opening }
```

```json
{
  "type": "h1",
  "id": "intro",
  "contents": [{ "type": "text", "value": "Introduction" }],
  "config": { "class": "opening", "enum": true }
}
```

For images, `width` is kept in `config` and `title` becomes the node's `alt` text:

```text
/img ./photo.png { width: 50%; title: "A destroyer at sea" }
```

```json
{
  "type": "img",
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
| `HTDC_SCHEMA_VERSION` | The emitted schema version (`"0.1"`). |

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

doc.beginList("ul");
doc.item("First item");
doc.item("Second item");
doc.endList("ul");

doc.img("./img/photo.png", { width: 0.5, title: "Photo" });

const document = doc.toDocument();
```

Builder methods are chainable. Metadata helpers include `author`, `authors`, `date`, `lang`, and `keywords`. `section(name)` starts a section and routes subsequent blocks into it; `endSection()` returns to the root.

## Examples

Runnable examples live in [`examples/`](./examples):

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

Config objects accept flat `key: value` pairs separated by `;`, `,`, or newlines. Values may be numbers (`0.25`), percentages (`50%` → `0.5`), booleans, `null`, or quoted strings.

## Development

This repository uses [pnpm](https://pnpm.io/).

```sh
pnpm install
pnpm build
pnpm test
pnpm examples
pnpm pack
```

## License

[MIT](LICENSE) © 2026 HTDC
