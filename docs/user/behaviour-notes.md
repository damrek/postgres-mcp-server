# Behaviour notes

See [README](../README.md) for the full project overview.

- `postgres_query_data` runs one read-only statement (`SELECT`, `WITH`, `TABLE`, `VALUES`, `SHOW`, `EXPLAIN`); pass values with `$1`, `$2`. A server-side cursor preserves the SQL text and any existing `LIMIT`, and reading stops early once retained rows reach the character budget. `limit` defaults to 100 and caps at 1000; the response is trimmed to 25K characters, and `truncated: true` reports dropped rows or oversized cells, with `count` matching the returned `rows`.
- `postgres_explain_query` returns the JSON plan in `structuredContent.plan` (text is a one-line summary). `analyze: true` actually runs the statement with runtimes and buffer usage, still inside a read-only transaction and bounded by `DB_STATEMENT_TIMEOUT`.
- `postgres_count_rows` takes a `where_clause` without `WHERE`. Unqualified `table_name` resolves through the connection's `search_path` (default `public`); explicit `schema.table` targets that schema. `exact: true` (default) runs `COUNT(*)`; `exact: false` reads `reltuples`, which is cheap but needs `ANALYZE`, supports no `where_clause`, and excludes views. Negative estimates are reported as unavailable.
- `postgres_list_relationships` returns one row per composite foreign-key column pair across non-system schemas, with source and target schemas plus JOIN hints. Filter with `table_name` (source or target) or `schema.table`.
- `postgres_list_tables` defaults to schema `public`. `postgres_describe_table` returns columns, constraints (PRIMARY KEY, UNIQUE, CHECK, FOREIGN KEY with definitions), and indexes; a missing table returns empty arrays with a non-error message. `postgres_list_databases` lists non-template databases.
- Schema and table names: unquoted names fold to lowercase; double-quote mixed-case names (`"MySchema"`).
- Timeouts: `DB_STATEMENT_TIMEOUT` per statement (15s default) and `DB_CONNECT_TIMEOUT` (10s default). Transient failures (connection failures, statement timeouts) are retried with exponential backoff when `DB_MAX_RETRIES` is set; retries are off by default. Read-only queries are idempotent, so retries are safe.
