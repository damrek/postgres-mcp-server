# AGENTS.md

Read-only PostgreSQL MCP server over stdio (no HTTP port). ESM TypeScript on Node 20.19+/22.13+/24+ (`engines`; `.nvmrc` is 22). Tools live in `src/tools/` and are registered in `src/index.ts`.

## Commands

```bash
npm ci
npm run dev        # tsx watch src/index.ts
npm run build      # tsc -> dist/
npm run clean
npm run lint
npm run fmt        # oxfmt, writes in place
npm run fmt:check  # oxfmt --check
npm run typecheck  # tsc -p tsconfig.test.json (includes tests)
npm test           # tsx --test over a fixed list in package.json
```

Verify with `npm run lint && npm run typecheck && npm test`. No CI workflow is checked in.

## Non-negotiables

- MCP SDK v2: import server APIs from `@modelcontextprotocol/server` (and `serveStdio` from `@modelcontextprotocol/server/stdio`), and serve stdio through `serveStdio(() => buildServer())` so both 2025-era and 2026-07-28 clients work. `@modelcontextprotocol/client` is test-only.
- All SQL goes through `query()` / `queryLimited()` in `src/db.ts`; the wrapper re-validates read-only SQL, opens a read-only transaction, and applies the statement timeout. Never call `pg`/`Pool` directly from a tool.
- Relative imports in `.ts` source end in `.js` (ESM, `module: Node16`).
- Every tool declares an `outputSchema` matching its `structuredContent`; `content` text is a one-line summary.

## Go deeper

- [Architecture and invariants](docs/agents/architecture.md) — layout, read-only layers, cursors, identifier folding
- [Testing](docs/agents/testing.md) — unit vs integration, `TEST_DB_*`, registering a new test file
- [TypeScript and ESM](docs/agents/typescript-esm.md) — Node16 imports, strict mode, oxlint `_` convention
- [Configuration](docs/agents/configuration.md) — `DB_*` env vars, timeouts, no `.env` loader
