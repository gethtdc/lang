# HTDC Lang

The language processor for [HTDC](https://htdc.sadgabi20.dev/) (**HyperText Document Composition**). It parses `.htdc` markup into an HTDC Schema 1.0 document, covering the full Schema 1.0 node, inline, and mark inventory from both source markup and the chainable builder API.

This repository is a pnpm workspace. The publishable package lives in [`packages/lang`](packages/lang) and is published to npm as [`@htdc/lang`](https://www.npmjs.com/package/@htdc/lang); see its [README](packages/lang/README.md) for installation, the document model, the API, and the `.htdc` syntax.

## Development

This repository uses [pnpm](https://pnpm.io/) (see `packageManager` in the root `package.json`).

```sh
pnpm install
pnpm build
pnpm test
pnpm examples
pnpm pack:dry-run
```

The publishable package contains only its source and metadata; tests and examples live at the repository root (`test/`, `examples/`) because they are development material, not part of the published tarball. The root `test` and `examples` scripts build the package first, then run against it by package name (`@htdc/lang`) through the workspace.

## License

[MIT](LICENSE) © 2026 HTDC
