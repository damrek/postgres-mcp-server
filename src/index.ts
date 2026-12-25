#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio, type StdioServerHandle } from '@modelcontextprotocol/server/stdio';
import { registerListDatabases } from './tools/list_databases.js';
import { registerListTables } from './tools/list_tables.js';
import { registerDescribeTable } from './tools/describe_table.js';
import { registerQueryData } from './tools/query_data.js';
import { registerCountRows } from './tools/count_rows.js';
import { registerListRelationships } from './tools/list_relationships.js';
import { registerExplainQuery } from './tools/explain_query.js';
import { closeAll } from './db.js';

function buildServer(): McpServer {
  const server = new McpServer({
    name: 'postgres-mcp-server',
    version: '1.0.0',
  });

  registerListDatabases(server);
  registerListTables(server);
  registerDescribeTable(server);
  registerQueryData(server);
  registerCountRows(server);
  registerListRelationships(server);
  registerExplainQuery(server);

  // Stdin EOF closes the transport; release any pooled connections so the process exits.
  server.server.onclose = () => {
    void shutdown().catch((error) => console.error('Shutdown error:', error));
  };

  return server;
}

let handle: StdioServerHandle | undefined;
let shutdownPromise: Promise<void> | undefined;

function shutdown(): Promise<void> {
  shutdownPromise ??= (async () => {
    await handle?.close();
    await closeAll();
  })();
  return shutdownPromise;
}

try {
  handle = serveStdio(buildServer, {
    onerror: (error) => console.error('MCP stdio error:', error),
  });
  console.error('postgres-mcp-server running via stdio');
} catch (error) {
  console.error('Fatal error:', error);
  void closeAll().finally(() => process.exit(1));
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void shutdown()
      .catch((error) => console.error('Shutdown error:', error))
      .finally(() => process.exit(0));
  });
}
