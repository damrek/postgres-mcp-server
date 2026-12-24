export type ErrorCategory =
  | 'validation'
  | 'connection'
  | 'timeout'
  | 'query'
  | 'permission'
  | 'internal';

export interface McpErrorOptions {
  code: string;
  message: string;
  category: ErrorCategory;
  retryable: boolean;
  cause?: unknown;
}

/**
 * Standardized error carried through the MCP layer. Every tool error is
 * normalized to this shape so consumers (and structuredContent) get a stable
 * code, category, and retryable signal instead of ad-hoc message strings.
 */
export class McpError extends Error {
  readonly code: string;
  readonly category: ErrorCategory;
  readonly retryable: boolean;
  readonly cause?: unknown;

  constructor(options: McpErrorOptions) {
    super(options.message);
    this.name = 'McpError';
    this.code = options.code;
    this.category = options.category;
    this.retryable = options.retryable;
    this.cause = options.cause;
  }
}

function errorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object') {
    const e = error as { code?: string; errno?: string };
    return e.code ?? e.errno;
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

// PostgreSQL SQL state / Node error codes we can classify reliably.
const CONNECTION_CODES = new Set(['08001', '08006', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND']);
const TIMEOUT_CODES = new Set(['57014']); // query_canceled (statement_timeout)
const PERMISSION_CODES = new Set(['28P01', '42501']); // invalid_password, insufficient_privilege

/**
 * Classifies any thrown value into an McpError. pg errors are mapped by SQL
 * state / errno; everything else degrades to internal. Non-retryable by default;
 * only connection failures and statement timeouts are retryable since read-only
 * queries are idempotent.
 */
export function classifyError(error: unknown): McpError {
  if (error instanceof McpError) return error;

  const code = errorCode(error);
  const message = errorMessage(error);

  if (code !== undefined && CONNECTION_CODES.has(code)) {
    return new McpError({
      code: 'pg_connection_failed',
      message: `Database connection failed: ${message}`,
      category: 'connection',
      retryable: true,
      cause: error,
    });
  }

  if (code !== undefined && TIMEOUT_CODES.has(code)) {
    return new McpError({
      code: 'pg_statement_timeout',
      message: `Statement timed out: ${message}`,
      category: 'timeout',
      retryable: true,
      cause: error,
    });
  }

  if (code !== undefined && PERMISSION_CODES.has(code)) {
    return new McpError({
      code: 'pg_permission_denied',
      message: `Permission denied: ${message}`,
      category: 'permission',
      retryable: false,
      cause: error,
    });
  }

  // SQL state class 42 (syntax/access errors) and 22P02 (invalid input text).
  if (code !== undefined && (code.startsWith('42') || code === '22P02')) {
    return new McpError({
      code: 'pg_query_error',
      message: `Query error: ${message}`,
      category: 'query',
      retryable: false,
      cause: error,
    });
  }

  return new McpError({
    code: 'internal_error',
    message: `Unexpected error: ${message}`,
    category: 'internal',
    retryable: false,
    cause: error,
  });
}

/** Factory for SQL-guard rejections: validation errors are never retryable. */
export function validationError(reason: string): McpError {
  return new McpError({
    code: 'query_rejected',
    message: `Query rejected: ${reason}`,
    category: 'validation',
    retryable: false,
  });
}
