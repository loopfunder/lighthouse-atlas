import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLighthouse } from '../tools/desk-check/lighthouse.mjs';

// Independent spherical oracle. Travel along an arc by its initial bearing and
// minimize the haversine distance in one dimension. The generated arcs and
// query points occupy the same small spherical neighbourhood, so the minimum
// is either at an endpoint or the unique interior minimum on the arc.
const radians = Math.PI / 180;
const radius = 6371008.8;
function distance([x, y], [u, v]) {
  const h = Math.sin((v-y)*radians/2)**2 +
    Math.cos(y*radians)*Math.cos(v*radians)*Math.sin((u-x)*radians/2)**2;
  return 2 * radius * Math.asin(Math.sqrt(Math.min(1, h)));
}
function heading([x, y], [u, v]) {
  const lambda = (u - x) * radians;
  return Math.atan2(Math.sin(lambda) * Math.cos(v*radians),
    Math.cos(y*radians)*Math.sin(v*radians) - Math.sin(y*radians)*Math.cos(v*radians)*Math.cos(lambda));
}
function travel([x, y], direction, metres) {
  const phi = y * radians;
  const delta = metres / radius;
  const lat = Math.asin(Math.sin(phi)*Math.cos(delta) + Math.cos(phi)*Math.sin(delta)*Math.cos(direction));
  const offset = Math.atan2(Math.sin(direction)*Math.sin(delta)*Math.cos(phi), Math.cos(delta)-Math.sin(phi)*Math.sin(lat));
  return [((x + offset / radians + 540) % 360) - 180, lat / radians];
}
function arcDistance(point, a, b) {
  const direction = heading(a, b);
  const at = (m) => distance(point, travel(a, direction, m));
  let left = 0;
  let right = distance(a, b);
  for (let i = 0; i < 72; i++) {
    const third = (right-left)/3;
    if (at(left+third) < at(right-third)) right -= third;
    else left += third;
  }
  return Math.min(distance(point, a), distance(point, b), at((left+right)/2));
}
const sources = ['https://www.nps.gov/places/tower', 'https://www.history.uscg.mil/towers/one'];
const record = { id: 'l004', name: 'Harbour Light', country: 'US', latitude: 0, longitude: 0,
  notes: ['history | 1,2 | The old tower guided ships into the port before electrification.', 'fabric | 1 | A granite stair rises to the iron gallery above the door.'],
  first_lit: 1870, height_m: 12, active: false, sources };
const spec = { quality: {min_topics:2, min_corroborated:1, min_distance:35}, name: record.name, country: record.country, anchor: [0, 0], min_sources: 2, max_anchor_m: 750 };
const policy = { countries: { US: [[-180,-90,180,90]] }, trusted: { 'www.nps.gov': 'parks', 'www.history.uscg.mil': 'coast-guard' } };
const base = { expectedId: record.id, spec, policy, coast: [[[-1,0],[1,0]]], existing: [] };
function check(entry, options = {}) {
  return checkLighthouse(typeof entry === 'string' || Buffer.isBuffer(entry) ? entry : JSON.stringify(entry), { ...base, ...options });
}
function accept(entry, options) {
  const result = check(entry, options);
  assert.equal(result.accepted, true, result.reason);
}

test('independent geographic decision agrees on 1280 generated records', () => {
  let state = 9357;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2**32);
  const counts = { accepted: 0, anchor: 0, copy: 0, coast: 0 };
  for (let i = 0; i < 1280; i++) {
    const p = [i % 8 === 0 ? 179.999 : random()*360-180, random()*174-87];
    const direction = random()*2*Math.PI;
    const anchorLimit = i % 2 ? 750 : 1200;
    const anchor = travel(p, direction, anchorLimit*(0.1 + random()*1.2));
    const other = travel(p, direction+1, 40+random()*760);
    const start = travel(p, direction+2, random()*13000);
    const middle = travel(start, direction-1, random()*18000);
    const end = travel(middle, direction+0.7, random()*12000);
    const shore = Math.min(arcDistance(p, start, middle), arcDistance(p, middle, end));
    const outcome = distance(p, anchor) > anchorLimit+1e-6 ? 'anchor' :
      distance(p, other) <= 200+1e-6 ? 'copy' : shore > 5000+1e-6 ? 'coast' : 'accepted';
    counts[outcome]++;
    const result = check({ ...record, longitude: p[0], latitude: p[1] }, {
      spec: { ...spec, anchor, max_anchor_m: anchorLimit }, coast: [[start, middle, end]],
      existing: [{ id: 'l001', sources:['https://geography-fixture.org/other'], longitude: other[0], latitude: other[1] }],
    });
    assert.equal(result.accepted, outcome === 'accepted', 'case ' + i + ' ' + (result.reason ?? ''));
    if (result.accepted) assert.equal(result.stats.coast_m, Math.round(shore), 'coast metres, case ' + i);
    else assert.match(result.reason, { anchor: /reference location/, copy: /merged entry/, coast: /bundled coastline/ }[outcome]);
  }
  for (const count of Object.values(counts)) assert.ok(count > 100, JSON.stringify(counts));
});

test('finite JSON numbers may use all remaining bytes for fractional digits or exponent', () => {
  const prefix = JSON.stringify(record).replace('"height_m":12', '"height_m":12.0');
  accept(prefix.replace('12.0', '12.' + '0'.repeat(4096 - Buffer.byteLength(prefix) + 1)));
  accept(prefix.replace('12.0', '12e+' + '0'.repeat(100)));
});

function reject(entry, reason, options) {
  const result = check(entry, options);
  assert.equal(result.accepted, false);
  assert.match(result.reason, reason);
}

test('field, UTF-8, byte, depth and token limits', () => {
  const text = JSON.stringify(record);
  for (const size of [4095, 4096]) accept(text.padEnd(size));
  for (const size of [4097, 65536]) reject(text.padEnd(size), /too large/);
  for (const id of ['l001', 'l033']) accept({ ...record, id }, { expectedId: id });
  for (const id of ['l000', 'l034']) reject({ ...record, id }, /id/, { expectedId: id });
  for (const key of Object.keys(record).filter(key => key !== 'notes')) reject({ ...record, [key]: undefined }, /exactly these fields/);
  reject({ ...record, caption: '' }, /exactly these fields/);
  const name = '𐐀'.repeat(90);
  const named = { ...record, name };
  const assigned = { spec: { ...spec, name } };
  const encoded = JSON.stringify(named);
  const padding = 4096 - Buffer.byteLength(encoded);
  accept(Buffer.from(encoded + ' '.repeat(padding)), assigned);
  reject(Buffer.from(encoded + ' '.repeat(padding+1)), /too large/, assigned);
  for (const value of ['A', 'É', "9 A.,'’()&-", 'Q\u0301']) accept({ ...record, name: value }, { spec: { ...spec, name: value } });
  for (const value of ['', 'A'.repeat(91), ' A', 'A ', '-A', 'e\u0301', 'A/B']) reject({ ...record, name: value }, /name/);
  for (const year of [1500, 2026]) accept({ ...record, first_lit: year });
  for (const year of [1499, 1500.5, 2027]) reject({ ...record, first_lit: year }, /first_lit/);
  for (const height of [1, 1.0001, 149.9999, 150]) accept({ ...record, height_m: height });
  for (const height of [0.9999, 150.0001]) reject({ ...record, height_m: height }, /height_m/);
  for (const active of [true, false]) accept({ ...record, active });
  for (const country of ['US', 'AU', 'CA', 'GB', 'IE', 'NZ']) {
    accept({ ...record, country }, { spec: { ...spec, country }, policy: { ...policy, countries: { [country]: policy.countries.US } } });
  }
  accept(' \n\t' + JSON.stringify(Object.fromEntries(Object.entries(record).reverse())) + '\r');
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    reject(text.replace('{', '{"' + key + '":0,'), /forbidden key/);
  }
  reject(text.replace('{', '{"\\u0069d":"l004",'), /duplicate key/);
  reject(text.replace('1870', '1e309'), /number out of range/);
  for (const depth of [3, 2048]) reject('['.repeat(depth) + ']'.repeat(depth), /nesting deeper/);
  reject(Buffer.from([0xc0, 0xaf]), /UTF-8/);
  reject(Buffer.from([0xef, 0xbb, 0xbf, 0x7b]), /byte order/);
  reject(Buffer.from(text + '\0'), /NUL/);
});

test('ordinary citation boundaries and repeat-publisher policy', () => {
  const withSecond = (url) => ({ ...record, sources: [sources[0], url] });
  const link = 'https://archive.museum/';
  for (const n of [511, 512]) accept(withSecond(link.padEnd(n, 'x')));
  reject(withSecond(link.padEnd(513, 'x')), /https/);
  const host = n => ['a'.repeat(63), 'b'.repeat(63), 'c'.repeat(63), 'd'.repeat(n)].join('.');
  accept(withSecond('https://' + host(61) + '/a'));
  for (const h of [host(62), 'x'.repeat(64)+'.org', 'example.com', 'a.example.net', 'b.example.org', 'house.home.arpa', 'tower.alt']) {
    reject(withSecond('https://' + h + '/light'), /https/);
  }
  for (const url of [link, link+'//', 'https://archive.museum:443/book', 'https://archive.museum./book',
    'https://[::1]/book', 'https://a@archive.museum/book', 'http://archive.museum/book',
    link+'%2', link+'%0A', link+'%7F', link+'%2f', link+'%5C', link+'a b', link+'a\\b', link+'book?x=1']) {
    reject(withSecond(url), /https/);
  }
  for (const suffix of ['%C3%A9%20light.pdf#page=2', 'light#', 'light%21']) accept(withSecond(link+suffix));
  for (const prefix of ['https://www.pc.gc.ca/apps/dfhd/page_fhbro_eng.aspx?id=',
    'https://parks.ca.gov/?page_id=', 'https://www.parks.ca.gov?page_id=']) {
    for (const digits of ['0', '1234567890']) accept(withSecond(prefix+digits));
    for (const digits of ['', '12345678901', '-1']) reject(withSecond(prefix+digits), /https/);
  }
  const links = [...sources, ...[1,2,3,4,5].map(n => 'https://archive' + n + '.museum/record')];
  for (const n of [2,3,6]) accept({ ...record, sources: links.slice(0,n), notes:[record.notes[0].replace('1,2', Array.from({length:n}, (_,i)=>i+1).join(',')), record.notes[1]] }, { spec: { ...spec, min_sources: n } });
  for (const n of [1,7]) reject({ ...record, sources: links.slice(0,n) }, /sources/);
  reject(record, /at least 3/, { spec: { ...spec, min_sources: 3 } });
  const bare = 'https://nps.gov/places/another';
  accept(withSecond(sources[1].toUpperCase().replace('HTTPS:', 'https:')));
  reject(withSecond(bare), /distinct/);
  reject({ ...record, sources: [bare, sources[0]] }, /distinct/);
  reject({ ...record, sources: [bare, links[2]] }, /exact trusted host/);
  reject(record, /base trusted host list/, { policy: { ...policy, trusted: { 'www.nps.gov': [] } } });
});

test('position endpoints, country corners, and distance tolerances apply to the same point', () => {
  for (const point of [[180, 90], [-180, -90], [-180, 0], [180, 0]]) {
    const [longitude, latitude] = point;
    const entry = { ...record, longitude, latitude };
    const options = { spec: { ...spec, anchor: point }, coast: [[point, point]] };
    accept(entry, options);
    if (Math.abs(latitude) === 90) {
      accept(entry, { ...options, policy: { ...policy, countries: { US: [[10,latitude,20,latitude]] } } });
    }
  }
  for (const latitude of [-90.0001, 90.0001]) reject({ ...record, latitude }, /latitude/);
  for (const longitude of [-180.0001, 180.0001]) reject({ ...record, longitude }, /longitude/);
  for (const box of [[0,0,1,1], [-1,-1,0,0]]) {
    accept(record, { policy: { ...policy, countries: { US: [box] } } });
  }
  for (const [threshold, kind] of [[750,'anchor'], [1200,'anchor'], [5000,'coast'], [200,'copy']]) {
    for (const offset of [-0.001, 0, 0.0000005, 0.000002, 0.001]) {
      const degrees = (threshold+offset) / radius / radians;
      const options = kind === 'anchor' ? { spec: { ...spec, max_anchor_m: threshold, anchor: [degrees,0] } } :
        kind === 'coast' ? { coast: [[[degrees,-1],[degrees,1]]] } :
        { existing: [{ id: 'l003', sources:['https://geography-fixture.org/other'], longitude: degrees, latitude: 0 }] };
      assert.equal(check(record, options).accepted, kind === 'copy' ? offset > 1e-6 : offset <= 1e-6, kind + ' ' + offset);
    }
  }
  reject(record, /base item spec/, { spec: { ...spec, name: 'Bad ' } });
});

test('base budgets admit their endpoints and reject overflow', () => {
  const point = [0,0];
  const line = Array(260000).fill(point);
  accept(record, { coast: [line] });
  reject(record, /too large/, { coast: [[...line, point]] });
  const boxes = Array(12).fill([-1,-1,1,1]);
  accept(record, { policy: { ...policy, countries: { US: boxes } } });
  reject(record, /country boxes/, { policy: { ...policy, countries: { US: [...boxes, boxes[0]] } } });
  // With 33 occupied ids even an otherwise valid addition has no free slot.
  const existing = Array.from({ length: 33 }, (_, i) => ({ id: 'l'+String(i+1).padStart(3,'0'), longitude: i+1, latitude: 0, sources:['https://geography-fixture.org/other'] }));
  accept(record, { existing: existing.filter(e => e.id !== record.id) });
  reject(record, /slot already/, { existing });
  reject(record, /too large/, { existing: [...existing, existing[0]] });
});

test('merged seed coordinates retain their identity across record formatting and metadata', () => {
  for (const id of ['l001', 'l002', 'l003']) {
    const seed = JSON.parse(readFileSync(new URL('../lights/' + id + '.json', import.meta.url)));
    const point = [seed.longitude, seed.latitude];
    const entry = { ...record, longitude: point[0], latitude: point[1] };
    const text = JSON.stringify(Object.fromEntries(Object.entries(entry).reverse()), null, 2);
    reject(text, /within 200 m/, { spec: { ...spec, anchor: point }, existing: [seed], coast: [[point,point]] });
  }
});
