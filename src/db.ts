import pg from 'pg';
import Cursor from 'pg-cursor';
import {
  DEFAULT_CONNECT_TIMEOUT_MS,
  DEFAULT_DB_HOST,
  DEFAULT_DB_PORT,
  DEFAULT_DB_USER,
  DEFAULT_MAX_RETRIES,
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_STATEMENT_TIMEOUT_MS,
  MAX_POOL_CONNECTIONS,
  MAX_POOLS,
  QUERY_TIMEOUT_MARGIN_MS,
  ROLE_CHECK_TTL_MS,
  STRUCTURED_CHARACTER_LIMIT,
} from './constants.js';
import { checkReadOnlySql } from './sql-guard.js';
import { classifyError, validationError } from './errors.js';

const { Pool } = pg;

export interface PoolConfig {
  host: string;
  port: number;
  user: string;
  password?: string;
  database?: string;
  max: number;
  application_name: string;
  statement_timeout: number;
  connectionTimeoutMillis: number;
  options: string;
}

function positiveInteger(value: string | undefined, fallback: number, max?: number): number {
  const trimmed = value?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  if (max !== undefined && parsed > max) {
    return fallback;
  }
  return parsed;
}

export function statementTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  return positiveInteger(env.DB_STATEMENT_TIMEOUT, DEFAULT_STATEMENT_TIMEOUT_MS);
}

export function buildPoolConfig(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const config: PoolConfig = {
    host: env.DB_HOST || DEFAULT_DB_HOST,
    port: positiveInteger(env.DB_PORT, DEFAULT_DB_PORT, 65535),
    user: env.DB_USER || DEFAULT_DB_USER,
    max: MAX_POOL_CONNECTIONS,
    application_name: 'postgres-mcp-server',
    statement_timeout: statementTimeoutMs(env),
    connectionTimeoutMillis: positiveInteger(env.DB_CONNECT_TIMEOUT, DEFAULT_CONNECT_TIMEOUT_MS),
    options: '-c default_transaction_read_only=on',
  };

  if (env.DB_PASSWORD) {
    config.password = env.DB_PASSWORD;
  }
  if (env.DB_NAME) {
    config.database = env.DB_NAME;
  }

  return config;
}

const pools = new Map<string, pg.Pool>();
// Policy-scoped pool keys mapped to the last successful role privilege check
// timestamp. Including the privileged-role policy ensures a change to
// DB_ALLOW_PRIVILEGED_ROLE invalidates a cached check within ROLE_CHECK_TTL_MS.
const checkedPools = new Map<string, number>();
// Policy-scoped pool keys already warned about an allowed privileged role.
const warnedPools = new Set<string>();
// In-flight role checks, so concurrent queries on one pool share a single
// check (and a single warning) instead of racing the checked cache.
const pendingRoleChecks = new Map<string, Promise<void>>();

/**
 * Cache key for a per-database pool. Explicit names are prefixed so a real
 * database literally named "__default__" cannot collide with the pool used
 * when no database is configured at all.
 */
export function poolKeyFor(
  database?: string,
  envDatabase: string | undefined = process.env.DB_NAME,
): string {
  const dbName = database || envDatabase;
  return dbName ? `db:${dbName}` : '__default__';
}

function getPoolForDatabase(database?: string): { pool: pg.Pool; key: string } {
  const key = poolKeyFor(database);

  let pool = pools.get(key);
  if (!pool) {
    if (pools.size >= MAX_POOLS) {
      throw new Error(
        `Too many distinct databases in this session (max ${MAX_POOLS}). ` +
          'Close or restart the server to query a different database.',
      );
    }
    const config = buildPoolConfig();
    if (database) {
      config.database = database;
    }
    pool = new Pool(config);
    pool.on('error', (error) => {
      console.error(`Unexpected PostgreSQL client error (${key}):`, error.message);
    });
    pools.set(key, pool);
  }

  return { pool, key };
}

export function getPool(database?: string): pg.Pool {
  return getPoolForDatabase(database).pool;
}

// Built-in roles that grant capabilities beyond reading tables (server files,
// backend signals, program execution, reading all data/settings). A role that
// is a superuser or a member of any of these can escape the read-only intent
// through callable functions, so queries through such roles are denied by
// default (see assertNonPrivilegedRole).
export const PRIVILEGED_ROLE_NAMES: readonly string[] = [
  'pg_read_server_files',
  'pg_write_server_files',
  'pg_execute_server_program',
  'pg_signal_backend',
  'pg_read_all_data',
  'pg_write_all_data',
  'pg_read_all_settings',
  'pg_read_all_stats',
];

// Membership is resolved transitively: a login role granted an intermediate
// inheriting role that itself holds a sensitive role is a member of the
// sensitive role. UNION (not UNION ALL) keeps the recursion finite even if
// the membership graph contains a cycle. This intentionally over-denies
// grants made WITH INHERIT FALSE, which is the safe direction here.
const PRIVILEGED_ROLE_NAMES_SQL = PRIVILEGED_ROLE_NAMES.map((name) => `'${name}'`).join(', ');

export const ROLE_PRIVILEGE_SQL = `
  SELECT current_user::text AS role,
    EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper
    )
    OR current_user::text IN (${PRIVILEGED_ROLE_NAMES_SQL})
    OR EXISTS (
      WITH RECURSIVE inherited(roleid) AS (
        SELECT membership.roleid
          FROM pg_auth_members membership
          JOIN pg_roles member ON member.oid = membership.member
         WHERE member.rolname = current_user
        UNION
        SELECT membership.roleid
          FROM pg_auth_members membership
          JOIN inherited ON inherited.roleid = membership.member
      )
      SELECT 1
        FROM inherited
        JOIN pg_roles granted ON granted.oid = inherited.roleid
       WHERE granted.rolname IN (${PRIVILEGED_ROLE_NAMES_SQL})
    ) AS privileged`;

export function allowPrivilegedRole(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.DB_ALLOW_PRIVILEGED_ROLE?.trim().toLowerCase();
  return value === 'true' || value === '1';
}

export interface RolePrivilegeInfo {
  role: string;
  privileged: boolean;
}

export function assertNonPrivilegedRole(
  info: RolePrivilegeInfo,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (info.privileged && !allowPrivilegedRole(env)) {
    throw new Error(
      `Refusing to run queries as privileged PostgreSQL role '${info.role}': ` +
        'superusers and members of sensitive built-in roles can escape read-only ' +
        'access through callable functions. Connect with a dedicated read-only ' +
        'role, or set DB_ALLOW_PRIVILEGED_ROLE=true only for a disposable local database.',
    );
  }
}

export interface RoleCheckClient {
  query(sql: string): Promise<{ rows: unknown[] }>;
}

export interface RoleCheckOptions {
  now?: () => number;
}

function roleCheckCacheKey(poolKey: string): string {
  return `${poolKey}|${allowPrivilegedRole() ? 'privileged-allowed' : 'privileged-denied'}`;
}

export async function ensureRoleAllowed(
  client: RoleCheckClient,
  poolKey: string,
  options: RoleCheckOptions = {},
): Promise<void> {
  const now = options.now ?? Date.now;
  const cacheKey = roleCheckCacheKey(poolKey);
  const checkedAt = checkedPools.get(cacheKey);
  if (checkedAt !== undefined && now() - checkedAt < ROLE_CHECK_TTL_MS) {
    return;
  }

  const pending = pendingRoleChecks.get(cacheKey);
  if (pending) {
    return pending;
  }

  const check = (async (): Promise<void> => {
    try {
      const result = await client.query(ROLE_PRIVILEGE_SQL);
      const row = result.rows[0] as { role?: unknown; privileged?: unknown } | undefined;
      const info: RolePrivilegeInfo = {
        role: typeof row?.role === 'string' ? row.role : '',
        privileged: row?.privileged === true,
      };

      assertNonPrivilegedRole(info);
      checkedPools.set(cacheKey, now());

      if (info.privileged && !warnedPools.has(cacheKey)) {
        warnedPools.add(cacheKey);
        console.error(
          `Warning: PostgreSQL role '${info.role}' is privileged and is allowed only ` +
            'because DB_ALLOW_PRIVILEGED_ROLE=true. Use a dedicated read-only role elsewhere.',
        );
      }
    } catch (error) {
      checkedPools.delete(cacheKey);
      throw error;
    }
  })();

  pendingRoleChecks.set(cacheKey, check);
  try {
    await check;
  } finally {
    pendingRoleChecks.delete(cacheKey);
  }
}

export interface QueryResult {
  rows: pg.QueryResultRow[];
  rowCount: number | null;
  fields: pg.FieldDef[];
}

export interface LimitedQueryResult extends QueryResult {
  truncated: boolean;
}

function readCursor(
  cursor: Cursor,
  count: number,
): Promise<{ rows: pg.QueryResultRow[]; fields: pg.FieldDef[] }> {
  return new Promise((resolve, reject) => {
    cursor.read(count, (error, rows, result) => {
      if (error) {
        reject(error);
        return;
      }
      resolve({ rows, fields: result.fields });
    });
  });
}

const CURSOR_READ_CHUNK = 25;

/**
 * Reads at most `limit + 1` rows from the cursor in chunks, stopping early
 * once the retained rows exceed `characterBudget` (measured as serialized
 * row length plus the structuredContent wrapper overhead). The first row is
 * always retained, even when it alone exceeds the budget, so downstream
 * cell-capping can trim it. `truncated` is true when rows were omitted for
 * either the row limit or the character budget.
 */
export async function readCursorLimited(
  cursor: Cursor,
  limit: number,
  characterBudget: number,
): Promise<{ rows: pg.QueryResultRow[]; fields: pg.FieldDef[]; truncated: boolean }> {
  const rows: pg.QueryResultRow[] = [];
  let fields: pg.FieldDef[] = [];
  let size = 0;
  let effectiveBudget = characterBudget;
  let overheadCounted = false;
  let truncatedBySize = false;

  while (rows.length <= limit) {
    const requested = Math.min(CURSOR_READ_CHUNK, limit + 1 - rows.length);
    const batch = await readCursor(cursor, requested);

    if (!overheadCounted) {
      fields = batch.fields;
      const overhead = JSON.stringify({
        rows: [],
        count: 0,
        fields: fields.map((field) => field.name),
        truncated: false,
      }).length;
      effectiveBudget = Math.max(0, characterBudget - overhead);
      overheadCounted = true;
    }

    if (batch.rows.length === 0) {
      break;
    }

    const exhausted = batch.rows.length < requested;
    let stopped = false;
    for (const row of batch.rows) {
      const rowSize = JSON.stringify(row)?.length ?? 0;
      if (rows.length > 0 && size + rowSize > effectiveBudget) {
        truncatedBySize = true;
        stopped = true;
        break;
      }
      rows.push(row);
      size += rowSize;
      if (rows.length === limit + 1) {
        stopped = true;
        break;
      }
    }

    if (stopped || exhausted) {
      break;
    }
  }

  return { rows, fields, truncated: truncatedBySize || rows.length > limit };
}

/**
 * Retries an idempotent read-only operation for transient failures only
 * (connection failures, statement timeouts). Non-transient errors and exhausted
 * retries surface immediately. Defaults to zero retries so current behavior is
 * unchanged unless DB_MAX_RETRIES is opted into.
 */
export async function withRetry<T>(operation: () => Promise<T>): Promise<T> {
  const maxRetries = positiveInteger(process.env.DB_MAX_RETRIES, DEFAULT_MAX_RETRIES);
  if (maxRetries <= 0) {
    return operation();
  }

  const baseDelay = positiveInteger(
    process.env.DB_RETRY_BASE_DELAY_MS,
    DEFAULT_RETRY_BASE_DELAY_MS,
  );
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const mcperror = classifyError(error);
      if (!mcperror.retryable || attempt === maxRetries) {
        throw mcperror;
      }
      const delay = baseDelay * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export async function query(
  sql: string,
  params?: unknown[],
  database?: string,
): Promise<QueryResult> {
  return withRetry(async () => {
    const validation = checkReadOnlySql(sql);
    if (!validation.valid) {
      throw validationError(validation.reason);
    }

    const { pool, key } = getPoolForDatabase(database);
    const client = await pool.connect();

    try {
      await ensureRoleAllowed(client, key);
      await client.query('BEGIN TRANSACTION READ ONLY');
      try {
        const timedConfig = {
          text: sql,
          values: params,
          query_timeout: statementTimeoutMs() + QUERY_TIMEOUT_MARGIN_MS,
        } as pg.QueryConfig & { query_timeout: number };
        const result = await client.query(timedConfig);
        await client.query('COMMIT');
        return {
          rows: result.rows,
          rowCount: result.rowCount,
          fields: result.fields,
        };
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    } finally {
      client.release();
    }
  });
}

/**
 * Reads at most `limit + 1` rows with a server-side cursor, so the row limit is
 * enforced without rewriting the SQL. The extra row only detects truncation.
 * Reading also stops at `characterBudget`, so wide rows cannot accumulate
 * unboundedly in memory before the caller trims the payload.
 */
export async function queryLimited(
  sql: string,
  params: unknown[] | undefined,
  limit: number,
  database?: string,
  characterBudget: number = STRUCTURED_CHARACTER_LIMIT,
): Promise<LimitedQueryResult> {
  return withRetry(async () => {
    const validation = checkReadOnlySql(sql);
    if (!validation.valid) {
      throw validationError(validation.reason);
    }

    const { pool, key } = getPoolForDatabase(database);
    const client = await pool.connect();
    let cursor: Cursor | undefined;

    try {
      await ensureRoleAllowed(client, key);
      await client.query('BEGIN TRANSACTION READ ONLY');
      cursor = client.query(new Cursor(sql, params ?? []));
      const { rows, fields, truncated } = await readCursorLimited(cursor, limit, characterBudget);
      await cursor.close();
      await client.query('COMMIT');
      const limitedRows = truncated ? rows.slice(0, limit) : rows;

      return {
        rows: limitedRows,
        rowCount: limitedRows.length,
        fields,
        truncated,
      };
    } catch (error) {
      if (cursor) {
        await cursor.close().catch(() => undefined);
      }
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}

export async function closeAll(): Promise<void> {
  for (const pool of pools.values()) {
    await pool.end();
  }
  pools.clear();
  checkedPools.clear();
  warnedPools.clear();
  pendingRoleChecks.clear();
}
