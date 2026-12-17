// Build an HTDC Document programmatically with the chainable builder.
//
//   node examples/builder.js

import { HTDC } from "@htdc/lang";

const doc = new HTDC();

doc.fileName = "builder-example";

doc.title("A Short Paper")
    .subtitle("Built with the HTDC builder")
    .author("Ada Lovelace")
    .date("2026-12-05")
    .lang("en")
    .keywords("htdc", "document", "example")
    .toc("Contents", { depth: 3 })
    .abstract("The builder covers the full **Schema 1.0** inventory.")
    .section("main", {
        pagination: { break: "newPage", numbering: { format: "decimal", start: 1 } },
    })
    .h1("Introduction", { id: "intro" })
    .p("The builder produces the same *HTDC Document* as the parser, "
        + "with @ref[fig-photo|title] and @cite[knuth1984].@fn[fn-builder]")
    .h2("Lists")
    .beginList("unordered")
    .item("Chainable methods")
    .item("Typed nodes")
    .beginList("ordered")
    .item("Nested lists")
    .endList("ordered")
    .endList("unordered")
    .h2("Images and figures")
    .figureImage("./photo.png", "A photo", { width: 0.5, id: "fig-photo" })
    .blockquote("The schema is the product.", "The HTDC specification")
    .code("const document = doc.toDocument();\n", "javascript")
    .beginTable("Node kinds", { id: "tbl-kinds" })
    .head()
    .row(["Kind", "Examples"])
    .body()
    .row(["Block", "section, table, figure"])
    .row(["Inline", "text, ref, citation"])
    .endTable()
    .thematicBreak()
    .footnote("fn-builder", "Built, not parsed.")
    .extension("example", "callout", { tone: "note" })
    .beginBibliography()
    .entry("knuth1984", "book", {
        author: "Donald E. Knuth",
        title: "The TeXbook",
        publisher: "Addison-Wesley",
        year: "1984",
    })
    .endBibliography()
    .endSection();

console.log(JSON.stringify(doc.toDocument(), null, 2));
