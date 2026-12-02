import test from "node:test";
import assert from "node:assert/strict";

import {
    HTDC,
    HTDC_SCHEMA_VERSION,
    htdc2doc,
    parse,
    parseDocument,
    parseInline,
    tokenize,
} from "../dist/index.js";

test("emits an HTDC Document envelope and semantic AST", () => {
    const document = htdc2doc(`
/filename sample
/title Sample Document
/subtitle A subtitle

/h1 Introduction
First paragraph with *italic* text.

/h2 Details
/list.ul
- One
- Two with *emphasis*

/img ./photo.png { width: 50%; title: "A photo" }
`);

    assert.deepEqual(Object.keys(document).sort(), ["meta", "root", "schemaVersion"]);
    assert.equal(document.schemaVersion, HTDC_SCHEMA_VERSION);
    assert.deepEqual(document.meta, {
        filename: "sample",
        title: "Sample Document",
        subtitle: "A subtitle",
    });

    assert.deepEqual(document.root, [
        {
            type: "h1",
            contents: [{ type: "text", value: "Introduction" }],
            config: { enum: true },
        },
        {
            type: "p",
            contents: [
                { type: "text", value: "First paragraph with " },
                { type: "text", value: "italic", marks: [{ type: "italic" }] },
                { type: "text", value: " text." },
            ],
        },
        {
            type: "h2",
            contents: [{ type: "text", value: "Details" }],
            config: { enum: true },
        },
        {
            type: "list",
            listType: "ul",
            contents: [
                {
                    type: "item",
                    contents: [{ type: "text", value: "One" }],
                },
                {
                    type: "item",
                    contents: [
                        { type: "text", value: "Two with " },
                        { type: "text", value: "emphasis", marks: [{ type: "italic" }] },
                    ],
                },
            ],
        },
        {
            type: "img",
            src: "./photo.png",
            alt: "A photo",
            config: { width: 0.5 },
        },
    ]);
});

test("requires a title", () => {
    assert.throws(
        () => parseDocument("/h1 Introduction\nText"),
        /must have a \/title/,
    );

    const document = parseDocument("/h1 Introduction", {
        meta: { title: "Fallback title" },
    });

    assert.equal(document.meta.title, "Fallback title");
});

test("source metadata wins over caller metadata", () => {
    const document = parseDocument("/title Real title\n/h1 Heading", {
        meta: { title: "Fallback", lang: "en" },
    });

    assert.equal(document.meta.title, "Real title");
    assert.equal(document.meta.lang, "en");
});

test("headings use config.enum and lift ids out of config", () => {
    const document = parseDocument(`
/title Headings
/h1 Intro { id: intro; class: opening }
/h2 Child
/h3 Deep
/h4 Note
`);

    assert.deepEqual(document.root, [
        {
            type: "h1",
            id: "intro",
            contents: [{ type: "text", value: "Intro" }],
            config: { class: "opening", enum: true },
        },
        {
            type: "h2",
            contents: [{ type: "text", value: "Child" }],
            config: { enum: true },
        },
        {
            type: "h3",
            contents: [{ type: "text", value: "Deep" }],
            config: { enum: true },
        },
        {
            type: "h4",
            contents: [{ type: "text", value: "Note" }],
        },
    ]);
});

test("splits inline italics into text marks", () => {
    assert.deepEqual(parseInline("a *b* c"), [
        { type: "text", value: "a " },
        { type: "text", value: "b", marks: [{ type: "italic" }] },
        { type: "text", value: " c" },
    ]);

    assert.deepEqual(parseInline("plain text"), [
        { type: "text", value: "plain text" },
    ]);

    assert.deepEqual(parseInline("a *b"), [
        { type: "text", value: "a *b" },
    ]);

    assert.deepEqual(parseInline(""), []);
});

test("parses config values and drops comments", () => {
    const document = parseDocument(`
/title Config
/* a comment that must not appear */
/img ./x.png {
  width: 25%
  title: "A; B"
  hidden: true
  count: 3
  nothing: null
}
`);

    assert.equal(document.root.length, 1);
    assert.deepEqual(document.root[0], {
        type: "img",
        src: "./x.png",
        alt: "A; B",
        config: {
            width: 0.25,
            hidden: true,
            count: 3,
            nothing: null,
        },
    });
});

test("supports the legacy positional image width", () => {
    const document = parseDocument("/title Image\n/img ./x.png 0.35");

    assert.deepEqual(document.root[0], {
        type: "img",
        src: "./x.png",
        config: { width: 0.35 },
    });
});

test("builds the same document model programmatically", () => {
    const builder = new HTDC();

    builder.fileName = "built";
    builder
        .title("Built Document")
        .h1("Introduction")
        .p("Hello *world*.")
        .beginList("ol")
        .item("First")
        .item("Second")
        .endList("ol")
        .img("./image.png", { width: 0.5, title: "Image" })
        .br(2);

    const document = builder.toDocument();

    assert.equal(document.schemaVersion, "0.1");
    assert.deepEqual(document.meta, {
        title: "Built Document",
        filename: "built",
    });

    assert.deepEqual(document.root, [
        {
            type: "h1",
            contents: [{ type: "text", value: "Introduction" }],
            config: { enum: true },
        },
        {
            type: "p",
            contents: [
                { type: "text", value: "Hello " },
                { type: "text", value: "world", marks: [{ type: "italic" }] },
                { type: "text", value: "." },
            ],
        },
        {
            type: "list",
            listType: "ol",
            contents: [
                { type: "item", contents: [{ type: "text", value: "First" }] },
                { type: "item", contents: [{ type: "text", value: "Second" }] },
            ],
        },
        {
            type: "img",
            src: "./image.png",
            alt: "Image",
            config: { width: 0.5 },
        },
        { type: "br" },
        { type: "br" },
    ]);
});

test("builder sections group content", () => {
    const builder = new HTDC({ title: "Sections" });

    builder
        .p("Intro")
        .section("one")
        .h1("One")
        .section("two")
        .h1("Two")
        .endSection()
        .p("After");

    const document = builder.toDocument();

    assert.deepEqual(document.root, [
        {
            type: "p",
            contents: [{ type: "text", value: "Intro" }],
        },
        {
            type: "section",
            id: "one",
            contents: [
                {
                    type: "h1",
                    contents: [{ type: "text", value: "One" }],
                    config: { enum: true },
                },
            ],
        },
        {
            type: "section",
            id: "two",
            contents: [
                {
                    type: "h1",
                    contents: [{ type: "text", value: "Two" }],
                    config: { enum: true },
                },
            ],
        },
        {
            type: "p",
            contents: [{ type: "text", value: "After" }],
        },
    ]);
});

test("builder validates list usage and required metadata", () => {
    const builder = new HTDC();

    assert.throws(() => builder.item("orphan"), /no list is open/);
    assert.throws(() => builder.endList("ul"), /no list is open/);
    assert.throws(() => builder.toDocument(), /must have a title/);
    assert.throws(() => builder.br(-1), /non-negative integer/);

    builder.beginList("ul");
    assert.throws(() => builder.endList("ol"), /the open list is ul/);
    builder.endList("ul");
});

test("builder exposes metadata helpers", () => {
    const document = new HTDC()
        .title("Metadata")
        .subtitle("All fields")
        .author("Ada")
        .author("Grace")
        .date("2026-12-01")
        .lang("en")
        .keywords("document", "htdc")
        .toDocument();

    assert.deepEqual(document.meta, {
        title: "Metadata",
        subtitle: "All fields",
        authors: ["Ada", "Grace"],
        date: "2026-12-01",
        lang: "en",
        keywords: ["document", "htdc"],
    });
});

test("exposes the low-level AST parser", () => {
    const ast = parse("/h1 Hi\nA paragraph.");

    assert.equal(ast.length, 2);
    assert.equal(ast[0].type, "h1");
    assert.equal(ast[0].txt, "Hi");
    assert.equal(ast[1].type, "p");
    assert.equal(ast[1].txt, "A paragraph.");
});

test("tokenizes HTDC source", () => {
    const tokens = tokenize("/h1 Hi");

    assert.equal(tokens[0].type, "SYMBOL");
    assert.equal(tokens[0].value, "/");
    assert.equal(tokens[1].type, "IDENT");
    assert.equal(tokens[1].value, "h1");
    assert.equal(tokens[2].type, "SPACE");
    assert.equal(tokens[3].type, "IDENT");
    assert.equal(tokens[3].value, "Hi");
});
