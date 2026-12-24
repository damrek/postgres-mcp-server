import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listTables } from '../services/list_tables.js';
import { ok, err } from '../response.js';

export function registerListTables(server: McpServer): void {
  server.registerTool(
    'postgres_list_tables',
    {
      title: 'List PostgreSQL Tables',
      description: `List all tables in a database schema (public by default).

Args:
  - schema (string, optional): Schema to inspect (default: public). Unquoted names fold to lowercase; double-quote mixed-case names.
  - database (string, optional): Database name. If omitted, uses DB_NAME env var.

Returns:
  A list of table names in the requested schema.

Example:
  - Use when: "What tables are in my database?"
  - Use when: "Show me the tables in the users database"
  - Use when: "List tables in the reporting schema" -> schema="reporting"

Error Handling:
  - Returns an error if the database doesn't exist or connection fails`,
      inputSchema: {
        schema: z
          .string()
          .min(1)
          .default('public')
          .describe(
            'Schema to list tables from (default: public; unquoted names fold to lowercase, double-quote mixed-case names)',
          ),
        database: z
          .string()
          .optional()
          .describe('Database name to list tables from (optional, uses DB_NAME env if omitted)'),
      },
      outputSchema: {
        tables: z.array(z.string()),
        schema: z.string(),
        database: z.string().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        const result = await listTables(params.schema, params.database);

        return ok(`Found ${result.tables.length} table(s) in '${result.schema}'.`, {
          tables: result.tables,
          schema: result.schema,
          database: result.database || process.env.DB_NAME,
        });
      } catch (error) {
        return err(
          `Error listing tables: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );
}
