import { queryLimited } from '../db.js';
import { STRUCTURED_CHARACTER_LIMIT } from '../constants.js';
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

function fitsCharacterLimit(fields: string[], rows: Record<string, unknown>[]): boolean {
  return JSON.stringify({ rows, count: rows.length, fields }).length <= STRUCTURED_CHARACTER_LIMIT;
}

function capCells(
  row: Record<string, unknown>,
  fields: string[],
  maxChars: number,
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
  rowLimitTruncated: boolean,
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

export async function queryData(
  sql: string,
  params: unknown[] | undefined,
  limit: number,
  database?: string,
): Promise<QueryDataResponse> {
  const validation = checkReadOnlySql(sql);
  if (!validation.valid) {
    throw new Error(validation.reason);
  }

  const result = await queryLimited(sql, params, limit, database);
  const fields = result.fields.map((f) => f.name);
  const rows = result.rows;

  if (rows.length === 0) {
    return {
      text: 'Query returned 0 rows.',
      structuredContent: { rows: [], count: 0, fields, truncated: false },
    };
  }

  return buildQueryDataResponse(rows, fields, result.truncated);
}
