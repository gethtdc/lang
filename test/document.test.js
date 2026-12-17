import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { validateDocument } from "@htdc/schema/validate";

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
    assert.equal(HTDC_SCHEMA_VERSION, "1.0");
    assert.deepEqual(validateDocument(document), { valid: true, issues: [] });
    assert.deepEqual(document.meta, {
        filename: "sample",
        title: "Sample Document",
        subtitle: "A subtitle",
    });

    assert.deepEqual(document.root, [
        {
            type: "heading1",
            contents: [{ type: "text", value: "Introduction" }],
            config: { numbered: true },
        },
        {
            type: "paragraph",
            contents: [
                { type: "text", value: "First paragraph with " },
                { type: "text", value: "italic", marks: [{ type: "italic" }] },
                { type: "text", value: " text." },
            ],
        },
        {
            type: "heading2",
            contents: [{ type: "text", value: "Details" }],
            config: { numbered: true },
        },
        {
            type: "list",
            listType: "unordered",
            contents: [
                {
                    type: "listItem",
                    contents: [{ type: "text", value: "One" }],
                },
                {
                    type: "listItem",
                    contents: [
                        { type: "text", value: "Two with " },
                        { type: "text", value: "emphasis", marks: [{ type: "italic" }] },
                    ],
                },
            ],
        },
        {
            type: "image",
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

test("headings use config.numbered and lift ids out of config", () => {
    const document = parseDocument(`
/title Headings
/h1 Intro { id: intro; class: opening }
/h2 Child
/h3 Deep
/h4 Note
`);

    assert.deepEqual(document.root, [
        {
            type: "heading1",
            id: "intro",
            contents: [{ type: "text", value: "Intro" }],
            config: { class: "opening", numbered: true },
        },
        {
            type: "heading2",
            contents: [{ type: "text", value: "Child" }],
            config: { numbered: true },
        },
        {
            type: "heading3",
            contents: [{ type: "text", value: "Deep" }],
            config: { numbered: true },
        },
        {
            type: "heading4",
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
        type: "image",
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
        type: "image",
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
        .beginList("ordered")
        .item("First")
        .item("Second")
        .endList("ordered")
        .img("./image.png", { width: 0.5, title: "Image" })
        .br(2);

    const document = builder.toDocument();

    assert.equal(document.schemaVersion, "1.0");
    assert.deepEqual(document.meta, {
        title: "Built Document",
        filename: "built",
    });

    assert.deepEqual(document.root, [
        {
            type: "heading1",
            contents: [{ type: "text", value: "Introduction" }],
            config: { numbered: true },
        },
        {
            type: "paragraph",
            contents: [
                { type: "text", value: "Hello " },
                { type: "text", value: "world", marks: [{ type: "italic" }] },
                { type: "text", value: "." },
            ],
        },
        {
            type: "list",
            listType: "ordered",
            contents: [
                { type: "listItem", contents: [{ type: "text", value: "First" }] },
                { type: "listItem", contents: [{ type: "text", value: "Second" }] },
            ],
        },
        {
            type: "image",
            src: "./image.png",
            alt: "Image",
            config: { width: 0.5 },
        },
        { type: "lineBreak", config: { count: 2 } },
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
            type: "paragraph",
            contents: [{ type: "text", value: "Intro" }],
        },
        {
            type: "section",
            id: "one",
            contents: [
                {
                    type: "heading1",
                    contents: [{ type: "text", value: "One" }],
                    config: { numbered: true },
                },
            ],
        },
        {
            type: "section",
            id: "two",
            contents: [
                {
                    type: "heading1",
                    contents: [{ type: "text", value: "Two" }],
                    config: { numbered: true },
                },
            ],
        },
        {
            type: "paragraph",
            contents: [{ type: "text", value: "After" }],
        },
    ]);
});

test("builder validates list usage and required metadata", () => {
    const builder = new HTDC();

    assert.throws(() => builder.item("orphan"), /no list is open/);
    assert.throws(() => builder.endList("unordered"), /no list is open/);
    assert.throws(() => builder.toDocument(), /must have a title/);
    assert.throws(() => builder.br(-1), /non-negative integer/);

    builder.beginList("unordered");
    assert.throws(() => builder.endList("ordered"), /the open list is unordered/);
    assert.throws(() => builder.endList("unordered"), /at least one list item/);
    builder.item("Now the list has content");
    builder.endList("unordered");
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


test("definition lists split terms from descriptions", () => {
    const document = parseDocument(`
/title Definitions
/list.dl
- Schema: The document model.
- *Mark*: A non-structural annotation.
`);

    assert.deepEqual(document.root, [
        {
            type: "list",
            listType: "definition",
            contents: [
                {
                    type: "listItem",
                    contents: [
                        { type: "text", value: "Schema" },
                        {
                            type: "paragraph",
                            contents: [{ type: "text", value: "The document model." }],
                        },
                    ],
                },
                {
                    type: "listItem",
                    contents: [
                        { type: "text", value: "Mark", marks: [{ type: "italic" }] },
                        {
                            type: "paragraph",
                            contents: [
                                { type: "text", value: "A non-structural annotation." },
                            ],
                        },
                    ],
                },
            ],
        },
    ]);
    assert.deepEqual(validateDocument(document), { valid: true, issues: [] });

    assert.throws(
        () => parseDocument("/title Definitions\n/list.dl\n- Schema without a description"),
        /Term: description/,
    );

    const builder = new HTDC({ title: "Builder definitions" })
        .beginList("definition")
        .item("Node: One object in the document tree.")
        .endList("definition");

    assert.deepEqual(validateDocument(builder.toDocument()), {
        valid: true,
        issues: [],
    });
});

test("heading numbering accepts numbered and legacy enum options", () => {
    const document = parseDocument(`
/title Numbering
/h1 Explicitly unnumbered { numbered: false }
/h2 Legacy unnumbered { enum: false }
/h4 Explicitly numbered { numbered: true }
`);

    assert.deepEqual(
        document.root.map((node) => node.config),
        [{ numbered: false }, { numbered: false }, { numbered: true }],
    );
    assert.deepEqual(validateDocument(document), { valid: true, issues: [] });
});

test("known config fields are normalized to Schema 1.0 values", () => {
    const document = parseDocument(`
/title Config normalization
/list.ol { marker: lower-alpha; start: 3; screenOnly: true }
- Third
/list.ul { marker: decimal; start: 2; screenOnly: "yes" }
- Bullet
`);

    assert.deepEqual(document.root[0].config, {
        marker: "lower-alpha",
        start: 3,
        screenOnly: true,
    });
    assert.equal(document.root[1].config, undefined);
    assert.deepEqual(validateDocument(document), { valid: true, issues: [] });
});

test("empty schema containers are not emitted or built", () => {
    const document = parseDocument("/title Empty list\n/list.ul\n\nText");

    assert.deepEqual(document.root, [
        {
            type: "paragraph",
            contents: [{ type: "text", value: "Text" }],
        },
    ]);
    assert.deepEqual(validateDocument(document), { valid: true, issues: [] });

    const builder = new HTDC({ title: "Empty section" }).section("empty");
    assert.throws(() => builder.endSection(), /at least one block/);
    builder.p("Content").endSection();
    assert.deepEqual(validateDocument(builder.toDocument()), {
        valid: true,
        issues: [],
    });
});

test("image widths must fit the Schema 1.0 range", () => {
    assert.throws(
        () => parseDocument("/title Image\n/img ./x.png { width: 150% }"),
        /greater than 0 and at most 1/,
    );
    assert.throws(
        () => new HTDC().img("./x.png", { width: 0 }),
        /greater than 0 and at most 1/,
    );
});

test("repository examples emit valid Schema 1.0 documents", () => {
    for (const example of ["examples/parse.js", "examples/builder.js"]) {
        const output = execFileSync(process.execPath, [example], {
            encoding: "utf8",
        });
        const document = JSON.parse(output);

        assert.equal(document.schemaVersion, "1.0", example);
        assert.deepEqual(
            validateDocument(document),
            { valid: true, issues: [] },
            example,
        );
    }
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
