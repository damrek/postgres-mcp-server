import assert from 'node:assert/strict';
import test from 'node:test';
import type Cursor from 'pg-cursor';
import {
  PRIVILEGED_ROLE_NAMES,
  ROLE_PRIVILEGE_SQL,
  allowPrivilegedRole,
  assertNonPrivilegedRole,
  buildPoolConfig,
  closeAll,
  ensureRoleAllowed,
  getPool,
  poolKeyFor,
  query,
  readCursorLimited,
} from '../src/db.js';
import { MAX_POOLS, ROLE_CHECK_TTL_MS } from '../src/constants.js';

test('buildPoolConfig applies connection defaults', () => {
  const config = buildPoolConfig({});
  assert.equal(config.host, 'localhost');
  assert.equal(config.port, 5432);
  assert.equal(config.user, 'postgres');
  assert.equal(config.max, 5);
  assert.equal(config.application_name, 'postgres-mcp-server');
});

test('buildPoolConfig enforces read-only transactions on every connection', () => {
  const config = buildPoolConfig({});
  assert.match(config.options, /default_transaction_read_only=on/);
});

test('buildPoolConfig applies statement and connect timeouts', () => {
  const config = buildPoolConfig({});
  assert.equal(config.statement_timeout, 15000);
  assert.equal(config.connectionTimeoutMillis, 10000);
});

test('buildPoolConfig honors environment overrides', () => {
  const config = buildPoolConfig({
    DB_HOST: 'db.internal',
    DB_PORT: '6543',
    DB_USER: 'reader',
    DB_PASSWORD: 'secret',
    DB_NAME: 'analytics',
    DB_STATEMENT_TIMEOUT: '2500',
    DB_CONNECT_TIMEOUT: '3000',
  });
  assert.equal(config.host, 'db.internal');
  assert.equal(config.port, 6543);
  assert.equal(config.user, 'reader');
  assert.equal(config.password, 'secret');
  assert.equal(config.database, 'analytics');
  assert.equal(config.statement_timeout, 2500);
  assert.equal(config.connectionTimeoutMillis, 3000);
});

test('buildPoolConfig falls back to defaults for invalid values', () => {
  const config = buildPoolConfig({
    DB_PORT: 'not-a-port',
    DB_STATEMENT_TIMEOUT: '0',
    DB_CONNECT_TIMEOUT: '-5',
  });
  assert.equal(config.port, 5432);
  assert.equal(config.statement_timeout, 15000);
  assert.equal(config.connectionTimeoutMillis, 10000);
});

test('buildPoolConfig rejects unit-suffixed values and out-of-range ports', () => {
  const config = buildPoolConfig({
    DB_PORT: '99999',
    DB_STATEMENT_TIMEOUT: '15s',
    DB_CONNECT_TIMEOUT: '10s',
  });
  assert.equal(config.port, 5432);
  assert.equal(config.statement_timeout, 15000);
  assert.equal(config.connectionTimeoutMillis, 10000);
});

class FakeCursor {
  #position = 0;

  constructor(
    private readonly allRows: Record<string, unknown>[],
    private readonly fields: { name: string }[],
  ) {}

  read(
    count: number,
    callback: (error: Error | null, rows: Record<string, unknown>[], result: unknown) => void,
  ): void {
    const rows = this.allRows.slice(this.#position, this.#position + count);
    this.#position += rows.length;
    callback(null, rows, { fields: this.fields });
  }
}

function fakeCursor(rows: Record<string, unknown>[]): Cursor {
  return new FakeCursor(rows, [{ name: 'body' }]) as unknown as Cursor;
}

test('readCursorLimited stops at the character budget below the row limit', async () => {
  const rows = Array.from({ length: 10 }, () => ({ body: 'x'.repeat(100) }));
  const result = await readCursorLimited(fakeCursor(rows), 100, 300);

  assert.ok(result.rows.length >= 1 && result.rows.length < rows.length);
  assert.ok(JSON.stringify(result.rows).length <= 300);
  assert.equal(result.truncated, true);
  assert.deepEqual(
    result.fields.map((field) => field.name),
    ['body'],
  );
});

test('readCursorLimited retains a single oversized first row', async () => {
  const rows = [{ body: 'x'.repeat(5000) }, { body: 'small' }];
  const result = await readCursorLimited(fakeCursor(rows), 100, 100);

  assert.equal(result.rows.length, 1);
  assert.equal(result.truncated, true);
});

test('readCursorLimited retains rows exactly at the budget boundary', async () => {
  const overhead = JSON.stringify({
    rows: [],
    count: 0,
    fields: ['body'],
    truncated: false,
  }).length;
  const row = { body: 'x'.repeat(10) };
  const budget = overhead + JSON.stringify(row).length * 2;
  const result = await readCursorLimited(fakeCursor([row, row, row]), 100, budget);

  assert.equal(result.rows.length, 2);
  assert.equal(result.truncated, true);
});

test('readCursorLimited still detects row-limit truncation', async () => {
  const rows = Array.from({ length: 5 }, (_, index) => ({ body: String(index) }));
  const result = await readCursorLimited(fakeCursor(rows), 2, 100000);

  assert.equal(result.rows.length, 3);
  assert.equal(result.truncated, true);
});

test('poolKeyFor separates the default pool from an explicit "__default__" database', () => {
  assert.equal(poolKeyFor(undefined, undefined), '__default__');
  assert.equal(poolKeyFor('__default__', undefined), 'db:__default__');
  assert.notEqual(poolKeyFor('db:x', undefined), poolKeyFor('x', undefined));
  assert.equal(poolKeyFor('', 'postgres'), 'db:postgres');
  assert.equal(poolKeyFor(undefined, 'postgres'), 'db:postgres');
  assert.equal(poolKeyFor('postgres', 'postgres'), 'db:postgres');
  assert.equal(poolKeyFor('other', 'postgres'), 'db:other');
});

test('getPool refuses to exceed MAX_POOLS distinct databases', async () => {
  try {
    const created = new Set();
    for (let index = 0; index < MAX_POOLS; index += 1) {
      created.add(getPool(`cap-probe-${index}`));
    }
    assert.equal(created.size, MAX_POOLS);
    assert.throws(() => getPool('cap-probe-overflow'), /Too many distinct databases/);
  } finally {
    await closeAll();
  }
});

test('ROLE_PRIVILEGE_SQL covers every privileged role and checks the session role directly', () => {
  for (const role of PRIVILEGED_ROLE_NAMES) {
    assert.ok(ROLE_PRIVILEGE_SQL.includes(`'${role}'`), role);
  }
  assert.match(ROLE_PRIVILEGE_SQL, /current_user(?:::text)?\s+IN\s*\(/);
  assert.match(ROLE_PRIVILEGE_SQL, /WITH RECURSIVE/);
  assert.match(ROLE_PRIVILEGE_SQL, /\bUNION\b/i);
  assert.doesNotMatch(ROLE_PRIVILEGE_SQL, /UNION\s+ALL/i);
});

test('ensureRoleAllowed caches per pool until ROLE_CHECK_TTL_MS expires', async () => {
  await closeAll();
  let now = 1000;
  let calls = 0;
  const client = {
    query: async () => {
      calls += 1;
      return { rows: [{ role: 'reader', privileged: false }] };
    },
  };
  try {
    await ensureRoleAllowed(client, 'db:ttl', { now: () => now });
    assert.equal(calls, 1);
    now += ROLE_CHECK_TTL_MS - 1;
    await ensureRoleAllowed(client, 'db:ttl', { now: () => now });
    assert.equal(calls, 1);
    now += 1;
    await ensureRoleAllowed(client, 'db:ttl', { now: () => now });
    assert.equal(calls, 2);
  } finally {
    await closeAll();
  }
});

test('concurrent role checks share one query and one warning per pool', async () => {
  await closeAll();
  const originalAllow = process.env.DB_ALLOW_PRIVILEGED_ROLE;
  const originalError = console.error;
  const warnings: string[] = [];
  let now = 0;
  let calls = 0;
  let settle: ((value: { rows: unknown[] }) => void) | undefined;
  const client = {
    query: () => {
      calls += 1;
      return new Promise<{ rows: unknown[] }>((resolve) => {
        settle = resolve;
      });
    },
  };
  process.env.DB_ALLOW_PRIVILEGED_ROLE = 'true';
  console.error = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };
  try {
    const first = ensureRoleAllowed(client, 'db:concurrent', { now: () => now });
    const second = ensureRoleAllowed(client, 'db:concurrent', { now: () => now });
    assert.equal(calls, 1);
    assert.ok(settle);
    settle({ rows: [{ role: 'postgres', privileged: true }] });
    await Promise.all([first, second]);
    assert.equal(calls, 1);
    assert.equal(warnings.length, 1);

    now = ROLE_CHECK_TTL_MS + 1;
    const recheck = ensureRoleAllowed(client, 'db:concurrent', { now: () => now });
    assert.equal(calls, 2);
    assert.ok(settle);
    settle({ rows: [{ role: 'postgres', privileged: true }] });
    await recheck;
    assert.equal(warnings.length, 1);
  } finally {
    console.error = originalError;
    if (originalAllow === undefined) {
      delete process.env.DB_ALLOW_PRIVILEGED_ROLE;
    } else {
      process.env.DB_ALLOW_PRIVILEGED_ROLE = originalAllow;
    }
    await closeAll();
  }
});

test('role check re-runs when DB_ALLOW_PRIVILEGED_ROLE policy changes', async () => {
  await closeAll();
  const originalAllow = process.env.DB_ALLOW_PRIVILEGED_ROLE;
  const originalError = console.error;
  console.error = () => undefined;
  let now = 1000;
  let calls = 0;
  const client = {
    query: async () => {
      calls += 1;
      return { rows: [{ role: 'postgres', privileged: true }] };
    },
  };
  try {
    process.env.DB_ALLOW_PRIVILEGED_ROLE = 'true';
    await ensureRoleAllowed(client, 'db:policy', { now: () => now });
    assert.equal(calls, 1);

    delete process.env.DB_ALLOW_PRIVILEGED_ROLE;
    await assert.rejects(
      ensureRoleAllowed(client, 'db:policy', { now: () => now }),
      /Refusing to run queries as privileged PostgreSQL role 'postgres'/,
    );
    assert.equal(calls, 2);
  } finally {
    console.error = originalError;
    if (originalAllow === undefined) {
      delete process.env.DB_ALLOW_PRIVILEGED_ROLE;
    } else {
      process.env.DB_ALLOW_PRIVILEGED_ROLE = originalAllow;
    }
    await closeAll();
  }
});

test('failed role checks are not cached', async () => {
  await closeAll();
  let clock = 0;
  let calls = 0;
  let fail = true;
  const client = {
    query: async () => {
      calls += 1;
      if (fail) {
        throw new Error('role lookup failed');
      }
      return { rows: [{ role: 'reader', privileged: false }] };
    },
  };
  try {
    await assert.rejects(
      ensureRoleAllowed(client, 'db:fail', { now: () => clock }),
      /role lookup failed/,
    );
    assert.equal(calls, 1);
    fail = false;
    await ensureRoleAllowed(client, 'db:fail', { now: () => clock });
    assert.equal(calls, 2);

    calls = 0;
    clock = ROLE_CHECK_TTL_MS + 1;
    fail = true;
    await assert.rejects(
      ensureRoleAllowed(client, 'db:fail', { now: () => clock }),
      /role lookup failed/,
    );
    assert.equal(calls, 1);
    fail = false;
    await ensureRoleAllowed(client, 'db:fail', { now: () => clock });
    assert.equal(calls, 2);
  } finally {
    await closeAll();
  }
});

test('privileged roles are denied unless explicitly allowed', () => {
  assert.equal(allowPrivilegedRole({}), false);
  assert.equal(allowPrivilegedRole({ DB_ALLOW_PRIVILEGED_ROLE: 'true' }), true);
  assert.equal(allowPrivilegedRole({ DB_ALLOW_PRIVILEGED_ROLE: 'TRUE' }), true);
  assert.equal(allowPrivilegedRole({ DB_ALLOW_PRIVILEGED_ROLE: '1' }), true);
  assert.equal(allowPrivilegedRole({ DB_ALLOW_PRIVILEGED_ROLE: 'yes' }), false);

  assert.throws(
    () => assertNonPrivilegedRole({ role: 'postgres', privileged: true }, {}),
    /Refusing to run queries as privileged PostgreSQL role 'postgres'/,
  );
  assertNonPrivilegedRole(
    { role: 'postgres', privileged: true },
    { DB_ALLOW_PRIVILEGED_ROLE: 'true' },
  );
  assertNonPrivilegedRole({ role: 'mcp_reader', privileged: false }, {});
});

test('query() rejects non-read-only SQL before opening a connection', async () => {
  await assert.rejects(query('DELETE FROM users'), /Query rejected: Only read-only statements/);
  await assert.rejects(
    query('SELECT 1; DELETE FROM users'),
    /Query rejected: Only a single statement/,
  );
});
