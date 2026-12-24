import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyError, McpError, validationError } from '../src/errors.js';
import { err } from '../src/response.js';
import { withRetry } from '../src/db.js';

test('classifyError maps connection failures as retryable', () => {
  const original = Object.assign(new Error('connection refused'), { code: '08001' });
  const error = classifyError(original);

  assert.equal(error.code, 'pg_connection_failed');
  assert.equal(error.category, 'connection');
  assert.equal(error.retryable, true);
  assert.equal(error.cause, original);
  assert.match(error.message, /connection refused/);
});

test('classifyError maps ECONNREFUSED as retryable connection error', () => {
  const error = classifyError(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }));
  assert.equal(error.category, 'connection');
  assert.equal(error.retryable, true);
});

test('classifyError maps statement timeouts as retryable', () => {
  const original = Object.assign(new Error('canceling statement due to statement timeout'), {
    code: '57014',
  });
  const error = classifyError(original);

  assert.equal(error.code, 'pg_statement_timeout');
  assert.equal(error.category, 'timeout');
  assert.equal(error.retryable, true);
  assert.equal(error.cause, original);
});

test('classifyError maps permission errors as non-retryable', () => {
  for (const code of ['28P01', '42501']) {
    const error = classifyError(Object.assign(new Error('permission denied'), { code }));
    assert.equal(error.category, 'permission', code);
    assert.equal(error.retryable, false, code);
  }
});

test('classifyError maps SQL-state 42 query errors as non-retryable', () => {
  const error = classifyError(Object.assign(new Error('syntax error'), { code: '42P01' }));
  assert.equal(error.code, 'pg_query_error');
  assert.equal(error.category, 'query');
  assert.equal(error.retryable, false);
});

test('classifyError maps 22P02 invalid input as non-retryable query error', () => {
  const error = classifyError(Object.assign(new Error('invalid input'), { code: '22P02' }));
  assert.equal(error.category, 'query');
  assert.equal(error.retryable, false);
});

test('classifyError degrades unknown errors to internal', () => {
  const error = classifyError(new Error('something weird'));
  assert.equal(error.code, 'internal_error');
  assert.equal(error.category, 'internal');
  assert.equal(error.retryable, false);
});

test('classifyError passes McpError through unchanged', () => {
  const original = new McpError({
    code: 'pg_statement_timeout',
    message: 'timeout',
    category: 'timeout',
    retryable: true,
  });
  assert.equal(classifyError(original), original);
});

test('validationError produces a non-retryable validation error', () => {
  const error = validationError('Only read-only statements are allowed');
  assert.equal(error.code, 'query_rejected');
  assert.equal(error.category, 'validation');
  assert.equal(error.retryable, false);
  assert.equal(error.message, 'Query rejected: Only read-only statements are allowed');
});

test('err() emits structured error content for McpError', () => {
  const error = new McpError({
    code: 'pg_statement_timeout',
    message: 'statement timed out',
    category: 'timeout',
    retryable: true,
  });
  const result = err(error);

  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, 'statement timed out');
  assert.equal(result.structuredContent.error.code, 'pg_statement_timeout');
  assert.equal(result.structuredContent.error.message, 'statement timed out');
  assert.equal(result.structuredContent.error.category, 'timeout');
  assert.equal(result.structuredContent.error.retryable, true);
});

test('err() classifies plain thrown values', () => {
  const result = err(Object.assign(new Error('connection refused'), { code: '08001' }));

  assert.equal(result.isError, true);
  assert.equal(result.structuredContent.error.code, 'pg_connection_failed');
  assert.equal(result.structuredContent.error.category, 'connection');
  assert.equal(result.structuredContent.error.retryable, true);
  assert.match(result.content[0].text, /connection refused/);
});

test('withRetry retries transient failures then succeeds', async () => {
  const originalMax = process.env.DB_MAX_RETRIES;
  const originalDelay = process.env.DB_RETRY_BASE_DELAY_MS;
  process.env.DB_MAX_RETRIES = '2';
  process.env.DB_RETRY_BASE_DELAY_MS = '1';
  try {
    let attempts = 0;
    const result = await withRetry(async () => {
      attempts += 1;
      if (attempts < 3) {
        const e = new Error('connection failed') as Error & { code?: string };
        e.code = '08001';
        throw e;
      }
      return 'ok';
    });

    assert.equal(result, 'ok');
    assert.equal(attempts, 3);
  } finally {
    if (originalMax === undefined) delete process.env.DB_MAX_RETRIES;
    else process.env.DB_MAX_RETRIES = originalMax;
    if (originalDelay === undefined) delete process.env.DB_RETRY_BASE_DELAY_MS;
    else process.env.DB_RETRY_BASE_DELAY_MS = originalDelay;
  }
});

test('withRetry does not retry non-retryable errors', async () => {
  const originalMax = process.env.DB_MAX_RETRIES;
  const originalDelay = process.env.DB_RETRY_BASE_DELAY_MS;
  process.env.DB_MAX_RETRIES = '3';
  process.env.DB_RETRY_BASE_DELAY_MS = '1';
  try {
    let attempts = 0;
    await assert.rejects(
      withRetry(async () => {
        attempts += 1;
        throw new McpError({
          code: 'query_rejected',
          message: 'bad sql',
          category: 'validation',
          retryable: false,
        });
      }),
      /bad sql/,
    );

    assert.equal(attempts, 1);
  } finally {
    if (originalMax === undefined) delete process.env.DB_MAX_RETRIES;
    else process.env.DB_MAX_RETRIES = originalMax;
    if (originalDelay === undefined) delete process.env.DB_RETRY_BASE_DELAY_MS;
    else process.env.DB_RETRY_BASE_DELAY_MS = originalDelay;
  }
});

test('withRetry exhausts retries and throws the classified error', async () => {
  const originalMax = process.env.DB_MAX_RETRIES;
  const originalDelay = process.env.DB_RETRY_BASE_DELAY_MS;
  process.env.DB_MAX_RETRIES = '2';
  process.env.DB_RETRY_BASE_DELAY_MS = '1';
  try {
    let attempts = 0;
    await assert.rejects(
      withRetry(async () => {
        attempts += 1;
        const e = new Error('canceling statement') as Error & { code?: string };
        e.code = '57014';
        throw e;
      }),
      (err) =>
        err instanceof McpError &&
        err.code === 'pg_statement_timeout' &&
        err.category === 'timeout' &&
        err.retryable === true,
    );

    assert.equal(attempts, 3);
  } finally {
    if (originalMax === undefined) delete process.env.DB_MAX_RETRIES;
    else process.env.DB_MAX_RETRIES = originalMax;
    if (originalDelay === undefined) delete process.env.DB_RETRY_BASE_DELAY_MS;
    else process.env.DB_RETRY_BASE_DELAY_MS = originalDelay;
  }
});

test('withRetry with zero retries runs a single attempt', async () => {
  const originalMax = process.env.DB_MAX_RETRIES;
  const originalDelay = process.env.DB_RETRY_BASE_DELAY_MS;
  process.env.DB_MAX_RETRIES = '0';
  process.env.DB_RETRY_BASE_DELAY_MS = '1';
  try {
    let attempts = 0;
    await assert.rejects(
      withRetry(async () => {
        attempts += 1;
        const e = new Error('refused') as Error & { code?: string };
        e.code = '08001';
        throw e;
      }),
      /refused/,
    );

    assert.equal(attempts, 1);
  } finally {
    if (originalMax === undefined) delete process.env.DB_MAX_RETRIES;
    else process.env.DB_MAX_RETRIES = originalMax;
    if (originalDelay === undefined) delete process.env.DB_RETRY_BASE_DELAY_MS;
    else process.env.DB_RETRY_BASE_DELAY_MS = originalDelay;
  }
});
