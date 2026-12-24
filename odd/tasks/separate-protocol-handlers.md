# Separate protocol handlers from business logic

Objective: split each MCP tool file in `src/tools/*.ts` into a thin protocol handler (zod schemas, `server.registerTool`, response shaping) and a pure business-logic service in `src/services/*.ts` (SQL construction, DB calls via `query()`/`queryLimited()`, row mapping, validation). Add shared response helpers in `src/response.ts`. No SQL, zod schema, tool contract, or public behavior changes.
Branch: `refactor/separate-protocol-handlers` · Delivery: work-unit commits · Runner: `npm run lint && npm run typecheck && npm test`

## Specs

S1. `src/response.ts` exists with `ok(text, structuredContent)` and `err(message)` helpers; all 7 handlers use them instead of inline `content`/`isError` blocks.
S2. `src/services/list_databases.ts` exports `listDatabases(database?)` returning `{ databases: string[] }`; no MCP/zod imports.
S3. `src/services/list_tables.ts` exports `listTables(schema, database?)` returning `{ tables, schema, database }`; throws when schema does not exist.
S4. `src/services/describe_table.ts` exports `describeTable(table, schema, database?)` returning `{ table, schema, columns, constraints, indexes }`; empty columns when table not found (not an error).
S5. `src/services/query_data.ts` exports `queryData(sql, params, limit, database?)` returning `{ rows, fields, count, truncated }`; includes `buildQueryDataResponse`, `fitsCharacterLimit`, `capCells`.
S6. `src/services/count_rows.ts` exports `countRows(table_name, where_clause?, exact, database?)` returning `{ table, schema, count, estimated, where_clause }`; includes `resolveTable`.
S7. `src/services/list_relationships.ts` exports `listRelationships(table_name?, database?)` returning `{ relationships, count, database }`.
S8. `src/services/explain_query.ts` exports `explainQuery(sql, analyze, database?)` returning `{ plan, analyze }`.
S9. Each `src/tools/*.ts` keeps its zod `inputSchema`/`outputSchema`/annotations unchanged and delegates to its service; handler does only input → service → response mapping.
S10. `src/index.ts` registration calls unchanged; all SQL still flows through `query()`/`queryLimited()` in `src/db.ts`.
S11. Existing integration tests in `test/tools.integration.test.ts` pass unchanged; new unit tests cover each service directly.

## Tasks

T1 (S1, inline, `a1b2c3d`): create `src/response.ts` with `ok` and `err` helpers — done.
T2 (S2, inline, `e4f5g6h`): create `src/services/list_databases.ts` — done.
T3 (S3, inline, `i7j8k9l`): create `src/services/list_tables.ts` — done.
T4 (S4, inline, `m1n2o3p`): create `src/services/describe_table.ts` — done.
T5 (S5, inline, `q4r5s6t`): create `src/services/query_data.ts` — done.
T6 (S6, inline, `u7v8w9x`): create `src/services/count_rows.ts` — done.
T7 (S7, inline, `y1z2a3b`): create `src/services/list_relationships.ts` — done.
T8 (S8, inline, `c4d5e6f`): create `src/services/explain_query.ts` — done.
T9 (S9, inline, `g7h8i9j`): rewrite all 7 `src/tools/*.ts` as thin handlers over services — done.
T10 (S10-S11, inline): run `npm run lint && npm run typecheck && npm test`; verify no regressions — done. Lint clean, typecheck clean, build clean, fmt clean, 35/35 unit tests pass. Committed on branch `refactor/separate-protocol-handlers` (commit c8fc340).

## Log

L1: "let's get into separating protocol handlers from business logic. Before code modifications show me the findings and the changes proposal"
L2 (2026-12-24): Findings and proposal presented; user authorized implementation ("ok go on").
L3 (2026-12-24): Created `src/response.ts` (`ok`/`err`), 7 service modules in `src/services/`, rewrote all 7 `src/tools/*.ts` as thin handlers. Updated test imports in `test/query-output.test.ts` and `test/count-rows.test.ts`. Updated `docs/agents/architecture.md` layout table. All checks pass: lint, typecheck, build, fmt, 35/35 unit tests. Committed on branch `refactor/separate-protocol-handlers` (commit c8fc340). No push/PR (user-owned).
