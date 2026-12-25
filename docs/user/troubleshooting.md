# Troubleshooting

See [README](../README.md) for the full project overview.

All tool errors return `isError: true` with structured content `{ error: { code, message, category, retryable } }` plus a one-line text summary. Codes: `pg_connection_failed`, `pg_statement_timeout`, `pg_permission_denied`, `pg_query_error`, `query_rejected`, `internal_error`.

| Symptom                                                                                          | Code / category                       | Likely cause                         | Fix                                                |
| ------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------ | -------------------------------------------------- |
| `ECONNREFUSED` / connection refused                                                              | `pg_connection_failed` / `connection` | Database not listening               | Start PostgreSQL; check `DB_HOST`/`DB_PORT`        |
| `canceling statement due to statement timeout`                                                   | `pg_statement_timeout` / `timeout`    | Query exceeds `DB_STATEMENT_TIMEOUT` | Optimize the query or raise `DB_STATEMENT_TIMEOUT` |
| `password authentication failed`                                                                 | `pg_permission_denied` / `permission` | Wrong credentials                    | Check `DB_USER`/`DB_PASSWORD`                      |
| `permission denied for schema` or `table`                                                        | `pg_permission_denied` / `permission` | Role lacks grants                    | Grant `USAGE` on schema and `SELECT` on tables     |
| `Schema '<name>' does not exist`                                                                 | `pg_query_error` / `query`            | Spelling or case mismatch            | Use `public`, or double-quote mixed-case names     |
| `Row count estimate is not available`                                                            | `pg_query_error` / `query`            | Table never analyzed                 | Run `ANALYZE <table>` and retry                    |
| Query rejected (invalid table name, `where_clause` with `exact: false`, non-read-only `EXPLAIN`) | `query_rejected` / `validation`       | Input failed SQL-guard validation    | Fix the input                                      |
| `No columns found for table ...`                                                                 | —                                     | Wrong table or schema                | Check with `postgres_list_tables`                  |
