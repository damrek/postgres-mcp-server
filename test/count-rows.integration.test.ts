import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { closeAll } from '../src/db.js';
import { registerCountRows } from '../src/tools/count_rows.js';
import { adminClient, configureTestDb, integrationEnabled } from './test-db.js';

configureTestDb();
const integrationTest = integrationEnabled ? test : test.skip;

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

interface ToolClient {
  client: Client;
  close: () => Promise<void>;
}

async function connectToolClient(): Promise<ToolClient> {
  const server = new McpServer({ name: 'phase4-count-test', version: '0.0.0' });
  registerCountRows(server);

  const client = new Client({ name: 'phase4-count-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);

  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function textOf(result: ToolResult): string {
  const blocks = result.content;
  if (!Array.isArray(blocks)) {
    assert.fail('expected content blocks');
  }
  const block = blocks[0] as { type?: unknown; text?: unknown } | undefined;
  if (!block || block.type !== 'text' || typeof block.text !== 'string') {
    assert.fail('expected a text content block');
  }
  return block.text;
}

interface CountContent {
  table: string;
  schema: string;
  count: number;
  estimated: boolean;
  where_clause: string | null;
}

integrationTest('postgres_count_rows supports exact and estimated counts', async () => {
  const admin = adminClient();
  await admin.connect();
  const tools = await connectToolClient();
  const originalUser = process.env.DB_USER;
  const originalPassword = process.env.DB_PASSWORD;

  try {
    await admin.query('DROP SCHEMA IF EXISTS phase4_count_schema CASCADE');
    await admin.query('DROP TABLE IF EXISTS phase4_count_probe, phase4_count_unanalyzed CASCADE');
    await admin.query('DROP TABLE IF EXISTS "order" CASCADE');
    await admin.query('CREATE TABLE phase4_count_probe (id int PRIMARY KEY, status text)');
    await admin.query(
      "INSERT INTO phase4_count_probe (id, status) VALUES (1, 'active'), (2, 'active'), (3, 'inactive')",
    );
    await admin.query('ANALYZE phase4_count_probe');

    const exact = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe' },
    });
    assert.notEqual(exact.isError, true);
    assert.deepEqual(exact.structuredContent, {
      table: 'phase4_count_probe',
      schema: 'public',
      count: 3,
      estimated: false,
      where_clause: null,
    });
    assert.equal(textOf(exact), "Table 'public.phase4_count_probe' has 3 row(s).");

    const filtered = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe', where_clause: "status = 'active'" },
    });
    const filteredContent = filtered.structuredContent as CountContent | undefined;
    assert.equal(filteredContent?.count, 2);
    assert.equal(filteredContent?.estimated, false);
    assert.equal(filteredContent?.where_clause, "status = 'active'");

    const estimate = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe', exact: false },
    });
    assert.notEqual(estimate.isError, true);
    assert.deepEqual(estimate.structuredContent, {
      table: 'phase4_count_probe',
      schema: 'public',
      count: 3,
      estimated: true,
      where_clause: null,
    });
    assert.equal(textOf(estimate), "Table 'public.phase4_count_probe' has ~3 row(s) (estimate).");

    await admin.query('CREATE SCHEMA phase4_count_schema');
    await admin.query('CREATE TABLE phase4_count_schema.phase4_count_probe (id int)');
    await admin.query('INSERT INTO phase4_count_schema.phase4_count_probe (id) VALUES (1), (2)');
    await admin.query('ANALYZE phase4_count_schema.phase4_count_probe');

    const qualified = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_schema.phase4_count_probe', exact: false },
    });
    const qualifiedContent = qualified.structuredContent as CountContent | undefined;
    assert.equal(qualifiedContent?.schema, 'phase4_count_schema');
    assert.equal(qualifiedContent?.table, 'phase4_count_probe');
    assert.equal(qualifiedContent?.count, 2);
    assert.equal(
      textOf(qualified),
      "Table 'phase4_count_schema.phase4_count_probe' has ~2 row(s) (estimate).",
    );

    // Unqualified names resolve through the connected role's search_path.
    await admin.query('DROP ROLE IF EXISTS phase4_count_reader');
    await admin.query("CREATE ROLE phase4_count_reader LOGIN PASSWORD 'phase4_count_password'");
    await admin.query('GRANT USAGE ON SCHEMA phase4_count_schema TO phase4_count_reader');
    await admin.query(
      'GRANT SELECT ON phase4_count_schema.phase4_count_probe TO phase4_count_reader',
    );
    await admin.query(
      'ALTER ROLE phase4_count_reader SET search_path TO phase4_count_schema, public',
    );
    process.env.DB_USER = 'phase4_count_reader';
    process.env.DB_PASSWORD = 'phase4_count_password';
    await closeAll();

    const searchPathExact = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe' },
    });
    assert.notEqual(searchPathExact.isError, true);
    assert.deepEqual(searchPathExact.structuredContent, {
      table: 'phase4_count_probe',
      schema: 'phase4_count_schema',
      count: 2,
      estimated: false,
      where_clause: null,
    });
    assert.equal(
      textOf(searchPathExact),
      "Table 'phase4_count_schema.phase4_count_probe' has 2 row(s).",
    );

    const searchPathEstimate = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe', exact: false },
    });
    assert.notEqual(searchPathEstimate.isError, true);
    assert.deepEqual(searchPathEstimate.structuredContent, {
      table: 'phase4_count_probe',
      schema: 'phase4_count_schema',
      count: 2,
      estimated: true,
      where_clause: null,
    });
    assert.equal(
      textOf(searchPathEstimate),
      "Table 'phase4_count_schema.phase4_count_probe' has ~2 row(s) (estimate).",
    );

    process.env.DB_USER = originalUser;
    process.env.DB_PASSWORD = originalPassword;
    await closeAll();

    const unsupported = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe', exact: false, where_clause: 'id > 0' },
    });
    assert.equal(unsupported.isError, true);
    assert.equal(textOf(unsupported), 'Error: exact=false does not support where_clause.');

    const emptyWhere = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe', exact: false, where_clause: '' },
    });
    assert.equal(emptyWhere.isError, true);
    assert.equal(textOf(emptyWhere), 'Error: exact=false does not support where_clause.');

    const emptyExactWhere = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_probe', exact: true, where_clause: '' },
    });
    assert.equal(emptyExactWhere.isError, true);
    assert.equal(textOf(emptyExactWhere), 'Error: WHERE clause is empty.');

    const uppercase = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'PHASE4_COUNT_PROBE', exact: false },
    });
    const uppercaseContent = uppercase.structuredContent as CountContent | undefined;
    assert.notEqual(uppercase.isError, true);
    assert.equal(uppercaseContent?.count, 3);
    assert.equal(uppercaseContent?.table, 'phase4_count_probe');
    assert.equal(uppercaseContent?.schema, 'public');

    // Reserved-word table names must work in the exact path (quoted interpolation).
    await admin.query('CREATE TABLE "order" (id int PRIMARY KEY)');
    await admin.query('INSERT INTO "order" (id) VALUES (1), (2)');
    const reserved = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'order' },
    });
    assert.notEqual(reserved.isError, true);
    assert.deepEqual(reserved.structuredContent, {
      table: 'order',
      schema: 'public',
      count: 2,
      estimated: false,
      where_clause: null,
    });
    assert.equal(textOf(reserved), "Table 'public.order' has 2 row(s).");

    const reservedQualified = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'public.order' },
    });
    const reservedQualifiedContent = reservedQualified.structuredContent as
      | CountContent
      | undefined;
    assert.equal(reservedQualifiedContent?.count, 2);
    assert.equal(reservedQualifiedContent?.table, 'order');
    assert.equal(reservedQualifiedContent?.schema, 'public');

    const missing = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_missing_probe', exact: false },
    });
    assert.equal(missing.isError, true);
    assert.equal(textOf(missing), "Error: Table 'public.phase4_missing_probe' not found.");

    await admin.query('CREATE TABLE phase4_count_unanalyzed (id int)');
    const negative = await tools.client.callTool({
      name: 'postgres_count_rows',
      arguments: { table_name: 'phase4_count_unanalyzed', exact: false },
    });
    assert.equal(negative.isError, true);
    assert.equal(
      textOf(negative),
      "Row count estimate is not available for 'public.phase4_count_unanalyzed'. Run ANALYZE and retry.",
    );
  } finally {
    process.env.DB_USER = originalUser;
    process.env.DB_PASSWORD = originalPassword;
    await closeAll().catch(() => undefined);
    await admin.query('DROP SCHEMA IF EXISTS phase4_count_schema CASCADE');
    await admin.query('DROP TABLE IF EXISTS phase4_count_probe, phase4_count_unanalyzed CASCADE');
    await admin.query('DROP TABLE IF EXISTS "order" CASCADE');
    await admin.query('DROP ROLE IF EXISTS phase4_count_reader');
    await admin.end();
    await tools.close();
    await closeAll();
  }
});
