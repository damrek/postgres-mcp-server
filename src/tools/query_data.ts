import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { queryLimited } from '../db.js';
import { CHARACTER_LIMIT } from '../constants.js';
import { checkReadOnlySql } from '../sql-guard.js';

export interface QueryDataStructuredContent {
  [key: string]: unknown;
  rows: Record<string, unknown>[];
  count: number;
  fields: string[];
  truncated: boolean;
}

export interface QueryDataResponse {
  text: string;
  structuredContent: QueryDataStructuredContent;
}

// The status prefix is short but variable, so reserve room for it up front.
const TABLE_CHARACTER_LIMIT = CHARACTER_LIMIT - 200;

function fitsCharacterLimit(fields: string[], rows: Record<string, unknown>[]): boolean {
  return formatRowsAsTable(fields, rows).length <= TABLE_CHARACTER_LIMIT;
}

function capCells(
  row: Record<string, unknown>,
  fields: string[],
  maxChars: number
): Record<string, unknown> {
  const capped: Record<string, unknown> = { ...row };
  for (const field of fields) {
    const value = capped[field];
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (typeof text === 'string' && text.length > maxChars) {
      capped[field] = `${text.slice(0, maxChars)}[truncated]`;
    }
  }
  return capped;
}

/**
 * Builds the tool response so both the text and structuredContent are bounded
 * by CHARACTER_LIMIT. Rows are halved until the whole table fits; if a single
 * row is still too large, its cell values are capped. `count` is always the
 * number of rows actually returned.
 */
export function buildQueryDataResponse(
  rows: Record<string, unknown>[],
  fields: string[],
  rowLimitTruncated: boolean,
  rowLimit: number
): QueryDataResponse {
  let emitted = rows;
  let sizeTrimmed = false;

  while (emitted.length > 1 && !fitsCharacterLimit(fields, emitted)) {
    emitted = emitted.slice(0, Math.max(1, Math.floor(emitted.length / 2)));
    sizeTrimmed = true;
  }

  if (!fitsCharacterLimit(fields, emitted)) {
    const source = rows[0] as Record<string, unknown>;
    let maxChars = Math.max(1, Math.floor(TABLE_CHARACTER_LIMIT / Math.max(1, fields.length)));
    emitted = [capCells(source, fields, maxChars)];
    while (!fitsCharacterLimit(fields, emitted) && maxChars > 1) {
      maxChars = Math.max(1, Math.floor(maxChars / 2));
      emitted = [capCells(source, fields, maxChars)];
    }
    sizeTrimmed = true;
  }

  let prefix: string;
  if (rowLimitTruncated) {
    prefix = `Query returned more than the ${rowLimit} row limit. Showing the first ${emitted.length}.\n\n`;
  } else if (sizeTrimmed) {
    prefix = `Query returned ${rows.length} row(s). Showing the first ${emitted.length} (response too large).\n\n`;
  } else {
    prefix = `Query returned ${rows.length} row(s):\n\n`;
  }

  return {
    text: prefix + formatRowsAsTable(fields, emitted),
    structuredContent: {
      rows: emitted,
      count: emitted.length,
      fields,
      truncated: rowLimitTruncated || sizeTrimmed,
    },
  };
}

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
  Query results as rows with column headers.

Example:
  - "SELECT * FROM users WHERE active = $1" with params [true]
  - "SELECT name, email FROM customers LIMIT 10"

Error Handling:
  - Rejects non-read-only queries and statement stacking
  - Returns error for syntax errors or invalid tables`,
      inputSchema: {
        sql: z
          .string()
          .min(1)
          .describe('SELECT query to execute (use $1, $2 for parameters)'),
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
      const validation = checkReadOnlySql(params.sql);
      if (!validation.valid) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${validation.reason}`,
            },
          ],
          isError: true,
        };
      }

      try {
        const result = await queryLimited(params.sql, params.params, params.limit, params.database);
        const fields = result.fields.map((f) => f.name);
        const rows = result.rows;

        if (rows.length === 0) {
          return {
            content: [{ type: 'text', text: 'Query returned 0 rows.' }],
            structuredContent: { rows: [], count: 0, fields, truncated: false },
          };
        }

        const output = buildQueryDataResponse(rows, fields, result.truncated, params.limit);

        return {
          content: [{ type: 'text', text: output.text }],
          structuredContent: output.structuredContent,
        };
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: `Query error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }
  );
}

function formatRowsAsTable(fields: string[], rows: Record<string, unknown>[]): string {
  const lines: string[] = [];
  lines.push(`| ${fields.join(' | ')} |`);
  lines.push(`| ${fields.map(() => '---').join(' | ')} |`);
  for (const row of rows) {
    lines.push(`| ${fields.map((f) => String(row[f] ?? 'NULL')).join(' | ')} |`);
  }
  return lines.join('\n');
}
