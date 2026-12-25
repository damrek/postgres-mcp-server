# postgres-mcp-server

Read-only MCP server for PostgreSQL, exposed over stdio to any [Model Context Protocol](https://modelcontextprotocol.io) client (Claude Desktop, Cursor, or another MCP client). Seven tools cover schema inspection, read-only queries, execution plans, row counts, and foreign keys. Use it for inspection and debugging, not migrations or writes.

Built on the MCP TypeScript SDK v2 (`@modelcontextprotocol/server`); a single stdio entry serves both 2025-era clients (`initialize`) and the 2026-07-28 revision (`server/discover`).

## Quick start

Requirements: Node.js 20.19+, 22.13+, or 24+ (see `engines` in `package.json`); PostgreSQL (tested against 16); TCP access to `DB_HOST`/`DB_PORT`.

```bash
git clone https://github.com/damrek/postgres-mcp-server.git
cd postgres-mcp-server
npm ci
npm run build
```

Set the connection variables (full list in [Configuration](docs/user/configuration.md)):

```bash
export DB_HOST=localhost DB_PORT=5432 DB_USER=postgres DB_NAME=your_database
# export DB_PASSWORD=your_password
```

Add the server to your [MCP client](#connect-a-client), then verify with `npm test` or the [MCP Inspector](#manual-testing-with-mcp-inspector).

## Configuration

All connection variables and timeouts are documented in [Configuration](docs/user/configuration.md).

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

**OpenCode** — add to `~/.config/opencode/opencode.json` (or project `opencode.json`), or run `opencode mcp add`:

```json
{
  "mcp": {
    "servers": {
      "postgres": {
        "type": "local",
        "command": ["node", "/absolute/path/to/postgres-mcp-server/dist/index.js"],
        "environment": {
          "DB_HOST": "localhost",
          "DB_PORT": "5432",
          "DB_USER": "postgres",
          "DB_PASSWORD": "your_password",
          "DB_NAME": "your_database"
        },
        "enabled": true
      }
    }
  }
}
```

Restart OpenCode; the server should appear in the MCP servers list.

**Other clients** — build first, then run:

```bash
# DB_ALLOW_PRIVILEGED_ROLE=true is only for a disposable local database whose
# user is a superuser; production setups should use a dedicated read-only role
# (see Security) and leave it unset.
DB_HOST=localhost DB_USER=postgres DB_ALLOW_PRIVILEGED_ROLE=true node dist/index.js
```

## Tools

| Tool                          | Use it for                    | Main inputs                                       |
| ----------------------------- | ----------------------------- | ------------------------------------------------- |
| `postgres_list_databases`     | Discover databases            | —                                                 |
| `postgres_list_tables`        | List tables/views in a schema | `schema`, `database`                              |
| `postgres_describe_table`     | Columns, constraints, indexes | `table_name`, `schema`, `database`                |
| `postgres_query_data`         | Run one read-only statement   | `sql`, `params`, `limit`, `database`              |
| `postgres_explain_query`      | JSON execution plan           | `sql`, `analyze`, `database`                      |
| `postgres_count_rows`         | Exact/estimated row counts    | `table_name`, `where_clause`, `exact`, `database` |
| `postgres_list_relationships` | Foreign keys / JOIN hints     | `table_name`, `database`                          |

All tools except `postgres_list_databases` take an optional `database` (defaults to `DB_NAME`). Output uses `outputSchema`/`structuredContent`; errors return `isError: true` with `{ error: { code, message, category, retryable } }`.

### Behavior notes

See [Behaviour notes](docs/user/behaviour-notes.md) for detailed tool behaviour (cursor and row limits, `EXPLAIN ANALYZE`, row counting, name folding, timeouts, and retries).

## Testing

See [Testing](docs/user/testing.md) for unit/integration test commands and MCP Inspector usage.

## Security

Read-only access is enforced in layers beyond SQL inspection. See [Security](docs/user/security.md) for the full model, including the dedicated read-only role setup.

## Troubleshooting

Common symptoms, causes, and fixes are documented in [Troubleshooting](docs/user/troubleshooting.md).

## License

MIT. See [LICENSE](LICENSE).
