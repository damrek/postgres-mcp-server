import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listDatabases } from '../services/list_databases.js';
import { ok, err } from '../response.js';

export function registerListDatabases(server: McpServer): void {
  server.registerTool(
    'postgres_list_databases',
    {
      title: 'List PostgreSQL Databases',
      description: `List all available databases in the PostgreSQL instance.

Returns:
  A list of database names available on the server.

Example:
  - Use when: "What databases are available?"
  - Use when: "Show me all the databases"

Error Handling:
  - Returns an error message if the connection fails`,
      inputSchema: {},
      outputSchema: {
        databases: z.array(z.string()),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const result = await listDatabases();

        return ok(`Found ${result.databases.length} database(s).`, { databases: result.databases });
      } catch (error) {
        return err(
          `Error listing databases: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );
}
