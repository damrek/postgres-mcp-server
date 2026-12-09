# TypeScript and ESM conventions

- The package is ESM with `module: Node16`. Relative imports in `.ts` source MUST end in `.js`, e.g. `import { query } from '../db.js'`.
- `tsconfig.json` enables `strict`. `tsconfig.test.json` extends it with `test/**/*` and `noEmit`; it is the target of `npm run typecheck`.
- Oxlint fails on unused vars/args unless prefixed with `_` (default behavior of its `no-unused-vars` rule).
