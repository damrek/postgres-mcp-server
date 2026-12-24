import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTER_LIMIT } from '../src/constants.js';
import { buildQueryDataResponse } from '../src/services/query_data.js';

function wideRows(count: number, chars: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) => ({ id: index, body: 'x'.repeat(chars) }));
}

test('returns every row with a consistent count when the payload fits', () => {
  const rows = [
    { id: 1, name: 'a' },
    { id: 2, name: 'b' },
  ];
  const output = buildQueryDataResponse(rows, ['id', 'name'], false);

  assert.equal(output.structuredContent.count, 2);
  assert.equal(output.structuredContent.rows.length, 2);
  assert.equal(output.structuredContent.truncated, false);
  assert.equal(output.text, 'Query returned 2 row(s).');
  assert.ok(output.text.length < 100);
});

test('reports row-limit truncation with count matching returned rows', () => {
  const output = buildQueryDataResponse([{ id: 1 }], ['id'], true);

  assert.equal(output.structuredContent.truncated, true);
  assert.equal(output.structuredContent.count, 1);
  assert.equal(output.text, 'Query returned 1 row(s) (truncated).');
});

test('drops rows until structuredContent fits the character limit', () => {
  const rows = wideRows(100, 1000);
  const output = buildQueryDataResponse(rows, ['id', 'body'], false);

  assert.ok(
    JSON.stringify(output.structuredContent).length <= CHARACTER_LIMIT,
    `payload length was ${JSON.stringify(output.structuredContent).length}`,
  );
  assert.ok(output.structuredContent.rows.length > 0);
  assert.ok(output.structuredContent.rows.length < rows.length);
  assert.equal(output.structuredContent.count, output.structuredContent.rows.length);
  assert.equal(output.structuredContent.truncated, true);
  assert.match(output.text, /showing \d+ \(truncated\)/);
  assert.ok(output.text.length < 100);
});

test('caps cells of a single oversized row so structuredContent fits', () => {
  const output = buildQueryDataResponse(
    [{ id: 1, body: 'x'.repeat(50000) }],
    ['id', 'body'],
    false,
  );

  assert.ok(
    JSON.stringify(output.structuredContent).length <= CHARACTER_LIMIT,
    `payload length was ${JSON.stringify(output.structuredContent).length}`,
  );
  assert.equal(output.structuredContent.rows.length, 1);
  assert.equal(output.structuredContent.count, 1);
  assert.equal(output.structuredContent.truncated, true);
  assert.ok(String(output.structuredContent.rows[0]?.body).length < 50000);
  assert.ok(output.text.length < 100);
});
