# Review findings follow-up

Objective: address four follow-up findings from the review of PR #5 (`postgres_count_rows` search_path, direct session privileged-role check, TTL role-check recheck, WITH write-keyword identifier false positives).
Branch: `fix/review-followup` · Delivery: ask-on-risk (no push/PR requested) · Test runner: `npm run lint && npm run typecheck && npm test` (integration tests self-skip without `TEST_DB_HOST`).
Route: inline for all tasks (no Writer trigger reason; sequential understood changes on a small file set).
Forecast: ~420 authored changed lines across T1-T4; running count recorded per commit below.

## Specs

- S1: Unqualified `postgres_count_rows` table names honor the connection `search_path`, while an explicit `schema.table` targets that schema. Identifiers are folded and quoted, and exact/estimated paths and reported schema agree. User decision verbatim: "Finding 1 — `postgres_count_rows` unqualified names: Option A — honor search_path".
- S2: `ROLE_PRIVILEGE_SQL` treats the session role itself as privileged when `current_user` matches any `PRIVILEGED_ROLE_NAMES` entry, in addition to the superuser check and transitive membership walk. Existing recursive UNION and fail-closed behavior preserved.
- S3: Role privilege checks are cached per pool for at most `ROLE_CHECK_TTL_MS`; concurrent checks share one pending check and one warning per pool; failed checks are not cached; `closeAll()` clears all role-check state. User decision verbatim: "Finding 3 — role check cached forever: Option B — add TTL recheck".
- S4: `checkReadOnlySql` rejects data-modifying CTEs wherever they appear (including nested subqueries, EXPLAIN ANALYSIS, and a top-level WITH main command) while accepting read-only WITH queries using unquoted identifiers named `delete`, `update`, or `merge`. SELECT INTO and locking-clause checks unchanged. User decision verbatim: "Finding 4 — `WITH` + write-keyword identifiers: Option A — fix with positional check".

## Tasks

- T1 (S1, inline, done, commit: 39126e5, style: 1fdb298): preserve search_path for unqualified count_rows names, resolved schema reporting, docs; unit + integration tests.
- T2 (S2, inline, done, commit: a49b72d): direct session-role match in ROLE_PRIVILEGE_SQL; unit + integration regression tests.
- T3 (S3, inline, done, commit: 0e1a81d): TTL-based role-check cache with shared pending checks and one-time warning; unit tests + docs.
- T4 (S4, inline, done, commit: e592cf3): positional CTE/write check replacement in sql-guard; unit regression tests.

## Log

- L1 (2026-12-15): `read @docs/plans/review-findings-followup.md` (plan attached in request; plan base `4694e5b`, worktree clean apart from untracked plan file).
- L2 (2026-12-15): User decisions verbatim: "Finding 1 — `postgres_count_rows` unqualified names: Option A — honor search_path"; "Finding 3 — role check cached forever: Option B — add TTL recheck"; "Finding 4 — `WITH` + write-keyword identifiers: Option A — fix with positional check".
- Classification: large (high-risk items 2 security/guard and 3 contracts; cross-file behavior changes with tests/docs); tracking and work-unit commits apply on `fix/review-followup`.
- Finding verification: all four findings confirmed against `4694e5b` before edits.
- T1 done: RED observed on missing `resolveTable` export; unit test passes after change; `npm run lint && npm run typecheck && npm test`: 41 tests, 33 pass, 8 skipped (integration no `TEST_DB_HOST`), 0 fail. Integration search_path case added (dedicated role with `ALTER ROLE ... SET search_path`, unqualified exact + estimate assert custom schema), self-skips without `TEST_DB_HOST`.
- T2 done: RED observed on missing `ROLE_PRIVILEGE_SQL` export; predicate now matches `current_user::text IN (PRIVILEGED_ROLE_NAMES)` in addition to rolsuper and transitive membership; unit assertion covers every role name and UNION/UNION ALL; integration uses `SET ROLE pg_read_all_data` to assert direct match, self-skips without `TEST_DB_HOST`. Focused db-config + privileged-role tests: 17 tests, 15 pass, 2 skipped, 0 fail; lint/typecheck pass.
- T3 done: RED observed on missing `ROLE_CHECK_TTL_MS`; added 60s per-pool TTL cache, shared pending checks, failed-check eviction, warning once per pool across rechecks; unit tests cover TTL boundary, concurrency/warning dedupe, failed initial and recheck caching; docs updated (architecture, configuration, README). Focused db-config tests: 18/18 pass; lint/typecheck pass.
- T4 done: RED observed on accepted `WITH` queries using unquoted `delete`/`update`/`merge` columns; replaced flat write-keyword rejection with CTE-body match plus statement-position scanner for every statement-start `WITH` (including nested CTEs), while preserving nested/EXPLAIN/JOIN/multiple-statement checks and adding INSERT/MERGE CTE, top-level WITH writes, MATERIALIZED variants, nested WITH-in-CTE write, extra-parenthesis, and recursive SEARCH/CYCLE tests. Known bound from review-hardening (bare `merge` identifier rejected) resolved; README updated. Focused sql-guard tests 8/8; full `npm run lint && npm run typecheck && npm test`: 46 tests, 37 pass, 9 skipped (integration no `TEST_DB_HOST`), 0 fail; changed-file fmt check passes (pre-existing untracked `docs/plans/review-findings-followup.md` fails global fmt:check and was not modified).
- Close (2026-12-15): Final `npm run lint && npm run typecheck && npm test` passes: 46 tests, 37 pass, 9 skipped (live PostgreSQL integration cases require `TEST_DB_HOST`), 0 fail. All branch-changed files pass `oxfmt --check`. Live PostgreSQL execution of the integration additions remains unverified in this environment. No push or PR opened (not requested).
