# Testing

Unit tests always run; integration tests need a disposable PostgreSQL database and skip without it.

A `docker-compose.yml` at the repo root provisions an isolated, throwaway database bound to `127.0.0.1:5432` (credentials default to `postgres`/`postgres`, database `postgres_mcp_test`, overridable via the gitignored `.env`):

```bash
# start fresh (wipes any prior data)
docker compose down -v && docker compose up -d

# run integration suite against the disposable database
TEST_DB_HOST=127.0.0.1 \
TEST_DB_PORT=5432 \
TEST_DB_USER=postgres \
TEST_DB_PASSWORD=postgres \
TEST_DB_NAME=postgres_mcp_test \
npm test

# stop and wipe data
docker compose down -v
```

Database-backed integration tests self-skip when `TEST_DB_HOST` is unset. `npm test` alone runs the unit, tool-surface, and dual-era stdio protocol tests (64 tests total with the disposable database running, 55 without).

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
