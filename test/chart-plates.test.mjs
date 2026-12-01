import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const url = new URL('../tools/make-thumbs.mjs', import.meta.url);
const coastline = [[[-4.71, 53.30], [-4.7, 53.32], [-4.69, 53.31]]];
const slot = {
  item_id: 'l006', title: 'South Stack Lighthouse',
  spec: { country: 'GB', anchor: [-4.7, 53.31] },
  detail: { tier: 'standard', preview: 'thumbs/slot-l006.svg' },
};
const record = {
  id: 'l006', name: slot.title, country: 'GB', latitude: 53.31, longitude: -4.7,
  first_lit: 1809, active: true, height_m: 28,
};

test('station and assignment plates use their coast, position and measured or requested data', async () => {
  assert.ok(existsSync(url), 'an offline chart engraver is required');
  const { renderPlate } = await import(url);
  const plate = renderPlate(slot, record, coastline);
  assert.equal(plate, renderPlate(slot, record, coastline));
  assert.ok(Buffer.byteLength(plate) < 20000);
  for (const text of ['1809', '28 m', '53.31° N', '4.70° W']) assert.ok(plate.includes(text), text);
  assert.notEqual(plate, renderPlate(slot, record, []));
  const ghost = renderPlate(slot, null, coastline);
  assert.match(ghost, /STANDARD/);
  assert.doesNotMatch(ghost, /1809|28 m/);
});

test('filling and reopening a slot always leaves the desk preview at its original URL', async () => {
  assert.ok(existsSync(url), 'an offline chart engraver is required');
  const { plateFiles } = await import(url);
  for (const preview of ['thumbs/l006.svg', 'thumbs/slot-l006.svg']) {
    const item = { ...slot, detail: { ...slot.detail, preview } };
    const open = plateFiles(item, null, coastline);
    const filled = plateFiles(item, record, coastline);
    assert.ok(open.has(preview));
    assert.ok(filled.has(preview));
    assert.ok(open.has('thumbs/slot-l006.svg'));
    assert.match(filled.get('thumbs/l006.svg'), /1809/);
  }
});

test('published assignments exclude filled stations and follow removals', async () => {
  const { openAssignments } = await import('../tools/registry/registry-format.mjs');
  assert.equal(typeof openAssignments, 'function', 'derive assignments from the verified registry');
  assert.deepEqual(openAssignments([slot], [record]), []);
  assert.deepEqual(openAssignments([slot], []), [{
    id: slot.item_id, name: slot.title, country: slot.spec.country, ...slot.detail,
  }]);
});
