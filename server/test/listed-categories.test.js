import test from 'node:test';
import assert from 'node:assert/strict';
import { descriptionPreview, splitCatalog } from '../../client/src/features/listed-categories/catalog.js';

test('only zero-quantity Haircut listings move out of inventory', () => {
  const service = { name: 'Fade', stock_quantity: 0 };
  const product = { name: 'Shampoo', stock_quantity: 3 };
  const items = [service, product];
  assert.deepEqual(splitCatalog(' Haircut ', items), { listed: [service], inventory: [product] });
  assert.deepEqual(splitCatalog('Groceries', items), { listed: [], inventory: items });
  assert.deepEqual(splitCatalog('HAIRCUT', [service]), { listed: [service], inventory: [] });
  assert.deepEqual(splitCatalog('Haircut', []), { listed: [], inventory: [] });
});

test('category previews handle missing, short and multiline descriptions', () => {
  assert.equal(descriptionPreview(null), '');
  assert.equal(descriptionPreview('  Wash and trim. '), 'Wash and trim.');
  assert.equal(descriptionPreview('A wash and a cut\nwith a hot towel and beard trim included.'),
    'A wash and a cut with a hot towel and beard trim…');
});
