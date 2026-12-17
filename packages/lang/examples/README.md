# Examples

Runnable examples for the `@htdc/lang` package. All commands are run from the
repository root.

## Parse a `.htdc` file

```sh
pnpm example
```

This builds the package, parses `packages/lang/examples/sample.htdc`, and prints the resulting
HTDC Schema 1.0 Document as JSON.

To parse a different file:

```sh
node packages/lang/examples/parse.js path/to/document.htdc
```

## Build a document in code

```sh
pnpm example:builder
```

This uses the chainable `HTDC` builder and prints the resulting document.

## Run both

```sh
pnpm examples
```

The scripts import `@htdc/lang` by package name, which exercises the package's
`exports` map. The package must be built first; the pnpm scripts do that for you.
The test suite runs both examples and validates their output with
`validateDocument` from `@htdc/schema/validate`.
