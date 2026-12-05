# Examples

Runnable examples for the `@htdc/lang` package. All commands are run from the
repository root.

## Parse a `.htdc` file

```sh
npm run example
```

This builds the package, parses `examples/sample.htdc`, and prints the resulting
HTDC Document as JSON.

To parse a different file:

```sh
node examples/parse.js path/to/document.htdc
```

## Build a document in code

```sh
npm run example:builder
```

This uses the chainable `HTDC` builder and prints the resulting document.

## Run both

```sh
npm run examples
```

The scripts import `@htdc/lang` by package name, which exercises the package's
`exports` map. The package must be built first; the npm scripts do that for you.
