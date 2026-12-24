import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { countRows } from '../services/count_rows.js';
import { ok, err } from '../response.js';

export function registerCountRows(server: McpServer): void {
  server.registerTool(
    'postgres_count_rows',
    {
      title: 'Count PostgreSQL Rows',
      description: `Count the total number of rows in a table, with optional WHERE filter.

Args:
  - table_name (string): Name of the table to count. Use table (resolved via search_path) or schema.table.
  - where_clause (string, optional): WHERE condition without the WHERE keyword (e.g., "status = 'active'" or "age > 18").
  - exact (boolean, optional): When true (default), run COUNT(*) for an exact result. When false, return PostgreSQL's reltuples estimate from pg_class, which is cheap on large tables but requires ANALYZE to be accurate.
  - database (string, optional): Database name. If omitted, uses DB_NAME env var.

Returns:
  The row count, or an approximate row estimate when exact is false.

Example:
  - Count all rows: table_name="users"
  - Count with filter: table_name="users", where_clause="active = true"
  - Count with date: table_name="orders", where_clause="created_at > '2024-01-01'"
  - Fast estimate: table_name="events", exact=false

Error Handling:
  - Returns an error if the table doesn't exist or WHERE clause is invalid
  - exact=false rejects where_clause and reports when no estimate is available`,
      inputSchema: {
        table_name: z.string().min(1).describe('Name of the table to count rows from'),
        where_clause: z
          .string()
          .optional()
          .describe('WHERE condition without the WHERE keyword (e.g., "status = \'active\'")'),
        exact: z
          .boolean()
          .default(true)
          .describe(
            'Use COUNT(*) when true (default); read the reltuples estimate when false (no where_clause)',
          ),
        database: z
          .string()
          .optional()
          .describe('Database name (optional, uses DB_NAME env if omitted)'),
      },
      outputSchema: {
        table: z.string(),
        schema: z.string(),
        count: z.number(),
        estimated: z.boolean(),
        where_clause: z.string().nullable(),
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
        const result = await countRows(
          params.table_name,
          params.where_clause,
          params.exact,
          params.database,
        );

        const text = result.estimated
          ? `Table '${result.schema}.${result.table}' has ~${result.count} row(s) (estimate).`
          : `Table '${result.schema}.${result.table}' has ${result.count} row(s).`;

        return ok(text, {
          table: result.table,
          schema: result.schema,
          count: result.count,
          estimated: result.estimated,
          where_clause: result.where_clause,
        });
      } catch (error) {
        return err(
          `Error counting rows: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );
}
