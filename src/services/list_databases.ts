import { query } from '../db.js';

export async function listDatabases(database?: string): Promise<{
  databases: string[];
}> {
  const result = await query(
    'SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname',
    undefined,
    database,
  );
  return { databases: result.rows.map((r) => r.datname as string) };
}
