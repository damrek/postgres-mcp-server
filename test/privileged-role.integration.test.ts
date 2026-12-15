import assert from 'node:assert/strict';
import test from 'node:test';
import { ROLE_PRIVILEGE_SQL, closeAll, query } from '../src/db.js';
import { adminClient, configureTestDb, integrationEnabled } from './test-db.js';

configureTestDb();
const integrationTest = integrationEnabled ? test : test.skip;

// A login role that holds a sensitive built-in role only indirectly, through
// an intermediate inheriting role, must still be denied by default.
integrationTest('privileged membership through an intermediate role is denied', async () => {
  const admin = adminClient();
  await admin.connect();
  const originalUser = process.env.DB_USER;
  const originalPassword = process.env.DB_PASSWORD;
  const originalAllow = process.env.DB_ALLOW_PRIVILEGED_ROLE;

  try {
    await admin.query('DROP ROLE IF EXISTS probe_login_user');
    await admin.query('DROP ROLE IF EXISTS probe_mid_role');
    await admin.query('CREATE ROLE probe_mid_role');
    await admin.query('GRANT pg_read_all_data TO probe_mid_role');
    await admin.query("CREATE ROLE probe_login_user LOGIN PASSWORD 'probe_password'");
    await admin.query('GRANT probe_mid_role TO probe_login_user');

    // Fresh pool for the new user: pools are created from DB_* env at first use.
    await closeAll();
    process.env.DB_USER = 'probe_login_user';
    process.env.DB_PASSWORD = 'probe_password';
    delete process.env.DB_ALLOW_PRIVILEGED_ROLE;

    await assert.rejects(
      query('SELECT 1'),
      /Refusing to run queries as privileged PostgreSQL role 'probe_login_user'/,
    );
  } finally {
    process.env.DB_USER = originalUser;
    process.env.DB_PASSWORD = originalPassword;
    if (originalAllow === undefined) {
      delete process.env.DB_ALLOW_PRIVILEGED_ROLE;
    } else {
      process.env.DB_ALLOW_PRIVILEGED_ROLE = originalAllow;
    }
    await closeAll().catch(() => undefined);
    await admin.query('REVOKE pg_read_all_data FROM probe_mid_role').catch(() => undefined);
    await admin.query('REVOKE probe_mid_role FROM probe_login_user').catch(() => undefined);
    await admin.query('DROP ROLE IF EXISTS probe_login_user');
    await admin.query('DROP ROLE IF EXISTS probe_mid_role');
    await admin.end();
  }
});

// A session role can itself be one of the privileged built-in roles after
// ALTER ROLE ... LOGIN; the predicate must match current_user directly.
integrationTest('privilege query rejects a session role that is itself privileged', async () => {
  const admin = adminClient();
  await admin.connect();
  try {
    await admin.query('SET ROLE pg_read_all_data');
    const result = await admin.query(ROLE_PRIVILEGE_SQL);
    assert.equal(result.rows[0]?.role, 'pg_read_all_data');
    assert.equal(result.rows[0]?.privileged, true);
  } finally {
    await admin.query('RESET ROLE').catch(() => undefined);
    await admin.end();
  }
});
