import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { queryData } from '../services/query_data.js';
import { ok, err } from '../response.js';

export function registerQueryData(server: McpServer): void {
  server.registerTool(
    'postgres_query_data',
    {
      title: 'Query PostgreSQL Data',
      description: `Execute a single read-only query against a PostgreSQL database.

IMPORTANT: Only read-only statements are allowed (SELECT, WITH, TABLE, VALUES, SHOW, EXPLAIN). INSERT, UPDATE, DELETE, DDL, multiple statements, SELECT INTO, and EXPLAIN ANALYZE of writes are rejected.

Args:
  - sql (string): The SELECT query to execute. Use $1, $2, etc. for parameters.
  - params (array, optional): Parameter values for $1, $2, etc.
  - database (string, optional): Database name. If omitted, uses DB_NAME env var.
  - limit (number, optional): Max rows to return (default: 100, max: 1000).

Returns:
  Rows and metadata in structuredContent; text is a one-line summary.

Example:
  - "SELECT * FROM users WHERE active = $1" with params [true]
  - "SELECT name, email FROM customers LIMIT 10"

Error Handling:
  - Rejects non-read-only queries and statement stacking
  - Returns error for syntax errors or invalid tables`,
      inputSchema: {
        sql: z.string().min(1).describe('SELECT query to execute (use $1, $2 for parameters)'),
        params: z
          .array(z.union([z.string(), z.number(), z.boolean()]))
          .optional()
          .describe('Parameter values for $1, $2, etc.'),
        database: z
          .string()
          .optional()
          .describe('Database name (optional, uses DB_NAME env if omitted)'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .default(100)
          .describe('Maximum rows to return (default: 100, max: 1000)'),
      },
      outputSchema: {
        rows: z.array(z.record(z.string(), z.unknown())),
        count: z.number(),
        fields: z.array(z.string()),
        truncated: z.boolean(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (params) => {
      try {
        const result = await queryData(params.sql, params.params, params.limit, params.database);

        return ok(result.text, result.structuredContent);
      } catch (error) {
        return err(`Query error: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  );
}
