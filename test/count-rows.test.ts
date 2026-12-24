import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTable } from '../src/services/count_rows.js';

test('resolveTable preserves search_path for unqualified names and quotes folded identifiers', () => {
  assert.deepEqual(resolveTable('users'), {
    schema: null,
    table: 'users',
    target: '"users"',
  });
  assert.deepEqual(resolveTable('public.users'), {
    schema: 'public',
    table: 'users',
    target: '"public"."users"',
  });
  assert.deepEqual(resolveTable('PHASE4_COUNT_PROBE'), {
    schema: null,
    table: 'phase4_count_probe',
    target: '"phase4_count_probe"',
  });
  assert.deepEqual(resolveTable('order'), {
    schema: null,
    table: 'order',
    target: '"order"',
  });
  assert.deepEqual(resolveTable('PUBLIC.Order'), {
    schema: 'public',
    table: 'order',
    target: '"public"."order"',
  });
});
