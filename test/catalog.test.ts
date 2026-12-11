import assert from 'node:assert/strict';
import test from 'node:test';
import { foldUnquotedIdentifier, quoteIdentifier, relationshipsQuery } from '../src/catalog.js';

test('folds unquoted identifiers and preserves quoted ones', () => {
  assert.equal(foldUnquotedIdentifier('Orders'), 'orders');
  assert.equal(foldUnquotedIdentifier('orders'), 'orders');
  assert.equal(foldUnquotedIdentifier('"Orders"'), 'Orders');
  assert.equal(foldUnquotedIdentifier('"Odd""Name"'), 'Odd"Name');
});

test('quotes identifiers for safe interpolation, doubling embedded quotes', () => {
  assert.equal(quoteIdentifier('order'), '"order"');
  assert.equal(quoteIdentifier('Odd"Name'), '"Odd""Name"');
});

test('relationship filters use the same identifier rules', () => {
  assert.deepEqual(relationshipsQuery({ tableName: 'Orders' }).params, ['orders']);
  assert.deepEqual(relationshipsQuery({ tableName: 'sales.Orders' }).params, ['sales', 'orders']);
  assert.deepEqual(relationshipsQuery({ tableName: '"Sales"."Orders"' }).params, [
    'Sales',
    'Orders',
  ]);
});
