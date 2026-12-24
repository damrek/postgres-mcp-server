import { query } from '../db.js';
import { checkReadOnlySql } from '../sql-guard.js';

export interface ExplainQueryResult {
  plan: unknown;
  analyze: boolean;
}

export async function explainQuery(
  sql: string,
  analyze: boolean,
  database?: string,
): Promise<ExplainQueryResult> {
  const validation = checkReadOnlySql(`EXPLAIN ${sql}`);
  if (!validation.valid) {
    throw new Error(validation.reason);
  }

  const explainSql = analyze
    ? `EXPLAIN (FORMAT JSON, ANALYZE true, BUFFERS true) ${sql}`
    : `EXPLAIN (FORMAT JSON) ${sql}`;
  const result = await query(explainSql, undefined, database);

  if (result.rows.length === 0) {
    throw new Error('EXPLAIN returned no query plan.');
  }

  const plan: unknown = result.rows[0]?.['QUERY PLAN'];

  return { plan, analyze };
}
