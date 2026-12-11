# Review hardening

Objective: address the five review findings (nested CTE guard bypass, privileged-role functions, unbounded cursor payload, raw identifier interpolation in count_rows, unbounded pool cache) with deny-by-default privileged-role policy.
Branch: fix/review-hardening · Delivery: work-unit commits on feature branch · Test runner: npm run lint && npm run typecheck && npm test (unit); integration tests self-skip without TEST_DB_HOST.
Route: inline for all tasks (no Writer trigger reason; single understood change set, sequential slices).

## Specs

- S1: checkReadOnlySql must reject data-modifying CTEs nested in subqueries, e.g. `SELECT * FROM (WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d) s`, `SELECT * FROM t WHERE EXISTS (WITH d AS (UPDATE t SET x=1 RETURNING *) SELECT 1 FROM d)`, and `EXPLAIN ANALYZE SELECT * FROM (WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d) s`. Legitimate uses (`updated_at` columns, write keywords inside string literals) must still pass.
- S2: Privileged PostgreSQL roles are denied by default. User decision verbatim: "deny at #2 seems ok for me". Deny covers superusers and members of sensitive built-in roles (pg_read_server_files, pg_write_server_files, pg_execute_server_program, pg_signal_backend, pg_read_all_data, pg_write_all_data, pg_read_all_settings, pg_read_all_stats). Explicit opt-in DB_ALLOW_PRIVILEGED_ROLE=true permits them with a one-time stderr warning per pool.
- S3: queryLimited must stop reading cursor rows once a character budget is exceeded (truncated=true), always retaining at least the first row for downstream cell capping. Existing row-limit semantics unchanged.
- S4: postgres_count_rows exact path must quote folded schema/table identifiers (table named "order" works); structuredContent.table reports the folded table name in both branches.
- S5: Pool cache is capped (MAX_POOLS) and rejects new databases beyond the cap with a clear error; the default-pool key cannot collide with an explicit database named "**default**".

## Tasks

- T1 (S1, inline, done): sql-guard nested WITH check + unit tests. Evidence: RED observed on nested DELETE case, then sql-guard tests 8/8 pass.
- T2 (S4, inline, done): count_rows quoted identifiers via catalog.quoteIdentifier + integration test updates (reserved-word "order" table; folded table reporting).
- T3 (S3, inline, done): byte-bounded cursor reads (readCursorLimited, chunked) + shared STRUCTURED_CHARACTER_LIMIT constant + unit/integration tests.
- T4 (S2+S5, inline, done): privileged-role deny-by-default gate (DB_ALLOW_PRIVILEGED_ROLE=true opt-in), MAX_POOLS cap + poolKeyFor fix, unit tests, README/configuration/architecture docs, test-db opt-in for disposable fixtures.

## Log

- L1 (2026-12-11): "whats the proposal to adress these issues?"
- L2 (2026-12-11): user correction/decision verbatim: "deny at #2 seems ok for me" — interpreted as approval of the five-slice proposal with fail-closed (deny-by-default) privileged-role policy for finding 2; explicit DB_ALLOW_PRIVILEGED_ROLE=true opt-in retained for disposable local databases.
- Classification: large (touches high-risk items 1 data effects via guard, 2 security, 3 contracts in count_rows output/pool limits); tracking applies. Engram mirror: pending (attempted at task transitions).
- T1 done: WITH_KEYWORD check in checkReadOnlySql + regression tests (nested FROM/IN/EXISTS CTEs, EXPLAIN ANALYZE nested, updated_at/literal false-positive guards). lint+typecheck pass.
- T1 commit: fee96a3.
- T2 done: RED on missing quoteIdentifier, then catalog+sql-guard unit tests 11/11, lint/typecheck/fmt pass. Integration case written, self-skips without TEST_DB_HOST.
- T2 commit: 3daf02b.
- T3 done: RED on missing readCursorLimited, then db-config+query-output tests 14/14, lint/typecheck/fmt pass. Integration case written (wide rows, small budget), self-skips without TEST_DB_HOST. Known bound: a single oversized row is still materialized by one portal fetch.
- T3 commit: c5dc0f0.
- T4 done: RED on missing poolKeyFor/getPool cap/privilege helpers, then full unit suite 28/28, lint/typecheck/fmt pass. Deny is default; DB_ALLOW_PRIVILEGED_ROLE=true|1 opts in with one-time stderr warning per pool. Integration fixtures opt in via test-db.ts (disposable DB only).
- Independent verification (S1/S3/S4/S5 pass; S2 partial): BLOCKER — ROLE_PRIVILEGE_SQL only checked direct pg_auth_members edges, missing transitive membership via intermediate roles. Correction: recursive CTE over pg_auth_members (UNION dedupes cycles; over-denies WITH INHERIT FALSE grants, safe direction), in-flight check sharing to avoid duplicate warnings, verifier durable probes added as regression tests, new test/privileged-role.integration.test.ts (transitive membership denied; registered in package.json). Unit tests 29 pass/1 skip; lint/typecheck/fmt pass. Live-PG execution still unverified (no TEST_DB_HOST).
- Known non-blocking bounds: cursor reads fetch one 25-row chunk before budget stop applies (retained payload bounded); bare identifier "merge" in a WITH-containing query is rejected (obscure false positive).
- Bounded recheck: S2 blocker RESOLVED (recursive CTE direction/cycle/EXISTS-subquery shape correct; pendingRoleChecks sharing sound; integration test ordering sound). Commits: fee96a3 (T1), 3daf02b (T2), c5dc0f0 (T3), 616d56d (T4), 07ada65 (S2 correction).
- Close: all tasks done. Parent spot-check `npm test`: 40 tests, 32 pass, 8 skipped (integration, no TEST_DB_HOST), 0 fail. Unverified: live-PostgreSQL execution of integration paths (incl. recursive privilege SQL and new transitive-membership test) — run `TEST_DB_HOST=… npm test` against a disposable database before merging. Delivery (push/PR/merge) remains a human decision under ordinary repository policy; branch is fix/review-hardening.
