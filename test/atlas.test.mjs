import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';

const viewPath = new URL('../src/atlas.js', import.meta.url);
const registryPath = new URL('../tools/registry/build-lights-index.mjs', import.meta.url);
const seed = {
  id: 'l001', name: 'Point Reyes Lighthouse', country: 'US', latitude: 37.9956, longitude: -123.0232,
  first_lit: 1870, height_m: 11.3, active: false,
  sources: ['https://www.nps.gov/places/point-reyes-lighthouse.htm', 'https://www.atlas-fixture.org/light'],
};
const response = (value) => ({ ok: true, json: async () => value });
const owner = '11+alice@users.noreply.github.com';

test('registry takes authors from adding commits and admits only safe records', async () => {
  assert.ok(existsSync(registryPath), 'the lighthouse registry must exist');
  const { buildLightsIndex, authorFrom, parseLog } = await import(registryPath);
  const sources = [seed.sources[0], 'javascript:alert(1)'];
  const input = [
    { file: 'l002.json', email: owner, text: JSON.stringify({ ...seed, id: 'l002', sources }) },
    { file: 'l001.json', email: owner, text: JSON.stringify(seed), message: 'Builder: ~untrusted' },
    { file: 'l003.json', email: '363262555+loopfunder-desk[bot]@users.noreply.github.com',
      text: JSON.stringify({ ...seed, id: 'l003' }), message: 'l003 (#1)\n\nBuilder: ~Carol' },
    { file: 'l005.json', email: owner, text: JSON.stringify(seed) },
  ];
  const { index, skipped } = buildLightsIndex(input);
  assert.equal(index.version, 1);
  assert.deepEqual(index.lights, [{ ...seed, author: 'alice' }, { ...seed, id: 'l003', author: '~carol' }]);
  assert.deepEqual(skipped.map(({ file }) => file), ['l002.json', 'l005.json']);
  assert.equal(authorFrom(parseLog(`${owner}\0Alice\0subject\x1e\n22+bob@users.noreply.github.com\0Bob\0older\x1e`)), 'alice');
  assert.equal(authorFrom({ name: 'Name with spaces' }), null);
});

test('atlas reads the relative generated index and retains every credited entry', async () => {
  assert.ok(existsSync(viewPath), 'the browser atlas module must exist');
  const { loadAtlas, selectedEntry } = await import(viewPath);
  const lights = [{ ...seed, author: 'alice' }, { ...seed, id: 'l033', author: '~bob' }];
  const result = await loadAtlas(async (url) => {
    assert.equal(url, './lights/index.json');
    return response({ version: 1, lights });
  });
  assert.deepEqual(result, { lights, fallback: false });
  assert.deepEqual(selectedEntry(lights, '#l033'), lights[1]);
  assert.deepEqual(selectedEntry(lights, ''), lights[0]);
  assert.deepEqual(selectedEntry(lights, '#bad'), lights[0]);
  assert.equal(selectedEntry([], '#l033'), null);
});

test('missing or unsafe generated index falls back to independent real seed files', async () => {
  assert.ok(existsSync(viewPath), 'the browser atlas module must exist');
  const { loadAtlas } = await import(viewPath);
  const urls = [];
  const result = await loadAtlas(async (url) => {
    urls.push(url);
    if (url === './lights/index.json') return response({ version: 1, lights: [
      { ...seed, author: 'alice', sources: ['javascript:alert(1)', seed.sources[1]] },
    ] });
    if (url === './lights/l001.json') return response(seed);
    return { ok: false };
  });
  assert.deepEqual(urls, ['./lights/index.json', './lights/l001.json', './lights/l002.json', './lights/l003.json']);
  assert.deepEqual(result, { lights: [{ ...seed, author: 'msanchezgrice' }], fallback: true });
  assert.deepEqual(await loadAtlas(async () => { throw Error('offline'); }), { lights: [], fallback: true });
});

test('the static page offers a textual map alternative, and relative assets at any base path', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<canvas[^>]+aria-describedby="map-description"/);
  assert.match(html, /id="map-description"/);
  assert.match(html, /<ol[^>]+id="entry-list"/);
  assert.match(html, /https:\/\/loopfunder\.com\/help-build\/lighthouse-atlas[^>]*>Add a piece with your own agent</);
  assert.match(html, /<script type="module" src="\.\/src\/main\.js"/);
  assert.doesNotMatch(html, /(?:src|href)="\//);
});
