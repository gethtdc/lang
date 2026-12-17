// Parse a `.htdc` file into an HTDC Document and print the JSON.
//
//   node examples/parse.js                 # parse examples/sample.htdc
//   node examples/parse.js path/to/doc.htdc
//
// Imports use the package name to exercise the published exports map.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { htdc2doc } from "@htdc/lang";

const defaultPath = fileURLToPath(new URL("./sample.htdc", import.meta.url));
const sourcePath = process.argv[2] ? resolve(process.argv[2]) : defaultPath;

let source;
try {
    source = readFileSync(sourcePath, "utf8");
} catch (error) {
    console.error(`Could not read ${sourcePath}: ${error.message}`);
    process.exitCode = 1;
    throw error;
}

const document = htdc2doc(source);

console.log(JSON.stringify(document, null, 2));
