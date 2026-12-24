import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { explainQuery } from '../services/explain_query.js';
import { ok, err } from '../response.js';

export function registerExplainQuery(server: McpServer): void {
  server.registerTool(
    'postgres_explain_query',
    {
      title: 'Explain PostgreSQL Query',
      description: `Return the PostgreSQL execution plan for a read-only statement as JSON.

IMPORTANT: analyze: true executes the statement with EXPLAIN ANALYZE. The statement is still validated as read-only and runs inside a read-only transaction, and execution is bounded by the server's statement_timeout.

Args:
  - sql (string): Read-only statement to explain (SELECT, WITH, TABLE, or VALUES).
  - analyze (boolean, optional): Execute the statement to include actual runtimes and buffer usage (default: false).
  - database (string, optional): Database name. If omitted, uses DB_NAME env var.

Returns:
  The execution plan in structuredContent.plan; text is a one-line summary.

Example:
  - "Why is this SELECT slow?" -> sql="SELECT * FROM orders WHERE customer_id = 1"
  - "Show the actual plan" -> sql="SELECT * FROM orders", analyze=true

Error Handling:
  - Rejects writes, DDL, SELECT INTO, locking clauses, and statement stacking
  - Returns an error when EXPLAIN produces no plan`,
      inputSchema: {
        sql: z.string().min(1).describe('Read-only statement to explain'),
        analyze: z
          .boolean()
          .default(false)
          .describe(
            'Execute the statement with EXPLAIN ANALYZE to report actual runtimes and buffers',
          ),
        database: z
          .string()
          .optional()
          .describe('Database name (optional, uses DB_NAME env if omitted)'),
      },
      outputSchema: {
        plan: z.unknown(),
        analyze: z.boolean(),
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
        const result = await explainQuery(params.sql, params.analyze, params.database);

        return ok(`Explain plan generated${result.analyze ? ' (analyze=true)' : ''}.`, {
          plan: result.plan,
          analyze: result.analyze,
        });
      } catch (error) {
        return err(
          `Error generating query plan: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );
}
