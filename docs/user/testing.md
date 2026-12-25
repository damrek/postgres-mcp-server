# Testing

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
