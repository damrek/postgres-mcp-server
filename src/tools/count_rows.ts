import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { query } from '../db.js';
import { foldUnquotedIdentifier, PUBLIC_SCHEMA, quoteIdentifier } from '../catalog.js';
import { checkTableName, checkWhereClause } from '../sql-guard.js';

export interface ResolvedTable {
  schema: string | null;
  table: string;
  target: string;
}

export function resolveTable(tableName: string): ResolvedTable {
  const parts = tableName.split('.');
  // checkTableName rejects quoted names, so this folds unquoted identifiers
  // the same way PostgreSQL does during parsing.
  if (parts.length === 2) {
    const schema = foldUnquotedIdentifier(parts[0]);
    const table = foldUnquotedIdentifier(parts[1]);
    return {
      schema,
      table,
      target: `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`,
    };
  }
  const table = foldUnquotedIdentifier(tableName);
  return { schema: null, table, target: quoteIdentifier(table) };
}

async function resolveVisibleSchema(target: string, database?: string): Promise<string | null> {
  const result = await query(
    `SELECT n.nspname AS schema
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.oid = to_regclass($1)`,
    [target],
    database,
  );
  const schema = result.rows[0]?.schema;
  return typeof schema === 'string' ? schema : null;
}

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
      const tableValidation = checkTableName(params.table_name);
      if (!tableValidation.valid) {
        return {
          content: [{ type: 'text', text: `Error: ${tableValidation.reason}` }],
          isError: true,
        };
      }

      if (!params.exact && params.where_clause !== undefined) {
        return {
          content: [{ type: 'text', text: 'Error: exact=false does not support where_clause.' }],
          isError: true,
        };
      }

      if (params.where_clause !== undefined) {
        const clauseValidation = checkWhereClause(params.where_clause);
        if (!clauseValidation.valid) {
          return {
            content: [{ type: 'text', text: `Error: ${clauseValidation.reason}` }],
            isError: true,
          };
        }
      }

      const resolved = resolveTable(params.table_name);
      const { table } = resolved;
      const displaySchema = resolved.schema ?? PUBLIC_SCHEMA;

      try {
        if (!params.exact) {
          const estimateLookup = await query(
            `SELECT c.reltuples::bigint AS estimate, n.nspname AS schema
               FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE c.oid = to_regclass($1)
                AND c.relkind IN ('r', 'p')`,
            [resolved.target],
            params.database,
          );

          if (estimateLookup.rows.length === 0) {
            return {
              content: [
                { type: 'text', text: `Error: Table '${displaySchema}.${table}' not found.` },
              ],
              isError: true,
            };
          }

          const estimate = Number(estimateLookup.rows[0].estimate);
          if (estimate < 0) {
            return {
              content: [
                {
                  type: 'text',
                  text: `Row count estimate is not available for '${displaySchema}.${table}'. Run ANALYZE and retry.`,
                },
              ],
              isError: true,
            };
          }

          const schema =
            resolved.schema ??
            (typeof estimateLookup.rows[0].schema === 'string'
              ? (estimateLookup.rows[0].schema as string)
              : PUBLIC_SCHEMA);

          return {
            content: [
              {
                type: 'text',
                text: `Table '${schema}.${table}' has ~${estimate} row(s) (estimate).`,
              },
            ],
            structuredContent: {
              table,
              schema,
              count: estimate,
              estimated: true,
              where_clause: null,
            },
          };
        }

        const schema =
          resolved.schema ??
          (await resolveVisibleSchema(resolved.target, params.database)) ??
          PUBLIC_SCHEMA;
        const sql =
          params.where_clause !== undefined
            ? `SELECT COUNT(*) as count FROM ${resolved.target} WHERE ${params.where_clause}`
            : `SELECT COUNT(*) as count FROM ${resolved.target}`;

        const result = await query(sql, undefined, params.database);
        const count = Number(result.rows[0].count);

        return {
          content: [
            {
              type: 'text',
              text: `Table '${schema}.${table}' has ${count} row(s).`,
            },
          ],
          structuredContent: {
            table,
            schema,
            count,
            estimated: false,
            where_clause: params.where_clause ?? null,
          },
        };
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: `Error counting rows: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    },
  );
}
