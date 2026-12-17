import test from "node:test";
import assert from "node:assert/strict";

import { validateDocument } from "@htdc/schema/validate";

import { HTDC, parseDocument, parseInline } from "@htdc/lang";

function assertValid(document) {
    assert.deepEqual(validateDocument(document), { valid: true, issues: [] });
}

function findAll(node, type, found = []) {
    if (Array.isArray(node)) {
        for (const child of node) findAll(child, type, found);
    } else if (node && typeof node === "object") {
        if (node.type === type) found.push(node);
        for (const value of Object.values(node)) findAll(value, type, found);
    }
    return found;
}

test("parses metadata directives for authors, date, lang, and keywords", () => {
    const document = parseDocument(`
/title Metadata
/author Ada Lovelace
/author Alan Turing
/date 2026-12-17
/lang es-MX
/keywords htdc, schema
Text.
`);

    assert.deepEqual(document.meta, {
        title: "Metadata",
        authors: ["Ada Lovelace", "Alan Turing"],
        date: "2026-12-17",
        lang: "es-MX",
        keywords: ["htdc", "schema"],
    });
    assertValid(document);
});

test("parses sections with nested pagination config", () => {
    const document = parseDocument(`
/title Pagination
/section front { pagination: { numbering: { format: lower-roman; start: 1 } } }
/h1 Preface
Front matter.
/endsection
/section body {
  pagination: {
    break: newPage
    numbering: { format: decimal; start: 1; include: true }
  }
}
/h1 Body
Body text.
/endsection
`);

    assert.equal(document.root[0].type, "section");
    assert.equal(document.root[0].id, "front");
    assert.deepEqual(document.root[0].config, {
        pagination: { numbering: { format: "lower-roman", start: 1 } },
    });
    assert.deepEqual(document.root[1].config, {
        pagination: {
            break: "newPage",
            numbering: { format: "decimal", start: 1, include: true },
        },
    });
    assertValid(document);
});

test("drops invalid pagination values instead of emitting them", () => {
    const document = parseDocument(`
/title Pagination
/section body { pagination: { break: sideways; numbering: { format: hex; start: 0 } } }
Text.
/endsection
`);

    assert.equal(document.root[0].config, undefined);
    assertValid(document);
});

test("parses abstract, blockquote, figure, toc, breaks, and extension", () => {
    const document = parseDocument(`
/title Containers
/toc Contents { depth: 4 }
/abstract
A short abstract.
/endabstract
/section main
/h1 Main { id: main-heading }
Text.
/blockquote { attribution: "The HTDC specification" }
The schema is the product.
/endblockquote
/figure The pipeline { id: fig-pipeline; label: Figure; numbered: true }
/img ./pipeline.png { width: 80%; title: "Pipeline" }
/endfigure
/hr
/br 2
/extension.example.chart { id: chart-1; data: { series: [1, 2, 3] } }
/endsection
`);

    const types = document.root.map((node) => node.type);
    assert.deepEqual(types, ["tableOfContents", "abstract", "section"]);
    assert.deepEqual(document.root[0], {
        type: "tableOfContents",
        title: [{ type: "text", value: "Contents" }],
        config: { depth: 4 },
    });

    const section = document.root[2];
    assert.deepEqual(
        section.contents.map((node) => node.type),
        ["heading1", "paragraph", "blockquote", "figure", "thematicBreak", "lineBreak", "extension"],
    );
    assert.deepEqual(section.contents[2].config, { attribution: "The HTDC specification" });
    assert.deepEqual(section.contents[3].caption, [{ type: "text", value: "The pipeline" }]);
    assert.deepEqual(section.contents[3].config, { label: "Figure", numbered: true });
    assert.deepEqual(section.contents[5], { type: "lineBreak", config: { count: 2 } });
    assert.deepEqual(section.contents[6], {
        type: "extension",
        namespace: "example",
        name: "chart",
        data: { series: [1, 2, 3] },
        id: "chart-1",
    });
    assertValid(document);
});

test("parses code blocks verbatim by directive and by fence", () => {
    const document = parseDocument([
        "/title Code",
        "/code.javascript",
        "function greet(name) {",
        "    return `Hello, ${name}`;",
        "}",
        "/endcode",
        "",
        "```python",
        "print('hi')",
        "```",
    ].join("\n"));

    assert.deepEqual(document.root, [
        {
            type: "codeBlock",
            value: "function greet(name) {\n    return `Hello, ${name}`;\n}\n",
            config: { language: "javascript" },
        },
        {
            type: "codeBlock",
            value: "print('hi')\n",
            config: { language: "python" },
        },
    ]);
    assertValid(document);
});

test("parses all inline marks and nesting", () => {
    assert.deepEqual(
        parseInline("a **bold** *italic* `code` [link](https://example.com) H~2~O x^2^"),
        [
            { type: "text", value: "a " },
            { type: "text", value: "bold", marks: [{ type: "bold" }] },
            { type: "text", value: " " },
            { type: "text", value: "italic", marks: [{ type: "italic" }] },
            { type: "text", value: " " },
            { type: "text", value: "code", marks: [{ type: "code" }] },
            { type: "text", value: " " },
            {
                type: "text",
                value: "link",
                marks: [{ type: "link", href: "https://example.com" }],
            },
            { type: "text", value: " H" },
            { type: "text", value: "2", marks: [{ type: "subscript" }] },
            { type: "text", value: "O x" },
            { type: "text", value: "2", marks: [{ type: "superscript" }] },
        ],
    );

    assert.deepEqual(parseInline("***both*** and *[link](https://example.com)*"), [
        {
            type: "text",
            value: "both",
            marks: [{ type: "bold" }, { type: "italic" }],
        },
        { type: "text", value: " and " },
        {
            type: "text",
            value: "link",
            marks: [{ type: "italic" }, { type: "link", href: "https://example.com" }],
        },
    ]);

    assert.deepEqual(parseInline("escaped \\*star\\* and break\\nnext"), [
        { type: "text", value: "escaped *star* and break" },
        { type: "lineBreak" },
        { type: "text", value: "next" },
    ]);
});

test("parses refs, citations, and footnote references inline", () => {
    const document = parseDocument(`
/title References
/h1 Intro { id: intro }
See @ref[intro], @ref[intro|title], *@ref[intro|number]*,
cited @cite[knuth1984, lamport1994] and @cite[knuth1984|author-year].@fn[fn-1]
/footnote fn-1
The note.
/endfootnote
/bibliography
/entry.book knuth1984 { author: "Donald E. Knuth"; title: "The TeXbook"; year: 1984 }
/entry.book lamport1994 { author: "Leslie Lamport"; title: "LaTeX"; year: 1994 }
/endbibliography
`);

    const paragraph = document.root[1];
    assert.deepEqual(
        paragraph.contents.filter((node) => node.type !== "text"),
        [
            { type: "ref", target: "intro" },
            { type: "ref", target: "intro", format: "title" },
            { type: "ref", target: "intro", format: "number", marks: [{ type: "italic" }] },
            { type: "citation", keys: ["knuth1984", "lamport1994"] },
            { type: "citation", keys: ["knuth1984"], format: "author-year" },
            { type: "footnoteRef", target: "fn-1" },
        ],
    );

    const footnote = findAll(document, "footnote")[0];
    assert.equal(footnote.id, "fn-1");
    assert.deepEqual(footnote.contents, [
        { type: "paragraph", contents: [{ type: "text", value: "The note." }] },
    ]);

    const entries = findAll(document, "bibliographyEntry");
    assert.equal(entries.length, 2);
    assert.deepEqual(entries[0], {
        type: "bibliographyEntry",
        key: "knuth1984",
        entryType: "book",
        fields: {
            author: "Donald E. Knuth",
            title: "The TeXbook",
            year: "1984",
        },
    });
    assertValid(document);
});

test("parses tables with head, body, foot, captions, and cell config", () => {
    const document = parseDocument(`
/title Tables
/table Results { id: tbl-results; label: Table; numbered: true }
/head
| = Name { scope: col } | = Value { scope: col } |
/body
| Alpha | 1 |
| Beta { scope: row; rowspan: 2 } | 2 |
| | 3 |
/foot
| Total { colspan: 2 } | 6 |
/endtable
`);

    const table = document.root[0];
    assert.equal(table.type, "table");
    assert.equal(table.id, "tbl-results");
    assert.deepEqual(table.caption, [{ type: "text", value: "Results" }]);
    assert.deepEqual(table.config, { label: "Table", numbered: true });
    assert.deepEqual(
        table.contents.map((group) => group.type),
        ["tableHead", "tableBody", "tableFoot"],
    );

    const headRow = table.contents[0].contents[0];
    assert.deepEqual(headRow.contents.map((cell) => cell.type), [
        "tableHeaderCell",
        "tableHeaderCell",
    ]);
    assert.deepEqual(headRow.contents[0].config, { scope: "col" });

    const bodyRows = table.contents[1].contents;
    assert.equal(bodyRows[1].contents[0].type, "tableHeaderCell");
    assert.deepEqual(bodyRows[1].contents[0].config, { scope: "row", rowspan: 2 });
    assert.deepEqual(bodyRows[2].contents[0], { type: "tableDataCell", contents: [] });

    const footRow = table.contents[2].contents[0];
    assert.deepEqual(footRow.contents[0].config, { colspan: 2 });
    assertValid(document);
});

test("parses markdown-style tables with a separator row", () => {
    const document = parseDocument(`
/title Tables
/table
| Name | Value |
| --- | --- |
| Alpha | 1 |
/endtable
`);

    const table = document.root[0];
    assert.deepEqual(
        table.contents.map((group) => group.type),
        ["tableHead", "tableBody"],
    );
    assert.equal(table.contents[0].contents[0].contents[0].type, "tableHeaderCell");
    assertValid(document);
});

test("rejects tables without a body and footnotes without an id", () => {
    assert.throws(
        () => parseDocument("/title T\n/table\n/head\n| A |\n/endtable"),
        /at least one body row/,
    );
    assert.throws(
        () => parseDocument("/title T\n/footnote\nNote.\n/endfootnote"),
        /footnote requires an id/,
    );
    assert.throws(
        () => parseDocument("/title T\n/section empty\n/endsection"),
        /at least one block/,
    );
});

test("parses nested lists and blocks inside list items", () => {
    const document = parseDocument(`
/title Lists
/list.ul
- Parent
  /list.ol { marker: lower-alpha }
  - Nested one
  - Nested two
  /endlist
- Second
  /code { language: text }
  verbatim
  /endcode
`);

    const list = document.root[0];
    assert.equal(list.contents.length, 2);

    const nested = list.contents[0].contents[1];
    assert.equal(nested.type, "list");
    assert.equal(nested.listType, "ordered");
    assert.deepEqual(nested.config, { marker: "lower-alpha" });
    assert.equal(nested.contents.length, 2);

    const code = list.contents[1].contents[1];
    assert.deepEqual(code, {
        type: "codeBlock",
        value: "  verbatim\n",
        config: { language: "text" },
    });
    assertValid(document);
});

test("generic /end closes the innermost container", () => {
    const document = parseDocument(`
/title End
/section main
/blockquote
Quoted.
/end
Text.
/end
`);

    assert.equal(document.root[0].type, "section");
    assert.deepEqual(
        document.root[0].contents.map((node) => node.type),
        ["blockquote", "paragraph"],
    );
    assertValid(document);
});

test("builder produces the full node inventory", () => {
    const document = new HTDC()
        .title("Built")
        .toc("Contents", { depth: 2 })
        .abstract("A built *abstract*.")
        .section("main", {
            pagination: { break: "newPage", numbering: { start: 1 } },
        })
        .h1("Main", { id: "main-heading" })
        .p("See @ref[fig-1|title] @cite[knuth1984].@fn[fn-1]")
        .blockquote("Quoted.", "Source")
        .figureImage("./fig.png", "A figure", { width: 0.8, id: "fig-1" })
        .code("const x = 1;\n", "javascript")
        .thematicBreak()
        .beginTable("Results", { id: "tbl-1" })
        .head()
        .row(["Name", "Value"])
        .body()
        .row([{ contents: "Alpha", header: true, config: { scope: "row" } }, "1"])
        .foot()
        .row([{ contents: "Total", config: { colspan: 2 } }])
        .endTable()
        .footnote("fn-1", "The note.")
        .extension("example", "chart", { series: [1, 2, 3] })
        .beginBibliography()
        .entry("knuth1984", "book", {
            author: "Donald E. Knuth",
            title: "The TeXbook",
            year: "1984",
        })
        .endBibliography()
        .endSection()
        .toDocument();

    const types = new Set();
    const walk = (node) => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (node && typeof node === "object") {
            if (node.type) types.add(node.type);
            Object.values(node).forEach(walk);
        }
    };
    walk(document);

    for (const type of [
        "tableOfContents", "abstract", "section", "heading1", "paragraph",
        "blockquote", "figure", "image", "codeBlock", "thematicBreak",
        "table", "tableHead", "tableBody", "tableFoot", "tableRow",
        "tableHeaderCell", "tableDataCell", "footnote", "extension",
        "bibliography", "bibliographyEntry", "ref", "citation", "footnoteRef",
    ]) {
        assert.ok(types.has(type), `missing ${type}`);
    }
    assertValid(document);
});

test("builder containers nest and validate", () => {
    const document = new HTDC({ title: "Nested" })
        .section("outer")
        .beginFigure("Caption")
        .img("./x.png")
        .endFigure()
        .beginList("unordered")
        .item("Parent")
        .beginList("ordered")
        .item("Child")
        .endList("ordered")
        .endList("unordered")
        .endSection()
        .toDocument();

    assertValid(document);
    assert.throws(() => new HTDC({ title: "X" }).endTable(), /no table is open/);
    assert.throws(
        () => new HTDC({ title: "X" }).beginTable().endTable(),
        /at least one body row/,
    );
    assert.throws(
        () => new HTDC({ title: "X" }).beginBibliography().endBibliography(),
        /at least one entry/,
    );
    assert.throws(
        () => new HTDC({ title: "X" }).footnote("bad id", "Note."),
        /Invalid footnote id/,
    );
});
