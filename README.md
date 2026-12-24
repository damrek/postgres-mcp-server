# postgres-mcp-server

Read-only MCP server for PostgreSQL, exposed over stdio to any [Model Context Protocol](https://modelcontextprotocol.io) client (Claude Desktop, Cursor, or another MCP client). Seven tools cover schema inspection, read-only queries, execution plans, row counts, and foreign keys. Use it for inspection and debugging, not migrations or writes.

## Quick start

```bash
git clone https://github.com/damrek/postgres-mcp-server.git
cd postgres-mcp-server
npm ci
npm run build
```

Requirements: Node.js 20.19+, 22.13+, or 24+ (see `engines` in `package.json`); PostgreSQL (tested against 16); TCP access to `DB_HOST`/`DB_PORT`.

1. Set the environment variables below.
2. Add the server to your [MCP client](#connect-a-client).
3. Verify with `npm test` or the [MCP Inspector](#manual-testing-with-mcp-inspector).

## Configuration

| Variable                 | Default     | Description                                                                                               |
| ------------------------ | ----------- | --------------------------------------------------------------------------------------------------------- |
| `DB_HOST`                | `localhost` | PostgreSQL host                                                                                           |
| `DB_PORT`                | `5432`      | PostgreSQL port                                                                                           |
| `DB_USER`                | `postgres`  | Database user                                                                                             |
| `DB_PASSWORD`            | -           | Password (optional)                                                                                       |
| `DB_NAME`                | -           | Default database; when omitted, connections use the user's default database                               |
| `DB_STATEMENT_TIMEOUT`   | `15000`     | Per-statement timeout in integer milliseconds                                                             |
| `DB_CONNECT_TIMEOUT`     | `10000`     | Connection timeout in integer milliseconds                                                                |
| `DB_MAX_RETRIES`         | `0`         | Max retry attempts for transient failures (connection failures, statement timeouts); `0` disables retries |
| `DB_RETRY_BASE_DELAY_MS` | `500`       | Base delay in milliseconds for exponential backoff between retries                                        |

The server only opens TCP connections to `DB_HOST`/`DB_PORT`; authentication and TLS are handled by PostgreSQL or your own tunnel.

## Connect a client

**Claude Desktop** — add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "postgres": {
      "command": "node",
      "args": ["/path/to/postgres-mcp-server/dist/index.js"],
      "env": {
        "DB_HOST": "localhost",
        "DB_PORT": "5432",
        "DB_USER": "postgres",
        "DB_PASSWORD": "your_password",
        "DB_NAME": "your_database"
      }
    }
  }
}
```

**Cursor** — use the same `mcpServers` block in `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global). Restart; a green dot next to the server name in **Settings > MCP** means the connection succeeded.

**Other clients** — build first, then run:

```bash
# DB_ALLOW_PRIVILEGED_ROLE=true is only for a disposable local database whose
# user is a superuser; production setups should use a dedicated read-only role
# (see Security) and leave it unset.
DB_HOST=localhost DB_USER=postgres DB_ALLOW_PRIVILEGED_ROLE=true node dist/index.js
```

## Tools

| Tool                          | Use it for                        | Main inputs                                       |
| ----------------------------- | --------------------------------- | ------------------------------------------------- |
| `postgres_list_databases`     | Discover databases                | -                                                 |
| `postgres_list_tables`        | List tables and views in a schema | `schema`, `database`                              |
| `postgres_describe_table`     | Columns, constraints, and indexes | `table_name`, `schema`, `database`                |
| `postgres_query_data`         | Run one read-only statement       | `sql`, `params`, `limit`, `database`              |
| `postgres_explain_query`      | Inspect a JSON execution plan     | `sql`, `analyze`, `database`                      |
| `postgres_count_rows`         | Exact or estimated row counts     | `table_name`, `where_clause`, `exact`, `database` |
| `postgres_list_relationships` | Foreign keys and JOIN hints       | `table_name`, `database`                          |

All tools except `postgres_list_databases` accept an optional `database` (defaults to `DB_NAME`, or the user's default database when unset). Every tool publishes an `outputSchema` matching its `structuredContent`. Text content is a one-line summary; full data is in `structuredContent`. Errors are returned as `isError: true` with structured content `{ error: { code, message, category, retryable } }` plus a one-line text summary, so clients can branch on code/category/retryable instead of parsing message text.

### Behavior notes

- `postgres_query_data` runs one read-only statement (`SELECT`, `WITH`, `TABLE`, `VALUES`, `SHOW`, `EXPLAIN`); pass values with `$1`, `$2`. A server-side cursor preserves the SQL text and any existing `LIMIT`, and reading stops early once retained rows reach the character budget. `limit` defaults to 100 and caps at 1000; the response is trimmed to 25K characters, and `truncated: true` reports dropped rows or oversized cells, with `count` matching the returned `rows`.
- `postgres_explain_query` returns the JSON plan in `structuredContent.plan` (text is a one-line summary). `analyze: true` actually runs the statement with runtimes and buffer usage, still inside a read-only transaction and bounded by `DB_STATEMENT_TIMEOUT`.
- `postgres_count_rows` takes a `where_clause` without `WHERE`. Unqualified `table_name` resolves through the connection's `search_path` (default `public`); explicit `schema.table` targets that schema. `exact: true` (default) runs `COUNT(*)`; `exact: false` reads `reltuples`, which is cheap but needs `ANALYZE`, supports no `where_clause`, and excludes views. Negative estimates are reported as unavailable.
- `postgres_list_relationships` returns one row per composite foreign-key column pair across non-system schemas, with source and target schemas plus JOIN hints. Filter with `table_name` (source or target) or `schema.table`.
- `postgres_list_tables` defaults to schema `public`. `postgres_describe_table` returns columns, constraints (PRIMARY KEY, UNIQUE, CHECK, FOREIGN KEY with definitions), and indexes; a missing table returns empty arrays with a non-error message. `postgres_list_databases` lists non-template databases.
- Schema and table names: unquoted names fold to lowercase; double-quote mixed-case names (`"MySchema"`).
- Timeouts: `DB_STATEMENT_TIMEOUT` per statement (15s default) and `DB_CONNECT_TIMEOUT` (10s default). Transient failures (connection failures, statement timeouts) are retried with exponential backoff when `DB_MAX_RETRIES` is set; retries are off by default. Read-only queries are idempotent, so retries are safe.

## Testing

Unit tests always run; integration tests need a disposable PostgreSQL database and skip without it:

```bash
TEST_DB_HOST=127.0.0.1 \
TEST_DB_PORT=5432 \
TEST_DB_USER=postgres \
TEST_DB_PASSWORD=postgres \
TEST_DB_NAME=postgres \
npm test
```

Manual inspection with MCP Inspector:

```bash
npx @modelcontextprotocol/inspector \
  -e DB_HOST=localhost \
  -e DB_PORT=5432 \
  -e DB_USER=postgres \
  -e DB_ALLOW_PRIVILEGED_ROLE=true \
  -e DB_PASSWORD=your_password \
  node /path/to/postgres-mcp-server/dist/index.js
```

Development: `npm run dev` (hot reload), `npm run build`, `npm run clean`, `npm run lint`, `npm run typecheck`.

## Security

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

## Troubleshooting

| Symptom                                        | Likely cause                         | Fix                                                                                                                        |
| ---------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `ECONNREFUSED`                                 | Database not listening               | Start PostgreSQL and check `DB_HOST`/`DB_PORT`                                                                             |
| `password authentication failed`               | Wrong credentials                    | Check `DB_USER`/`DB_PASSWORD`                                                                                              |
| `permission denied for schema` or `table`      | Role lacks grants                    | Grant `USAGE` on the schema and `SELECT` on the tables                                                                     |
| `Schema '<name>' does not exist`               | Spelling or case mismatch            | Use `public`, or double-quote a mixed-case schema                                                                          |
| `canceling statement due to statement timeout` | Query exceeds `DB_STATEMENT_TIMEOUT` | Optimize the query or raise `DB_STATEMENT_TIMEOUT`; transient timeouts are retried `DB_MAX_RETRIES` times before surfacing |
| `No columns found for table ...`               | Wrong table or schema                | Check the name with `postgres_list_tables`                                                                                 |
| `Row count estimate is not available`          | Table was never analyzed             | Run `ANALYZE <table>` and retry                                                                                            |

## License

MIT. See [LICENSE](LICENSE).
