# Architecture and invariants

Read-only is enforced in three layers: SQL guard + read-only transaction + revalidation in the db wrapper. Keep all three when changing any query path.

## Layout

| Path               | Responsibility                                                     |
| ------------------ | ------------------------------------------------------------------ |
| `src/index.ts`     | Creates the `McpServer` and registers every tool                   |
| `src/tools/*.ts`   | One MCP tool per file: Zod input/output schemas plus annotations   |
| `src/db.ts`        | Pooled connections, `query()`, `queryLimited()`, timeouts          |
| `src/sql-guard.ts` | Validates SQL read-only-ness                                       |
| `src/catalog.ts`   | `pg_catalog` / `information_schema` queries and identifier folding |
| `src/constants.ts` | Limits and defaults                                                |

## Invariants (do not break)

- Every SQL statement goes through `query()` / `queryLimited()` in `src/db.ts`. The wrapper re-runs `checkReadOnlySql`, opens `BEGIN TRANSACTION READ ONLY`, and applies the statement timeout. Calling `pg`/`Pool` directly from a tool bypasses validation.
- Every tool declares an `outputSchema` that matches its `structuredContent`. `content` text is a one-line summary only; full data lives in `structuredContent`.
- `postgres_query_data` reads `limit + 1` rows through a server-side cursor (`pg-cursor`) to detect truncation without rewriting SQL, then trims payloads to `CHARACTER_LIMIT` (25K, `src/constants.ts`).
- Identifier handling follows PostgreSQL parsing: unquoted names fold to lowercase, `"MixedCase"` keeps case (`foldUnquotedIdentifier` in `src/catalog.ts`). Reuse it instead of re-implementing folding.
- Pools are cached per database name (`src/db.ts`); the optional `database` tool arg selects a different pool.
