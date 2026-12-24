# Testing

- Unit tests (`db-config`, `errors`, `sql-guard`, `catalog`, `query-output`) run without a database.
- `*.integration.test.ts` self-skip unless `TEST_DB_HOST` is set. `test/test-db.ts` maps `TEST_DB_*` onto `DB_*` at import time; point it at a disposable database, because tests create and drop schemas and tables.
- `test/tools.integration.test.ts` asserts the exact tool list and each tool's required `outputSchema` fields (via `REQUIRED_OUTPUT_FIELDS`). Adding or renaming a tool or output field means updating it alongside `src/index.ts`.

## Running tests

- Full suite: `npm test`.
- One file: `npx tsx --test test/sql-guard.test.ts`.
- `npm test` runs a fixed list declared in `package.json`, so a new test file is silently ignored until it is added there. A focused `npx tsx --test` run does not need registration.
