import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the worked format example is the current Point Reyes teaching edition', () => {
  const example = read('docs/FORMAT.md').match(/```json\n([\s\S]+?)\n```/);
  assert.ok(example, 'include a complete JSON example');
  assert.deepEqual(JSON.parse(example[1]), JSON.parse(read('test/fixtures/seeds/l001.json')));
});

test('the three teaching editions demonstrate the full range of tiers', () => {
  const ids = JSON.parse(read('desk/kit.json')).seedIds;
  assert.deepEqual(ids.map(id => JSON.parse(read('desk/items/' + id + '.json')).detail?.tier),
    ['starter', 'standard', 'showcase']);
});
