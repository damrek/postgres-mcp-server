import { McpError } from '../errors.js';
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

export interface CountRowsResult {
  table: string;
  schema: string;
  count: number;
  estimated: boolean;
  where_clause: string | null;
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

export async function countRows(
  tableName: string,
  whereClause: string | undefined,
  exact: boolean,
  database?: string,
): Promise<CountRowsResult> {
  const tableValidation = checkTableName(tableName);
  if (!tableValidation.valid) {
    throw new McpError({
      code: 'query_rejected',
      message: `Error: ${tableValidation.reason}`,
      category: 'validation',
      retryable: false,
    });
  }

  if (!exact && whereClause !== undefined) {
    throw new McpError({
      code: 'query_rejected',
      message: 'Error: exact=false does not support where_clause.',
      category: 'validation',
      retryable: false,
    });
  }

  if (whereClause !== undefined) {
    const clauseValidation = checkWhereClause(whereClause);
    if (!clauseValidation.valid) {
      throw new McpError({
        code: 'query_rejected',
        message: `Error: ${clauseValidation.reason}`,
        category: 'validation',
        retryable: false,
      });
    }
  }

  const resolved = resolveTable(tableName);
  const { table } = resolved;
  const displaySchema = resolved.schema ?? PUBLIC_SCHEMA;

  if (!exact) {
    const estimateLookup = await query(
      `SELECT c.reltuples::bigint AS estimate, n.nspname AS schema
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.oid = to_regclass($1)
          AND c.relkind IN ('r', 'p')`,
      [resolved.target],
      database,
    );

    if (estimateLookup.rows.length === 0) {
      throw new McpError({
        code: 'pg_query_error',
        message: `Error: Table '${displaySchema}.${table}' not found.`,
        category: 'query',
        retryable: false,
      });
    }

    const estimate = Number(estimateLookup.rows[0].estimate);
    if (estimate < 0) {
      throw new McpError({
        code: 'pg_query_error',
        message: `Row count estimate is not available for '${displaySchema}.${table}'. Run ANALYZE and retry.`,
        category: 'query',
        retryable: false,
      });
    }

    const schema =
      resolved.schema ??
      (typeof estimateLookup.rows[0].schema === 'string'
        ? (estimateLookup.rows[0].schema as string)
        : PUBLIC_SCHEMA);

    return {
      table,
      schema,
      count: estimate,
      estimated: true,
      where_clause: null,
    };
  }

  const schema =
    resolved.schema ?? (await resolveVisibleSchema(resolved.target, database)) ?? PUBLIC_SCHEMA;
  const sql =
    whereClause !== undefined
      ? `SELECT COUNT(*) as count FROM ${resolved.target} WHERE ${whereClause}`
      : `SELECT COUNT(*) as count FROM ${resolved.target}`;

  const result = await query(sql, undefined, database);
  const count = Number(result.rows[0].count);

  return {
    table,
    schema,
    count,
    estimated: false,
    where_clause: whereClause ?? null,
  };
}
