import { query } from '../db.js';
import { mapRelationships, relationshipsQuery } from '../catalog.js';

export interface RelationshipRow {
  constraint_name: string;
  source_schema: string;
  source_table: string;
  source_column: string;
  target_schema: string;
  target_table: string;
  target_column: string;
}

export interface ListRelationshipsResult {
  relationships: RelationshipRow[];
  count: number;
  database: string | undefined;
}

export async function listRelationships(
  tableName: string | undefined,
  database?: string,
): Promise<ListRelationshipsResult> {
  const lookup = relationshipsQuery({ tableName });
  const result = await query(lookup.sql, lookup.params, database);
  const relationships = mapRelationships(result.rows);
  return {
    relationships,
    count: relationships.length,
    database,
  };
}
