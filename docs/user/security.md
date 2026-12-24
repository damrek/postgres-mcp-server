# Security

See [README](../README.md) for the full project overview.

Read-only access is enforced in layers, not only by SQL inspection:

- **Read-only transactions** — every query runs inside `BEGIN TRANSACTION READ ONLY`, so PostgreSQL rejects DML and DDL. `EXPLAIN ANALYZE` of a DDL statement can still execute it, so `EXPLAIN` is only accepted when its target is a read-only query.
- **Statement validation** — `postgres_query_data` and `postgres_explain_query` accept one statement and reject writes, data-modifying CTEs (including nested in subqueries), `EXPLAIN ANALYZE` writes, `SELECT INTO`, locking clauses, and stacked statements. Write keywords are detected in statement positions, so read-only queries may still use unquoted columns named `delete`, `update`, or `merge`.
- **Privileged roles denied** — superusers and sensitive built-in roles (`pg_read_server_files`, `pg_signal_backend`, `pg_execute_server_program`, etc.), including a login role that is itself one of those roles or a transitive member, are refused by default because callable functions of such roles can escape read-only access (terminating backends, reading server files) without modifying tables. Set `DB_ALLOW_PRIVILEGED_ROLE=true` only for a disposable local database; otherwise connect with a dedicated read-only role. Role privileges are rechecked at most every 60 seconds per pool, and failed checks are not cached.
- **Query boundary** — the database wrapper validates every statement again before it reaches a connection, so a tool that forgets to validate cannot bypass the rules.
- **Identifiers and parameters** — `postgres_count_rows` validates table names and rejects statement separators in `WHERE`; values are passed through `$1`, `$2` instead of interpolation.
- **Boundaries** — `statement_timeout` and connection timeouts bound slow queries; transient failures are retried with exponential backoff when `DB_MAX_RETRIES` is set (off by default); the server speaks MCP over stdio only and opens no HTTP port.

For a hard guarantee, connect with a dedicated role that only has read privileges:

```sql
CREATE ROLE mcp_reader LOGIN PASSWORD 'change_me';
GRANT CONNECT ON DATABASE your_database TO mcp_reader;
GRANT USAGE ON SCHEMA public TO mcp_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO mcp_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO mcp_reader;
```

Repeat the `USAGE`/`SELECT` grants for every schema you want to expose.
