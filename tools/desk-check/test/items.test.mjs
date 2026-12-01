import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { matchSlot, loadProject } from '../lib/common.mjs';
import { checkLighthouse, loadSpec } from '../lighthouse.mjs';
import { coastlineDistanceMetres, distanceMetres, insideCountry } from '../lib/geography.mjs';
import { sourceLink } from '../../../src/source-link.js';

const root = new URL('../../../', import.meta.url);
const dir = new URL('desk/items/', root);
const file = (i) => `l${String(i).padStart(3, '0')}.json`;
const read = (path) => JSON.parse(readFileSync(new URL(path, root)));
const items = readdirSync(dir).sort().map(name => read(`desk/items/${name}`));
const policy = read('desk/geography.json');
const coast = JSON.parse(gunzipSync(readFileSync(new URL('desk/coastline.json.gz', root))));

test('the deterministic generator reproduces all 33 named assignments', () => {
  const run = spawnSync(process.execPath, ['tools/desk-check/make-items.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.deepEqual(readdirSync(dir).sort(), Array.from({ length: 33 }, (_, i) => file(i + 1)));
  const project = loadProject(fileURLToPath(new URL('desk/project.json', root)));
  assert.equal(new Set(items.map(item => item.title)).size, 33);
  for (const item of items) {
    assert.equal(matchSlot(project, item.slot_path)?.itemId, item.item_id);
    assert.equal(item.check_kind, 'auto');
    assert.ok(item.brief.includes(item.spec.name));
    assert.ok(item.acceptance.includes('The check does not open the sources'));
    assert.ok(item.references.every(sourceLink));
    assert.deepEqual(loadSpec(fileURLToPath(dir), item.item_id), item.spec);
  }
  for (const invalid of ['lights/l000.json', 'lights/l034.json', 'lights/index.json', 'lights/L004.json']) {
    assert.equal(matchSlot(project, invalid), null);
  }
});

test('every atlas brief fits the strict desk detail schema and tier schedule', () => {
  const reserved = new Set(read('desk/kit.json').seedIds);
  const counts = { starter: 0, standard: 0, showcase: 0 };
  const points = { starter: 1, standard: 3, showcase: 6 };
  const summaries = new Set();
  for (const { item_id, detail, points: value, acceptance, brief, spec } of items) {
    assert.deepEqual(Object.keys(detail).sort(), ['effort', 'needs', 'preview', 'summary', 'tier']);
    assert.deepEqual(Object.keys(detail.effort).sort(), ['minutes', 'model', 'why']);
    assert.ok(Object.hasOwn(counts, detail.tier));
    assert.ok(detail.summary.length >= 20 && detail.summary.length <= 600);
    assert.ok(!summaries.has(detail.summary));
    summaries.add(detail.summary);
    assert.ok(Number.isInteger(detail.effort.minutes) && detail.effort.minutes >= 1 && detail.effort.minutes <= 600);
    assert.ok(['light', 'standard', 'heavy'].includes(detail.effort.model));
    assert.ok(detail.effort.why.length > 0 && detail.effort.why.length <= 200 && !/[\r\n]/.test(detail.effort.why));
    assert.match(detail.preview, new RegExp(`^thumbs/(?:slot-)?${item_id}\\.svg$`));
    assert.ok(detail.needs.length >= 1 && detail.needs.length <= 8);
    assert.ok(detail.needs.every(line => typeof line === 'string' && line.length > 0 && line.length <= 120 && !/[\r\n]/.test(line)));
    for (const text of [brief, acceptance]) {
      assert.ok(text.includes(detail.tier));
      assert.ok(text.includes(`${spec.quality.min_topics} topics`));
    }
    if (!reserved.has(item_id)) {
      counts[detail.tier]++;
      assert.equal(value, points[detail.tier]);
    }
  }
  assert.deepEqual(counts, { starter: 10, standard: 10, showcase: 10 });
});

test('the three teaching editions meet their full floors against each other', () => {
  const seeds = read('desk/kit.json').seedIds.map(id => read(`test/fixtures/seeds/${id}.json`));
  for (const record of seeds) {
    const { spec } = items.find(item => item.item_id === record.id);
    const result = checkLighthouse(JSON.stringify(record), { expectedId: record.id, spec, policy, coast,
      existing: seeds.filter(other => other.id !== record.id) });
    assert.ok(result.accepted, `${record.id}: ${result.reason}`);
  }
});

test('the whole reference circle fits the coast limit and clears every other slot', () => {
  for (const [i, { spec }] of items.entries()) {
    assert.ok(insideCountry(spec.anchor, policy.countries[spec.country]));
    assert.ok(coastlineDistanceMetres(spec.anchor, coast) + spec.max_anchor_m < 5000);
    for (const { spec: other } of items.slice(0, i)) {
      assert.ok(distanceMetres(spec.anchor, other.anchor) > spec.max_anchor_m + other.max_anchor_m + 200);
    }
  }
});
