# Architecture and invariants

Read-only is enforced in three layers: SQL guard + read-only transaction + revalidation in the db wrapper. Keep all three when changing any query path.

## Layout

| Path               | Responsibility                                                     |
| ------------------ | ------------------------------------------------------------------ |
| `src/index.ts`     | Creates the `McpServer` and registers every tool                   |
| `src/tools/*.ts`   | Thin MCP protocol handlers: Zod schemas, `server.registerTool`,    |
|                    | input → service → `ok()`/`err()` response mapping                  |
| `src/services/*.ts`| Pure business logic services: SQL construction, DB calls via       |
|                    | `query()`/`queryLimited()`, catalog queries, row mapping; zero     |
|                    | MCP/zod imports                                                    |
| `src/response.ts`  | Shared MCP response helpers (`ok`, `err`)                          |
| `src/db.ts`        | Pooled connections, `query()`, `queryLimited()`, timeouts          |
| `src/sql-guard.ts` | Validates SQL read-only-ness                                       |
| `src/catalog.ts`   | `pg_catalog` / `information_schema` queries and identifier folding |
| `src/constants.ts` | Limits and defaults                                                |

## Invariants (do not break)

- Every SQL statement goes through `query()` / `queryLimited()` in `src/db.ts`. The wrapper re-runs `checkReadOnlySql`, verifies the connected role is not privileged (superuser, a sensitive built-in role itself, or a member of one; denied unless `DB_ALLOW_PRIVILEGED_ROLE=true`, rechecked at most every 60 seconds per pool via `ROLE_CHECK_TTL_MS`, and failed checks are not cached), opens `BEGIN TRANSACTION READ ONLY`, and applies the statement timeout. Calling `pg`/`Pool` directly from a tool bypasses validation.
- Every tool declares an `outputSchema` that matches its `structuredContent`. `content` text is a one-line summary only; full data lives in `structuredContent`.
- `postgres_query_data` reads at most `limit + 1` rows through a server-side cursor (`pg-cursor`) to detect truncation without rewriting SQL, stopping early at the `STRUCTURED_CHARACTER_LIMIT` budget so wide rows do not accumulate unboundedly; the first row is always retained for downstream cell-capping. Payloads are then trimmed to `CHARACTER_LIMIT` (25K, `src/constants.ts`).
- Identifier handling follows PostgreSQL parsing: unquoted names fold to lowercase, `"MixedCase"` keeps case (`foldUnquotedIdentifier` in `src/catalog.ts`). Reuse it instead of re-implementing folding.
- Pools are cached per database name (`src/db.ts`), capped at `MAX_POOLS` distinct databases; the optional `database` tool arg selects a different pool, and exceeding the cap is an error rather than an eviction.
