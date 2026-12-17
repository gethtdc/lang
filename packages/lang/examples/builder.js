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
    .h1("Introduction")
    .p("The builder produces the same *HTDC Document* as the parser.")
    .h2("Lists")
    .beginList("unordered")
    .item("Chainable methods")
    .item("Typed nodes")
    .endList("unordered")
    .h2("Images")
    .img("./photo.png", { width: 0.5, title: "A photo" });

console.log(JSON.stringify(doc.toDocument(), null, 2));
