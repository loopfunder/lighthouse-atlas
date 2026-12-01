import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { matchSlot, loadProject } from '../lib/common.mjs';
import { checkWithBase, loadSpec, readRecordFile } from '../lighthouse.mjs';
import { distanceMetres } from '../lib/geography.mjs';
import { sourceLink } from '../../../src/source-link.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const dir = new URL('../../../desk/items/', import.meta.url);
const file = (i) => `l${String(i).padStart(3, '0')}.json`;
const read = (name) => JSON.parse(readFileSync(new URL(name, dir)));
const run = (...args) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });

test('the deterministic generator reproduces every named item', () => {
  const result = run('tools/desk-check/make-items.mjs', '--check');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(readdirSync(dir).sort(), Array.from({ length: 33 }, (_, i) => file(i + 1)));
  const project = loadProject(fileURLToPath(new URL('../project.json', dir)));
  const counts = { 10: 0, 20: 0, 30: 0 };
  const titles = new Set();
  for (let i = 1; i <= 33; i++) {
    const item = read(file(i));
    assert.equal(matchSlot(project, item.slot_path)?.itemId, item.item_id);
    assert.equal(item.check_kind, 'auto');
    assert.ok(item.brief.includes(item.spec.name));
    assert.ok(item.acceptance.includes('The check does not open the sources'));
    assert.ok(item.references.every(sourceLink));
    const loaded = loadSpec(fileURLToPath(dir), item.item_id);
    assert.deepEqual(loaded, item.spec);
    assert.ok(!titles.has(loaded.name));
    titles.add(loaded.name);
    if (i > 3) counts[item.points]++;
  }
  assert.deepEqual(counts, { 10: 10, 20: 10, 30: 10 });
  for (const invalid of ['lights/l000.json', 'lights/l034.json', 'lights/index.json', 'lights/L004.json']) {
    assert.equal(matchSlot(project, invalid), null);
  }
});

test('all three packaged seeds pass against the same base and one another', () => {
  for (let i = 1; i <= 3; i++) {
    const item = read(file(i));
    const result = checkWithBase(readRecordFile(new URL(`../../../${item.slot_path}`, import.meta.url)), {
      itemId: item.item_id, skipId: item.item_id,
    });
    assert.equal(result.accepted, true, result.reason);
    assert.match(result.summary, new RegExp(`^${item.item_id} \\(.* from coast, 2 sources\\)$`));
  }
});

test('all 33 anchors fit the country and coast and cannot overlap another item’s copy zone', () => {
  for (let i = 1; i <= 33; i++) {
    const item = read(file(i));
    const { name, country, anchor: [longitude, latitude], min_sources } = item.spec;
    // Only the geography and shape are being proved here. Synthetic citations
    // enable the same validator to exercise every slot, including the gold tier.
    const sources = [item.references[0], 'https://evidence.atlas-fixture.org/document'];
    if (min_sources === 3) sources.push('https://archive.atlas-fixture.com/document');
    const candidate = { id: item.item_id, name, country, longitude, latitude,
      first_lit: 1900, height_m: 20, active: true, sources };
    const result = checkWithBase(JSON.stringify(candidate), { itemId: item.item_id, skipId: item.item_id });
    assert.equal(result.accepted, true, `${item.item_id}: ${result.reason}`);
    assert.ok(result.stats.coast_m + item.spec.max_anchor_m < 5000);
    for (let j = 1; j < i; j++) {
      const other = read(file(j));
      assert.ok(distanceMetres(item.spec.anchor, other.spec.anchor) >
        item.spec.max_anchor_m + other.spec.max_anchor_m + 200, `${item.item_id} vs ${other.item_id}`);
    }
  }
});
