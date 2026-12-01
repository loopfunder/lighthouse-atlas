// Independent oracle: sample the minor great-circle arc densely in Cartesian
// space, then use Euclidean chord length. Production uses a projected foot.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';

const checker = new URL('../tools/desk-check/lighthouse.mjs', import.meta.url);
const R = 6371008.8;
const threshold = 5000;
const record = {
  id: 'l004', name: 'Test Head Lighthouse', country: 'GB', latitude: 0, longitude: 0,
  notes: ['history | 1,2 | The old tower guided ships into the port before electrification.', 'fabric | 1 | A granite stair rises to the iron gallery above the door.'],
  first_lit: 1811, height_m: 24.5, active: true,
  sources: ['https://trusted.atlas-fixture.com/light', 'https://archive.atlas-fixture.org/record'],
};
const anchor = [0, 0];
const spec = { quality: {min_topics:2, min_corroborated:1, min_distance:35}, name: record.name, country: 'GB', anchor, max_anchor_m: 1000, min_sources: 2 };
const policy = { countries: { GB: [[-2, -2, 2, 2]], US: [[-3, -3, 3, 3]] },
  trusted: { 'trusted.atlas-fixture.com': 'authority', 'www.trusted.atlas-fixture.com': 'authority' } };
const coast = [[[-1, 0], [1, 0]]];
const options = { expectedId: 'l004', spec, policy, coast, existing: [] };
const text = (changes = {}) => JSON.stringify({ ...record, ...changes });
const implementation = async () => {
  assert.ok(existsSync(checker), 'the lighthouse checker must exist');
  return import(checker);
};

test('a clean coastal record passes with a useful verdict summary', async () => {
  const { checkLighthouse } = await implementation();
  const result = checkLighthouse(text(), options);
  assert.equal(result.accepted, true, result.reason);
  assert.match(result.summary, /^l004 \(GB, first lit 1811, 24\.5 m, active, 0 m from coast, 2 sources\)$/);
});

function sphere([lon, lat]) {
  const longitude = lon * Math.PI / 180;
  const latitude = lat * Math.PI / 180;
  return [Math.cos(latitude) * Math.cos(longitude), Math.cos(latitude) * Math.sin(longitude), Math.sin(latitude)];
}

function sampledCoast(point, lines) {
  const p = sphere(point);
  let best = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = sphere(line[i - 1]);
      const b = sphere(line[i]);
      for (let n = 0; n <= 256; n++) {
        // Normalised linear interpolation covers the same minor arc as slerp.
        const q = a.map((x, j) => (x * (256 - n) + b[j] * n) / 256);
        const length = Math.hypot(...q);
        best = Math.min(best, Math.hypot(...q.map((x, j) => x / length - p[j])));
      }
    }
  }
  return best <= 2 * Math.sin(threshold / (2 * R));
}

test('960 seeded worlds agree with brute-force sampling on the coast decision', async () => {
  const { checkLighthouse } = await implementation();
  let state = 37199;
  const next = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const wrap = (x) => ((x + 540) % 360) - 180;
  const world = { ...policy, countries: { GB: [[-180, -90, 180, 90]] } };
  let passed = 0;
  for (let i = 0; i < 960; i++) {
    const latitude = [-88, -60, 0, 44, 88][i % 5] + (next() - 0.5);
    const longitude = i % 3 === 0 ? 179.99 : next() * 360 - 180;
    const point = [longitude, latitude];
    const near = i % 2 === 0;
    const offset = near ? 0.022 : 0.087;
    const lines = [
      [[wrap(longitude - 0.09), latitude + offset], [wrap(longitude + 0.09), latitude + offset * 0.9]],
      [[wrap(longitude - 0.1), latitude + 0.11], [wrap(longitude - 0.1), latitude + 0.18]],
    ];
    const want = sampledCoast(point, lines);
    const result = checkLighthouse(text({ latitude, longitude }), {
      ...options, spec: { ...spec, anchor: point }, policy: world, coast: lines,
    });
    assert.equal(result.accepted, want, `case ${i}: ${result.reason}`);
    passed += Number(want);
  }
  assert.ok(passed > 400 && passed < 560, `balanced results: ${passed}`);
});

test('malformed and ambiguous JSON, bytes and field types fail closed', async () => {
  const { checkLighthouse } = await implementation();
  const cases = [
    ['', /empty/], [text() + ' x', /JSON/], ['[]', /object/], ['{"x":'.repeat(400), /JSON/],
    [text().replace('"name":', '"n\\u0061me":"ignored","name":'), /duplicate key/],
    [text().replace('{', '{"__proto__":{},'), /forbidden key/],
    [text().replace('{', '{"constructor":0,'), /forbidden key/],
    [text({ note: 'filler' }), /exactly/], [text({ active: undefined }), /exactly/],
    [text() + ' '.repeat(4096), /too large to verify/], [Buffer.from([0xff]), /UTF-8/],
    [Buffer.from('\uFEFF' + text()), /byte order mark/], [Buffer.from(text() + '\0'), /NUL/],
    [text({ id: 'l005' }), /id/], [text({ id: 'l034' }), /id/],
    [text({ name: 'Test Head Lighthouse\u202e' }), /name/],
    [text({ name: 'Near Head Lighthouse' }), /name/], [text({ name: ['Test Head Lighthouse'] }), /name/],
    [text({ country: 'gb' }), /country/], [text({ country: 'US' }), /country/],
    [text({ latitude: 91 }), /latitude/], [text({ latitude: '0' }), /latitude/],
    [text({ longitude: -181 }), /longitude/], [text().replace('"longitude":0', '"longitude":1e999'), /JSON/],
    [text({ first_lit: 100 }), /first_lit/], [text({ first_lit: 2027 }), /first_lit/],
    [text({ first_lit: 1811.5 }), /first_lit/], [text({ height_m: 0 }), /height_m/],
    [text({ height_m: 151 }), /height_m/], [text({ height_m: '24' }), /height_m/],
    [text({ active: 'false' }), /active/], [text({ active: 0 }), /active/],
  ];
  for (const [input, reason] of cases) {
    const result = checkLighthouse(input, options);
    assert.equal(result.accepted, false, String(input).slice(0, 120));
    assert.match(result.reason, reason);
  }
});

test('source handling rejects lookalikes, unsafe URLs and fake corroboration', async () => {
  const { checkLighthouse } = await implementation();
  const primary = record.sources[0];
  const cases = [
    ['https://trusted.example', /sources/], [[primary], /sources/],
    [Array(7).fill(primary), /sources/], [[42, primary], /sources/],
    [[primary, 'http://archive.atlas-fixture.org/record'], /https/],
    [[primary, 'javascript:alert(1)'], /https/],
    [[primary, 'https://archive.atlas-fixture.org@other.example/record'], /https/],
    [[primary, 'https://user:pass@archive.atlas-fixture.org/record'], /https/],
    [[primary, 'https://archive.atlas-fixture.org:443/record'], /https/],
    [[primary, 'https://archive.atlas-fixture.org./record'], /https/],
    [[primary, 'https://127.0.0.1/record'], /https/],
    [[primary, 'https://archive.atlas-fixture.org/'], /https/],
    [[primary, 'https://archive.atlas-fixture.org/record?token=x'], /https/],
    [[primary, 'https://archive.atlas-fixture.org/rec%0aord'], /https/],
    [[primary, 'https://archive.atlas-fixture.org/re\\cord'], /https/],
    [[primary, ' https://archive.atlas-fixture.org/record'], /https/],
    [[primary, 'https://archive.atlas-fixture.org/' + 'a'.repeat(510)], /https/],
    [['https://trusted.atlas-fixture.com.evil.atlas-fixture.org/record', record.sources[1]], /trusted/],
    [['https://nottrusted.atlas-fixture.com/record', record.sources[1]], /trusted/],
    [[primary, 'https://TRUSTED.atlas-fixture.com/a/../light#page=3'], /distinct/],
    [[primary, 'https://www.trusted.atlas-fixture.com/another'], /distinct/],
    [[primary, 'https://archive.atlas-fixture.org/a', 'https://www.archive.atlas-fixture.org/b'], /distinct/],
  ];
  for (const [sources, reason] of cases) {
    const result = checkLighthouse(text({ sources }), options);
    assert.equal(result.accepted, false, JSON.stringify(sources));
    assert.match(result.reason, reason);
  }
  assert.match(checkLighthouse(text(), { ...options, spec: { ...spec, min_sources: 3 } }).reason, /sources/);
  for (const reference of [
    'https://archive.atlas-fixture.org/a.pdf#page=3',
    'https://www.pc.gc.ca/apps/dfhd/page_fhbro_eng.aspx?id=9869',
    'https://www.parks.ca.gov/?page_id=533',
  ]) assert.equal(checkLighthouse(text({ sources: [primary, reference] }), options).accepted, true, reference);
});

test('item, country, coast, and inclusive 200 m copy checks are independent', async () => {
  const { checkLighthouse } = await implementation();
  const run = (extra) => checkLighthouse(text(), { ...options, ...extra });
  assert.match(run({ spec: undefined }).reason, /base.*spec/);
  assert.match(run({ spec: { ...spec, max_anchor_m: Infinity } }).reason, /base.*spec/);
  assert.match(run({ spec: { ...spec, anchor: [0.02, 0] } }).reason, /reference location/);
  assert.match(run({ policy: { ...policy, countries: { GB: [[10, 10, 12, 12]] } } }).reason, /country box/);
  assert.match(run({ coast: [[[1, 1], [1, -1]]] }).reason, /coastline/);
  const unit = 180 / (Math.PI * R);
  for (const [distance, accepted] of [[0, false], [199.999, false], [200, false], [200.001, true]]) {
    const result = run({ existing: [{ id: 'l001', sources:['https://geography-fixture.org/other'], latitude: 0, longitude: distance * unit }] });
    assert.equal(result.accepted, accepted, `${distance} m: ${result.reason}`);
    if (!accepted) assert.match(result.reason, /l001.*200 m|200 m.*l001/);
  }
  for (const [distance, accepted] of [[4999.999, true], [5000, true], [5000.001, false]]) {
    assert.equal(run({ coast: [[[-1, distance * unit], [1, distance * unit]]] }).accepted, false,
      'the poleward great-circle arc has a different distance than its vertices');
    assert.equal(run({ coast: [[[distance * unit, -1], [distance * unit, 1]]] }).accepted, accepted);
  }
});

test('the date line and pole seams do not hide copies or create coast shortcuts', async () => {
  const { checkLighthouse } = await implementation();
  const world = { ...policy, countries: { GB: [[170, -90, 180, 90], [-180, -90, -170, 90]] } };
  const run = (longitude, latitude, lines, existing = []) => checkLighthouse(text({ longitude, latitude }), {
    ...options, spec: { ...spec, anchor: [longitude, latitude] }, policy: world, coast: lines, existing,
  });
  assert.equal(run(180, 0, [[[179.95, 0], [-179.95, 0]]]).accepted, true);
  assert.equal(run(180, 0, [[[-1, 0], [1, 0]]]).accepted, false);
  assert.match(run(180, 0, [[[179.95, 0], [-179.95, 0]]], [{ id: 'l002', latitude: 0, longitude: -180 }]).reason, /200 m/);
  assert.match(run(179, 90, [[[179, 89.99], [179, 90]]], [{ id: 'l003', latitude: 90, longitude: -171 }]).reason, /200 m/);
});

test('budget exhaustion and malformed base records reject rather than silently skip', async () => {
  const { checkLighthouse } = await implementation();
  const huge = Array.from({ length: 260001 }, () => [1, 1]);
  assert.match(checkLighthouse(text(), { ...options, coast: [[[-1, 0], [1, 0]], huge] }).reason, /too large to verify/);
  assert.match(checkLighthouse(text(), { ...options, existing: [{ id: 'l001', latitude: NaN, longitude: 0 }] }).reason, /base.*entry/);
  assert.match(checkLighthouse(text(), { ...options, existing: Array(34).fill(null) }).reason, /too large to verify/);
});

test('360 generated copy decisions agree with independent haversine distances', async () => {
  const { checkLighthouse } = await implementation();
  const rad = Math.PI / 180;
  const square = (value) => value * value;
  const wrap = (longitude) => (longitude + 540) % 360 - 180;
  const world = { ...policy, countries: { GB: [[-180, -90, 180, 90]] } };
  let copies = 0;
  for (let i = 0; i < 360; i++) {
    const latitude = -89 + i / 2.1;
    const longitude = i % 4 === 0 ? 179.9999 : wrap(129.9 * i);
    const otherLat = latitude + Math.cos(i) * 0.0024;
    const otherLon = wrap(longitude + Math.sin(i) * 0.0024 / Math.cos(latitude * rad));
    const term = square(Math.sin((latitude - otherLat) * rad / 2)) +
      Math.cos(latitude * rad) * Math.cos(otherLat * rad) * square(Math.sin((longitude - otherLon) * rad / 2));
    // Reduce a subset of the offsets to vary both sides of the boundary.
    const scale = i % 3 === 0 ? 0.5 : 1;
    const y = latitude + (otherLat - latitude) * scale;
    const x = wrap(longitude + wrap(otherLon - longitude) * scale);
    const h = scale === 1 ? term : square(Math.sin((latitude - y) * rad / 2)) +
      Math.cos(latitude * rad) * Math.cos(y * rad) * square(Math.sin((longitude - x) * rad / 2));
    const isCopy = 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) <= 200;
    copies += Number(isCopy);
    const result = checkLighthouse(text({ latitude, longitude }), {
      ...options, spec: { ...spec, anchor: [longitude, latitude] }, policy: world,
      coast: [[[longitude, latitude], [wrap(longitude + 0.02), latitude]]],
      existing: [{ id: 'l001', sources:['https://geography-fixture.org/other'], longitude: x, latitude: y }],
    });
    assert.equal(result.accepted, !isCopy, `case ${i}: ${result.reason}`);
  }
  assert.equal(copies, 120);
});

test('invalid base inputs and finite segment endpoints fail closed', async () => {
  const { checkLighthouse } = await implementation();
  const run = (extra) => checkLighthouse(text(), { ...options, ...extra });
  assert.match(run({ policy: { ...policy, countries: { GB: [['-1', -1, 1, 1]] } } }).reason, /base country boxes/);
  assert.match(run({ policy: { ...policy, trusted: {} } }).reason, /base trusted host list/);
  assert.match(run({ existing: undefined }).reason, /base entries/);
  assert.match(run({ coast: [] }).reason, /base coastline/);
  assert.match(run({ coast: [[[-181, 0], [1, 0]]] }).reason, /invalid coordinate/);
  assert.match(run({ coast: [[[0, 0], [180, 0]]] }).reason, /antipodal/);
  assert.match(run({ coast: [[[0.1, 0], [0.2, 0]]] }).reason, /coastline/);
  assert.equal(run({ coast: [[[0.01, 0], [1, 0]]] }).accepted, true);
});

test('an overlength DNS hostname and reserved private suffixes fail URL syntax', async () => {
  const { checkLighthouse } = await implementation();
  const hugeHost = Array(5).fill('a'.repeat(62)).join('.') + '.org';
  for (const host of [hugeHost, 'intranet.local', 'device.localhost', 'files.example']) {
    assert.match(checkLighthouse(text({ sources: [record.sources[0], `https://${host}/page`] }), options).reason, /https/);
  }
});
