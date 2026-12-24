import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { describeTable } from '../services/describe_table.js';
import { ok, err } from '../response.js';
import { PUBLIC_SCHEMA } from '../catalog.js';

export function registerDescribeTable(server: McpServer): void {
  server.registerTool(
    'postgres_describe_table',
    {
      title: 'Describe PostgreSQL Table',
      description: `Get the structure of a table including columns, constraints, and indexes.

Args:
  - table_name (string): Name of the table to describe. Unquoted names fold to lowercase; double-quote mixed-case names.
  - schema (string, optional): Schema that contains the table (default: public). Unquoted names fold to lowercase; double-quote mixed-case names.
  - database (string, optional): Database name. If omitted, uses DB_NAME env var.

Returns:
  - Column details: name, data type, nullable, default value.
  - Constraints: primary keys, unique, check, and foreign key constraints with their definitions.
  - Indexes: all indexes defined on the table.

Example:
  - Use when: "What columns does the users table have?"
  - Use when: "Show me the structure of the orders table"
  - Use when: "What indexes are on the users table?"
  - Use when: "Describe analytics.events" -> table_name="events", schema="analytics"

Error Handling:
  - Returns text noting the table may not exist when no columns are found`,
      inputSchema: {
        table_name: z.string().describe('Name of the table to describe'),
        schema: z
          .string()
          .min(1)
          .default(PUBLIC_SCHEMA)
          .describe(
            'Schema that contains the table (default: public; unquoted names fold to lowercase, double-quote mixed-case names)',
          ),
        database: z
          .string()
          .optional()
          .describe('Database name (optional, uses DB_NAME env if omitted)'),
      },
      outputSchema: {
        table: z.string(),
        schema: z.string(),
        columns: z.array(
          z.object({
            name: z.string(),
            type: z.string(),
            nullable: z.boolean(),
            default: z.string().nullable(),
          }),
        ),
        constraints: z.array(
          z.object({
            type: z.string(),
            name: z.string(),
            columns: z.array(z.string()).optional(),
            check_clause: z.string().optional(),
            definition: z.string().optional(),
          }),
        ),
        indexes: z.array(
          z.object({
            name: z.string(),
            definition: z.string(),
          }),
        ),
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
        const result = await describeTable(params.table_name, params.schema, params.database);

        const text =
          result.columns.length === 0
            ? `No columns found for table '${result.schema}.${result.table}'. Table may not exist.`
            : `Described ${result.schema}.${result.table}: ${result.columns.length} columns, ${result.constraints.length} constraints, ${result.indexes.length} indexes.`;

        return ok(text, {
          table: result.table,
          schema: result.schema,
          columns: result.columns,
          constraints: result.constraints,
          indexes: result.indexes,
        });
      } catch (error) {
        return err(
          `Error describing table: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );
}
