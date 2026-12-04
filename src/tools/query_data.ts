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

// Keep a small margin below CHARACTER_LIMIT for the one-line summary.
const STRUCTURED_CHARACTER_LIMIT = CHARACTER_LIMIT - 100;

function fitsCharacterLimit(fields: string[], rows: Record<string, unknown>[]): boolean {
  return JSON.stringify({ rows, count: rows.length, fields }).length <= STRUCTURED_CHARACTER_LIMIT;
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
 * Builds a compact response: structuredContent holds all returned rows within
 * the character budget, while text is a single-line summary. Rows are halved
 * until the payload fits; oversized cells of a single row are capped. `count`
 * is always the number of rows actually returned.
 */
export function buildQueryDataResponse(
  rows: Record<string, unknown>[],
  fields: string[],
  rowLimitTruncated: boolean
): QueryDataResponse {
  let emitted = rows;
  let sizeTrimmed = false;

  while (emitted.length > 1 && !fitsCharacterLimit(fields, emitted)) {
    emitted = emitted.slice(0, Math.max(1, Math.floor(emitted.length / 2)));
    sizeTrimmed = true;
  }

  if (!fitsCharacterLimit(fields, emitted)) {
    const source = rows[0] as Record<string, unknown>;
    let maxChars = Math.max(1, Math.floor(STRUCTURED_CHARACTER_LIMIT / Math.max(1, fields.length)));
    emitted = [capCells(source, fields, maxChars)];
    while (!fitsCharacterLimit(fields, emitted) && maxChars > 1) {
      maxChars = Math.max(1, Math.floor(maxChars / 2));
      emitted = [capCells(source, fields, maxChars)];
    }
    sizeTrimmed = true;
  }

  const truncated = rowLimitTruncated || sizeTrimmed;
  const text =
    rows.length === emitted.length
      ? `Query returned ${emitted.length} row(s)${truncated ? ' (truncated)' : ''}.`
      : `Query returned ${rows.length} row(s); showing ${emitted.length} (truncated).`;

  return {
    text,
    structuredContent: {
      rows: emitted,
      count: emitted.length,
      fields,
      truncated,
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
  Rows and metadata in structuredContent; text is a one-line summary.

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

        const output = buildQueryDataResponse(rows, fields, result.truncated);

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

