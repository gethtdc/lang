# HTDC Lang

The language processor for [HTDC](https://htdc.sadgabi20.dev/) (**HyperText Document Composition**).

It parses `.htdc` markup into an **HTDC Document** (an *HTDC Doc*): the JSON-serializable model defined by [HTDC Schema 1.0](https://github.com/gethtdc/schema). Lang covers the full Schema 1.0 inventory — every block node, inline node, and mark — from both `.htdc` source and the chainable builder API. The document model types come from [`@htdc/schema`](https://www.npmjs.com/package/@htdc/schema), which is a dependency of this package. The package stops there — it does **not** emit HTML, PDF, or any other rendered format. Rendering is left to separate consumers.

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

`root` is an ordered array of block nodes. Lang produces the full HTDC Schema 1.0 block inventory:

| Node | `.htdc` syntax | Shape |
| --- | --- | --- |
| `section` | `/section name {…}` … `/endsection` | `{ type: "section", id?, contents: Block[], config? }` |
| `abstract` | `/abstract` … `/endabstract` | `{ type: "abstract", contents: Block[], id?, config? }` |
| `blockquote` | `/blockquote { attribution }` … `/endblockquote` | `{ type: "blockquote", contents: Block[], id?, config? }` |
| `figure` | `/figure Caption {…}` … `/endfigure` | `{ type: "figure", contents: Block[], caption?, id?, config? }` |
| `heading1`–`heading4` | `/h1` … `/h4` | `{ type: "heading1", contents: Inline[], id?, config? }` |
| `tableOfContents` | `/toc Title { depth }` | `{ type: "tableOfContents", title?, id?, config? }` |
| `paragraph` | plain text | `{ type: "paragraph", contents: Inline[], id?, config? }` |
| `codeBlock` | `/code.language` … `/endcode`, or a ```` ``` ```` fence | `{ type: "codeBlock", value, id?, config? }` |
| `footnote` | `/footnote id` … `/endfootnote` | `{ type: "footnote", id, contents: Block[], config? }` |
| `list` / `listItem` | `/list.ul`, `/list.ol`, `/list.dl` with `- ` items | `{ type: "list", listType, contents: ListItem[], id?, config? }` |
| `table` (+ `tableHead`/`tableBody`/`tableFoot`/`tableRow`/cells) | `/table Caption {…}`, `/head`, `/body`, `/foot`, `\| cell \|` rows, `/endtable` | `{ type: "table", contents: RowGroup[], caption?, id?, config? }` |
| `bibliography` / `bibliographyEntry` | `/bibliography`, `/entry.book key { fields }`, `/endbibliography` | `{ type: "bibliography", contents: Entry[], id?, config? }` |
| `image` | `/img <path> { width, title }` | `{ type: "image", src, alt?, id?, config? }` |
| `lineBreak` | `/br`, `/br 2`, inline `\n` | `{ type: "lineBreak", config?: { count } }` |
| `thematicBreak` | `/hr` | `{ type: "thematicBreak", id?, config? }` |
| `extension` | `/extension.namespace.name { data }` | `{ type: "extension", namespace, name, data?, id?, config? }` |

Headings `heading1`–`heading3` carry `config.numbered: true`, which asks renderers to include them in automatic numbering. The actual number is resolved at render time and is never stored in the document. `heading4` is unnumbered by default. The pre-1.0 `enum` config option is still accepted as an alias for `numbered`.

Containers close with their `/end<name>` directive or with a generic `/end`, which closes the innermost open container. An indented block directive after a list item attaches the block to that item, which is how nested lists and rich item contents are written:

```text
/list.ul
- Parent item
  /list.ol { marker: lower-alpha }
  - Nested item
  /endlist
- Second item
  /code { language: text }
  verbatim block inside the item
  /endcode
```

### Inline nodes and marks

Inline markup produces text nodes with marks, plus the reference inlines:

| Syntax | Emits |
| --- | --- |
| `*text*` | `text` with an `italic` mark |
| `**text**` | `text` with a `bold` mark |
| `***text***` | `text` with `bold` + `italic` marks |
| `` `text` `` | `text` with a `code` mark (verbatim inside) |
| `[text](href)` | the inner inlines with a `link` mark |
| `~text~` | `text` with a `subscript` mark |
| `^text^` | `text` with a `superscript` mark |
| `@ref[id]`, `@ref[id\|title]`, `@ref[id\|number]` | `ref` node |
| `@cite[key]`, `@cite[key1, key2]`, `@cite[key\|author-year]` | `citation` node |
| `@fn[id]` | `footnoteRef` node |
| `\n` | inline `lineBreak` node (repeats merge into `config.count`) |

Marks nest (`*[text](href)*` is italic + link) and apply to reference nodes too (`*@ref[intro|title]*`). Unmatched delimiters stay literal text, and `\*`, `` \` ``, `\@`, `\\`, and friends escape a delimiter. Subscript and superscript cannot combine; the innermost mark wins.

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

Config objects nest, so structured options such as section pagination are written directly:

```text
/section body {
  pagination: {
    break: newPage
    numbering: { format: decimal; start: 1; include: true }
  }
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

Known config fields with values Schema 1.0 would reject (an unknown pagination `break`, a table-of-contents `depth` outside 1–4, a `scope` on a data cell, …) are dropped instead of emitted invalid. Unknown keys pass through, because consumers must ignore them.

## API

| Export | Purpose |
| --- | --- |
| `htdc2doc(src, options?)` | Parse `.htdc` source into an `HTDCDocument`. |
| `parseDocument(src, options?)` | Same as `htdc2doc`. |
| `parse(src)` | Low-level parser: returns the flat AST. |
| `tokenize(src)` | Lexer used by the parser. |
| `parseInline(text)` | Parse inline markup into inline nodes with marks and references. |
| `refNode(target, format?)` | Build a `ref` inline node. |
| `citationNode(keys, format?)` | Build a `citation` inline node. |
| `footnoteRefNode(target)` | Build a `footnoteRef` inline node. |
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
doc.p("Write paragraphs with *italics* and @cite[knuth1984].");

doc.beginList("unordered");
doc.item("First item");
doc.item("Second item");
doc.endList("unordered");

doc.figureImage("./img/photo.png", "A photo", { width: 0.5, id: "fig-photo" });

doc.beginTable("Results");
doc.head().row(["Name", "Value"]);
doc.body().row(["Alpha", "1"]);
doc.endTable();

doc.beginBibliography();
doc.entry("knuth1984", "book", {
  author: "Donald E. Knuth",
  title: "The TeXbook",
  year: "1984",
});
doc.endBibliography();

const document = doc.toDocument();
```

Builder methods are chainable. Metadata helpers include `author`, `authors`, `date`, `lang`, and `keywords`. Containers route subsequently added blocks into themselves until their `end…` method: `section`/`endSection`, `beginAbstract`/`endAbstract`, `beginBlockquote`/`endBlockquote`, `beginFigure`/`endFigure`, `beginFootnote`/`endFootnote`, `beginList`/`endList`, `beginTable`/`endTable` (with `head`, `body`, `foot`, `row`, `headerRow`), and `beginBibliography`/`endBibliography` (with `entry`). One-paragraph shortcuts exist for `abstract(text)`, `blockquote(text, attribution)`, and `footnote(id, text)`; leaves include `toc`, `code`, `thematicBreak`/`hr`, `extension`, `img`, and `br(count)`. Inline source text uses the same markup as `.htdc` files, and `p` also accepts ready inline nodes. `add(node)` appends any ready-made block node.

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

- Metadata: `/filename`, `/title`, `/subtitle`, `/author` (repeatable), `/authors` (`;`-separated), `/date`, `/lang`, `/keywords` (`,`-separated)
- Headings and text: `/h1` through `/h4`, plain text paragraphs
- Containers: `/section`, `/abstract`, `/blockquote`, `/figure`, `/footnote`, each closed by `/end<name>` or `/end`
- Lists: `/list.ul`, `/list.ol`, `/list.dl` with `- ` items; indent a block directive to nest it inside the current item
- Tables: `/table Caption {…}`, `/head`, `/body`, `/foot`, `| cell | cell |` rows, `/endtable`. A `| --- |` separator row turns the previous row into the head. `= cell` marks a header cell; a cell may carry its own config (`| Beta { scope: row; rowspan: 2 } |`)
- Bibliography: `/bibliography`, `/entry.<bibtex-type> <key> { field: value; … }`, `/endbibliography`
- Leaves: `/toc Title { depth }`, `/code.language` … `/endcode` (or a ```` ``` ```` fence), `/img <path>`, `/hr`, `/br [count]`, `/extension.<namespace>.<name> { data: { … } }`

Plain text lines become paragraphs. Consecutive lines are joined with a single space. A blank line closes the current paragraph or list. Comments use `/* ... */`.

The source directives keep their short names, but the emitted document uses HTDC Schema 1.0 node names: `/h1`–`/h4` emit `heading1`–`heading4`, paragraphs emit `paragraph`, `/list.ul`, `/list.ol`, and `/list.dl` emit `list` nodes with `listType` `"unordered"`, `"ordered"`, and `"definition"`, list entries emit `listItem`, `/img` emits `image`, `/toc` emits `tableOfContents`, `/code` emits `codeBlock`, `/hr` emits `thematicBreak`, and `/br` emits `lineBreak`.

Definition-list items use `Term: description`. The term becomes the `listItem`'s leading inline content and the description becomes a following `paragraph`, matching the Schema 1.0 definition-list model:

```text
/list.dl
- Schema: The document model.
- Mark: A non-structural annotation on inline text.
```

Config objects accept `key: value` pairs separated by `;`, `,`, or newlines. Values may be numbers (`0.25`), percentages (`50%` → `0.5`), booleans, `null`, quoted strings, arrays (`[1, 2, 3]`), and nested config objects. Multi-line config objects indent their continuation lines.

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
