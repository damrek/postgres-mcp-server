import { McpError } from '../errors.js';
import { query } from '../db.js';
import {
  foldUnquotedIdentifier,
  columnsQuery,
  constraintsQuery,
  indexesQuery,
  mapConstraints,
  mapIndexes,
  resolveSchemaName,
} from '../catalog.js';

export interface DescribeTableColumn {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
}

export interface DescribeTableConstraint {
  type: string;
  name: string;
  columns?: string[];
  check_clause?: string;
  definition?: string;
}

export interface DescribeTableIndex {
  name: string;
  definition: string;
}

export interface DescribeTableResult {
  table: string;
  schema: string;
  columns: DescribeTableColumn[];
  constraints: DescribeTableConstraint[];
  indexes: DescribeTableIndex[];
}

export async function describeTable(
  table: string,
  schema: string,
  database?: string,
): Promise<DescribeTableResult> {
  const resolvedSchema = await resolveSchemaName(schema, database);
  if (!resolvedSchema) {
    throw new McpError({
      code: 'pg_query_error',
      message: `Error: Schema '${schema}' does not exist.`,
      category: 'query',
      retryable: false,
    });
  }

  const foldedTable = foldUnquotedIdentifier(table);
  const columnLookup = columnsQuery(foldedTable, resolvedSchema);
  const constraintLookup = constraintsQuery(foldedTable, resolvedSchema);
  const indexLookup = indexesQuery(foldedTable, resolvedSchema);

  const [columnsResult, constraintsResult, indexesResult] = await Promise.all([
    query(columnLookup.sql, columnLookup.params, database),
    query(constraintLookup.sql, constraintLookup.params, database),
    query(indexLookup.sql, indexLookup.params, database),
  ]);

  if (columnsResult.rows.length === 0) {
    return {
      table: foldedTable,
      schema: resolvedSchema,
      columns: [],
      constraints: [],
      indexes: [],
    };
  }

  const columns: DescribeTableColumn[] = columnsResult.rows.map((r) => ({
    name: r.column_name as string,
    type: r.data_type as string,
    nullable: (r.is_nullable as string) === 'YES',
    default: r.column_default as string | null,
  }));

  const constraints = mapConstraints(constraintsResult.rows);
  const indexes = mapIndexes(indexesResult.rows);

  return { table: foldedTable, schema: resolvedSchema, columns, constraints, indexes };
}
