import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { Client, type JSONRPCMessage, type Transport } from '@modelcontextprotocol/client';
import { McpServer, deserializeMessage, serializeMessage } from '@modelcontextprotocol/server';
import { StdioServerTransport, serveStdio } from '@modelcontextprotocol/server/stdio';
import { registerCountRows } from '../src/tools/count_rows.js';
import { registerDescribeTable } from '../src/tools/describe_table.js';
import { registerExplainQuery } from '../src/tools/explain_query.js';
import { registerListDatabases } from '../src/tools/list_databases.js';
import { registerListRelationships } from '../src/tools/list_relationships.js';
import { registerListTables } from '../src/tools/list_tables.js';
import { registerQueryData } from '../src/tools/query_data.js';

class LinkedStreamClientTransport implements Transport {
  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  private buffer = '';

  constructor(
    private readonly inbound: PassThrough,
    private readonly outbound: PassThrough,
  ) {}

  async start(): Promise<void> {
    this.outbound.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      let newline = this.buffer.indexOf('\n');
      while (newline !== -1) {
        const line = this.buffer.slice(0, newline).trim();
        this.buffer = this.buffer.slice(newline + 1);
        if (line.length > 0) {
          this.onmessage?.(deserializeMessage(line));
        }
        newline = this.buffer.indexOf('\n');
      }
    });
    this.outbound.on('end', () => this.onclose?.());
    this.outbound.on('error', (error: Error) => this.onerror?.(error));
  }

  async send(message: JSONRPCMessage): Promise<void> {
    this.inbound.write(serializeMessage(message));
  }

  async close(): Promise<void> {
    this.inbound.end();
    this.outbound.destroy();
    this.onclose?.();
  }
}

function buildServer(): McpServer {
  const server = new McpServer({ name: 'postgres-mcp-server-test', version: '1.0.0' });
  registerListDatabases(server);
  registerListTables(server);
  registerDescribeTable(server);
  registerQueryData(server);
  registerCountRows(server);
  registerListRelationships(server);
  registerExplainQuery(server);
  return server;
}

async function withServeStdioClient(
  eraOptions: ConstructorParameters<typeof Client>[1],
  run: (client: Client) => Promise<void>,
): Promise<void> {
  const inbound = new PassThrough();
  const outbound = new PassThrough();
  const handle = serveStdio(buildServer, {
    transport: new StdioServerTransport(inbound, outbound),
  });
  const client = new Client({ name: 'mcp-protocol-test', version: '0.0.0' }, eraOptions);
  const transport = new LinkedStreamClientTransport(inbound, outbound);

  try {
    await client.connect(transport);
    await run(client);
  } finally {
    await client.close();
    await handle.close();
    inbound.destroy();
    outbound.destroy();
  }
}

const ERAS = [
  { name: '2026-07-28', options: { versionNegotiation: { mode: { pin: '2026-07-28' } } } },
  { name: '2025 legacy', options: { versionNegotiation: { mode: 'legacy' as const } } },
] as const;

for (const era of ERAS) {
  test(`serveStdio advertises all tools and enforces read-only calls on ${era.name}`, async () => {
    await withServeStdioClient(era.options, async (client) => {
      const listed = await client.listTools();
      assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), [
        'postgres_count_rows',
        'postgres_describe_table',
        'postgres_explain_query',
        'postgres_list_databases',
        'postgres_list_relationships',
        'postgres_list_tables',
        'postgres_query_data',
      ]);

      for (const tool of listed.tools) {
        assert.equal(tool.inputSchema.type, 'object');
        assert.equal(tool.outputSchema?.type, 'object');
      }

      const result = await client.callTool({
        name: 'postgres_query_data',
        arguments: { sql: 'DELETE FROM users' },
      });
      assert.equal(result.isError, true);
      const error = (result.structuredContent as { error?: { message?: string } })?.error;
      assert.ok(error, 'structured error detail must be present');
      assert.match(error.message ?? '', /Only read-only statements are allowed/);
    });
  });
}
