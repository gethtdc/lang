# HTDC Lang

The language processor for [HTDC](https://htdc.sadgabi20.dev/) (**HyperText Document Composition**). It parses `.htdc` markup into an HTDC Schema 1.0 document.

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

The root scripts delegate to the `@htdc/lang` package in `packages/lang`.

## License

[MIT](LICENSE) © 2026 HTDC
