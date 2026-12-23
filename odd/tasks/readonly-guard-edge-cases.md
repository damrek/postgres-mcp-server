# Read-only guard edge cases

Objective: fix four edge-case defects in the read-only SQL guard, role-policy cache, and `postgres_count_rows` validation using test-first RED -> GREEN, asserting external contracts rather than current implementation behavior.
Branch: `fix/readonly-guard-edge-cases` · Delivery: work-unit commits · Runner: `npm run lint && npm run typecheck && npm test` (plus live `TEST_DB_*` container suite)

## Specs

S1. `src/sql-guard.ts` must treat `\r` as a line terminator for `--` comments, matching PostgreSQL's lexer (`newline [\n\r]`), so `SELECT 1 -- c\r; DELETE FROM users` and `where_clause: '1=1 -- c\r; DELETE FROM users'` are rejected; trailing `\r` comments on valid read-only SQL remain accepted.

S2. `src/sql-guard.ts` must accept read-only queries with quoted CTE names and write-keyword column identifiers, e.g. `WITH "recent" AS (SELECT delete FROM flags) SELECT * FROM "recent"`, while still rejecting `WITH "recent" AS (DELETE FROM flags RETURNING *) SELECT * FROM "recent"` and nested data-modifying CTEs.

S3. `src/db.ts` `ensureRoleAllowed` must re-run the role privilege check when `DB_ALLOW_PRIVILEGED_ROLE` changes, even within `ROLE_CHECK_TTL_MS`; a privileged role allowed under `DB_ALLOW_PRIVILEGED_ROLE=true` must be refused immediately after the env var is unset.

S4. `src/tools/count_rows.ts` must reject `where_clause: ''` with `"Error: WHERE clause is empty."` on the `exact: true` path, consistent with `exact: false` and `checkWhereClause`.

## Tasks

T1 (S1-S2, inline, `327921b`): RED in `test/sql-guard.test.ts` → GREEN with `findLineEnd` (`\n`/`\r`) and structural WITH parsing supporting blanked quoted CTE names + statement-position fallback in `src/sql-guard.ts`.
T2 (S3, inline, `c3bbaa7`): RED in `test/db-config.test.ts` → GREEN with policy-scoped `roleCheckCacheKey` in `src/db.ts`.
T3 (S4, inline, `2f1fc37`): RED in `test/count-rows.integration.test.ts` → GREEN with `where_clause !== undefined` validation in `src/tools/count_rows.ts`.
T4 (all, inline): full verification including live PostgreSQL 17 integration suite; closed.

## Log

L1: "Draft a curated plan to address a codebase improvement. Add tests to catch edge-cases to fix potential errors but avoid to adapt the codebase to pass the tests. Before any modification show me the plan."
L2 (2026-12-23): Plan presented with four phases; user approved "phases 1 and 2" (S1-S4 above). No test assertions are relaxed and no production code special-cases test inputs; fixes target root causes.
L3 (2026-12-23): RDD is off globally (`gentle-ai review mode status`); ordinary verification applies. Local Docker daemon and `postgres:17` image are available for the integration suite.
L4 (2026-12-23): Verified live PostgreSQL 17 splits `SELECT 1 -- c\r; DELETE FROM cr_probe` into two commands, confirming `\r` comment termination. RED run with `TEST_DB_*` → 5 failing tests covering S1-S4; GREEN → 47 pass, 0 fail, 0 skipped. `npm run lint && npm run typecheck && npm run fmt:check && npm run build` all pass. Three work-unit commits on `fix/readonly-guard-edge-cases`; no push/PR (user-owned).
