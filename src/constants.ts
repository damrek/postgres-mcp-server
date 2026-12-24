export const CHARACTER_LIMIT = 25000;
// Keep a small margin below CHARACTER_LIMIT for the one-line summary and
// the structuredContent wrapper (field names, count, truncated flag).
export const STRUCTURED_CHARACTER_LIMIT = CHARACTER_LIMIT - 100;

export const DEFAULT_DB_HOST = 'localhost';
export const DEFAULT_DB_PORT = 5432;
export const DEFAULT_DB_USER = 'postgres';

export const MAX_POOL_CONNECTIONS = 5;
// Upper bound on distinct per-database pools cached in this process.
export const MAX_POOLS = 8;
// A pool's role privilege check is cached for at most this long; a query after
// the TTL revalidates the connected role's privileges.
export const ROLE_CHECK_TTL_MS = 60_000;
export const DEFAULT_STATEMENT_TIMEOUT_MS = 15000;
export const QUERY_TIMEOUT_MARGIN_MS = 5000;
export const DEFAULT_CONNECT_TIMEOUT_MS = 10000;
// Retries are off by default; opt in via DB_MAX_RETRIES / DB_RETRY_BASE_DELAY_MS.
// Read-only queries are idempotent, so retrying transient failures is safe.
export const DEFAULT_MAX_RETRIES = 0;
export const DEFAULT_RETRY_BASE_DELAY_MS = 500;
