# Architecture and invariants

Read-only is enforced in three layers: SQL guard + read-only transaction + revalidation in the db wrapper. Keep all three when changing any query path.

## Layout

| Path                | Responsibility                                                             |
| ------------------- | -------------------------------------------------------------------------- |
| `src/index.ts`      | `serveStdio` factory: builds the `McpServer`, registers every tool, and    |
|                     | handles signal/EOF shutdown                                                |
| `src/tools/*.ts`    | Thin MCP protocol handlers: Zod schemas, `server.registerTool`,            |
|                     | input → service → `ok()`/`err()` response mapping                          |
| `src/services/*.ts` | Pure business logic services: SQL construction, DB calls via               |
|                     | `query()`/`queryLimited()`, catalog queries, row mapping; zero             |
|                     | MCP/zod imports                                                            |
| `src/errors.ts`     | Standardized error model: `McpError` with `code`, `category`, `retryable`; |
|                     | `classifyError()` maps pg errors, timeouts, and guard rejections           |
| `src/response.ts`   | Shared MCP response helpers (`ok`, `err`); `err()` emits structured        |
|                     | `{ error: { code, message, category, retryable } }` content                |
| `src/db.ts`         | Pooled connections, `query()`, `queryLimited()`, timeouts, retry wrapper   |
| `src/sql-guard.ts`  | Validates SQL read-only-ness                                               |
| `src/catalog.ts`    | `pg_catalog` / `information_schema` queries and identifier folding         |
| `src/constants.ts`  | Limits and defaults                                                        |

## Invariants (do not break)

- Every SQL statement goes through `query()` / `queryLimited()` in `src/db.ts`. The wrapper re-runs `checkReadOnlySql`, verifies the connected role is not privileged (superuser, a sensitive built-in role itself, or a member of one; denied unless `DB_ALLOW_PRIVILEGED_ROLE=true`, rechecked at most every 60 seconds per pool via `ROLE_CHECK_TTL_MS`, and failed checks are not cached), opens `BEGIN TRANSACTION READ ONLY`, and applies the statement timeout. `query()` / `queryLimited()` retry transient failures (connection failures, statement timeouts) with exponential backoff; retries are off by default via `DB_MAX_RETRIES`. Calling `pg`/`Pool` directly from a tool bypasses validation.
- All tool errors are normalized through `src/errors.ts` (`McpError`) and `src/response.ts` `err()`, producing structured error content `{ error: { code, message, category, retryable } }` plus a one-line text summary. Error codes and categories are stable; do not build tool behavior around message text.
- Every tool declares an `outputSchema` (Standard Schema via `z.object()`) that matches its `structuredContent`. `content` text is a one-line summary only; full data lives in `structuredContent`.
- `@modelcontextprotocol/server` v2 provides `McpServer` and `serveStdio`; keep stdio serving on `serveStdio(buildServer)` so both 2025-era clients and the 2026-07-28 revision are served. `@modelcontextprotocol/client` is a dev dependency used only by tests.
- `postgres_query_data` reads at most `limit + 1` rows through a server-side cursor (`pg-cursor`) to detect truncation without rewriting SQL, stopping early at the `STRUCTURED_CHARACTER_LIMIT` budget so wide rows do not accumulate unboundedly; the first row is always retained for downstream cell-capping. Payloads are then trimmed to `CHARACTER_LIMIT` (25K, `src/constants.ts`).
- Identifier handling follows PostgreSQL parsing: unquoted names fold to lowercase, `"MixedCase"` keeps case (`foldUnquotedIdentifier` in `src/catalog.ts`). Reuse it instead of re-implementing folding.
- Pools are cached per database name (`src/db.ts`), capped at `MAX_POOLS` distinct databases; the optional `database` tool arg selects a different pool, and exceeding the cap is an error rather than an eviction.
