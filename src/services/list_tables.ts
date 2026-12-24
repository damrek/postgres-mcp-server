import { query } from '../db.js';
import { resolveSchemaName } from '../catalog.js';

export async function listTables(
  schema: string,
  database?: string,
): Promise<{
  tables: string[];
  schema: string;
  database: string | undefined;
}> {
  const resolvedSchema = await resolveSchemaName(schema, database);
  if (!resolvedSchema) {
    throw new Error(`Schema '${schema}' does not exist.`);
  }

  const result = await query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name',
    [resolvedSchema],
    database,
  );
  return {
    tables: result.rows.map((r) => r.table_name as string),
    schema: resolvedSchema,
    database,
  };
}
