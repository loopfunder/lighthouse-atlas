import test from 'node:test';
import assert from 'node:assert/strict';
import * as atlas from '../src/live.js';
import { readFileSync } from 'node:fs';

const index = JSON.parse(readFileSync(new URL('../lights/l001.json', import.meta.url)));
const source = { ...index, author: 'alice' };
const page = (state, kind, seq) => ({
  cursor: String(seq),
  live: state ? [{ item_id: 'l007', state, handle: '~ada', since: '2026-12-01T18:00:00Z' }] : [],
  events: kind ? [{ item_id: 'l007', kind, seq, at: '2026-12-01T18:22:00Z', handle: '~ada' }] : [],
});

test('an accepted event holds the slot until the next published station arrives', () => {
  assert.equal(
    typeof atlas.LiveAtlas,
    'function',
    'the viewer must reconcile desk state with its published chart',
  );
  const world = new atlas.LiveAtlas();
  world.publish({ lights: [source], slots: [], fallback: false });
  world.activity(page('claimed', 'claimed', 1));
  assert.equal(world.status('l007'), 'Claimed by ~ada');
  world.activity(page('submitted', 'submitted', 2));
  assert.equal(world.status('l007'), 'Being checked · ~ada');
  world.activity(page(null, 'accepted', 3));
  assert.equal(world.status('l007'), 'Awaiting publication');
  assert.equal(world.lights.length, 1);
  world.publish({ lights: [source, { ...source, id: 'l007' }], slots: [], fallback: false });
  assert.equal(world.lights.length, 2);
  assert.equal(world.status('l007'), 'Placed by ~ada');
});

test('checking states, quiet release or rejection, duplicate acceptance and stale publication after removal', () => {
  const world = new atlas.LiveAtlas();
  const built = { lights: [{ ...source, id: 'l007' }], slots: [], fallback: false };
  world.publish({ lights: [], slots: [], fallback: false });
  for (const [i, state] of ['checked', 'agreeing'].entries()) {
    world.activity(page(state, 'submitted', 10 + i));
    assert.equal(world.status('l007'), 'Being checked · ~ada');
  }
  for (const [i, kind] of ['released', 'rejected'].entries()) {
    world.activity(page('claimed', 'claimed', 20 + i * 2));
    world.activity(page(null, kind, 21 + i * 2));
    assert.equal(world.status('l007'), 'Open survey');
  }
  world.activity(page(null, 'accepted', 30));
  world.publish(built);
  world.activity(page(null, 'removed', 31));
  world.publish(built);
  world.activity(page(null, 'accepted', 30));
  assert.deepEqual(world.lights, []);
  assert.equal(world.status('l007'), 'Open survey');
  world.publish({ lights: [], slots: [], fallback: false });
  world.activity(page(null, 'accepted', 32));
  world.publish(built);
  assert.equal(world.lights.length, 1);
  world.publish({ lights: [], fallback: true });
  assert.equal(world.lights.length, 1, 'retain a good index across failures');
});

test('a slot accepted again after a removal shows its new station on a fresh page', () => {
  const world = new atlas.LiveAtlas();
  world.publish({ lights: [source, { ...source, id: 'l007' }], slots: [], fallback: false });
  const event = (kind, seq) => ({ item_id: 'l007', kind, seq, at: '2026-12-02T13:00:00Z', handle: '~ada' });
  world.activity({ cursor: '3', live: [], events: [event('accepted', 1), event('removed', 2), event('accepted', 3)] });
  assert.equal(world.lights.length, 2);
  assert.equal(world.status('l007'), 'Placed by ~ada');
  world.activity({ cursor: '4', live: [], events: [event('removed', 4)] });
  assert.equal(world.lights.length, 1, 'a later removal still hides the station at once');
});

test('replay orders placements and withdrawals, protects a replacement and restores the published chart', async () => {
  const makeReplay = (await import('../src/replay.js')).makeReplay;
  const row = (item_id, day, gone) => ({
    item_id,
    accepted_at: `2026-01-0${day}T00:00:00Z`,
    removed_at: gone ? `2026-01-0${gone}T00:00:00Z` : null,
  });
  const plan = makeReplay([source, { ...source, id: 'l007' }], [
    row('l007', 4),
    row('l007', 1, 5),
    row('l008', 2, 3),
    row('l009', 6),
  ]);
  assert.equal(plan.frame(0).lights.length, 0);
  assert.deepEqual(plan.steps.map((s) => [s.id, s.remove]), [
    ['l001', false],
    ['l007', false],
    ['l008', false],
    ['l008', true],
    ['l007', false],
    ['l007', true],
    ['l009', false],
  ]);
  assert.deepEqual(plan.frame(3).historic, ['l007', 'l008']);
  assert.deepEqual(plan.frame(6).lights.map((l) => l.id), ['l001', 'l007']);
  assert.deepEqual(plan.frame(7).historic, []);
  assert.deepEqual(plan.frame(7).lights.map((l) => l.id), ['l001', 'l007']);
  assert.equal(plan.duration, 1750);
});

test('all packaged survey anchors and reopening cards agree with the assignment briefs', () => {
  const sites = JSON.parse(readFileSync(new URL('../src/survey-sites.json', import.meta.url)));
  assert.equal(sites.length, 33);
  for (const site of sites) {
    const item = JSON.parse(readFileSync(new URL('../desk/items/' + site.id + '.json', import.meta.url)));
    assert.deepEqual(site, {
      id: item.item_id,
      name: item.title,
      country: item.spec.country,
      longitude: item.spec.anchor[0],
      latitude: item.spec.anchor[1],
      tier: item.detail.tier,
      minutes: item.detail.effort.minutes,
      preview: item.detail.preview,
    });
  }
});

test('presence joins the project, drops self and unsafe input, clamps coordinates and leaves', async () => {
  const { mountPresence } = await import('../src/presence.js');
  let publish, moved, left = 0, snapshot;
  const fake = {
    async join(project, options) {
      assert.equal(project, 'lighthouse-atlas');
      publish = options.onChange;
      return { active: true, move: (p) => moved = p, leave: () => left++ };
    },
  };
  const presence = mountPresence((s) => snapshot = s, async () => fake);
  await presence.enable(true);
  publish({
    enabled: true,
    count: 3,
    selfKey: 'me',
    visitors: [
      { key: 'me', x: 0, y: 0 },
      { key: 'you', x: 200, y: -150, handle: '<html>' },
      { x: null, y: 4 },
    ],
  });
  assert.deepEqual(snapshot, { count: 3, peers: [{ x: 180, y: -90, label: 'a visitor' }] });
  presence.move({ x: -4, y: 33, slot: 'l007' });
  assert.deepEqual(moved, { x: -4, y: 33, slot: 'l007' });
  await presence.enable(false);
  assert.equal(left, 1);
  publish({ enabled: true, count: 4, visitors: [] });
  assert.deepEqual(snapshot, { count: null, peers: [] });
});

test('visible polling keeps reading Pages during desk backoff, resumes by cursor and cancels on hide', async () => {
  let now = 0, wake, local = 0, urls = [], nextCursor = 'a', fail = false;
  const world = new atlas.LiveAtlas();
  const readers = atlas.watchAtlas(world, () => {}, {
    now: () => now,
    later: (fn, ms) => {
      assert.equal(ms, 15000);
      wake = fn;
      return 1;
    },
    cancel: () => {
      wake = null;
    },
    fetcher: async (url, opts) => {
      if (url === './lights/index.json') {
        local++;
        return { ok: true, json: async () => ({ version: 1, lights: local > 1 ? [source] : [], slots: [] }) };
      }
      urls.push(String(url));
      assert.equal(opts.credentials, 'omit');
      if (fail) throw Error('offline');
      return { ok: true, json: async () => ({ cursor: nextCursor, live: [], events: [] }) };
    },
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  readers(true);
  await settle();
  fail = true;
  now += 15000;
  wake();
  await settle();
  assert.equal(world.lights.length, 1);
  now += 15000;
  wake();
  await settle();
  assert.equal(urls.length, 2);
  assert.equal(local, 3);
  fail = false;
  nextCursor = 'b';
  now += 15000;
  wake();
  await settle();
  assert.match(urls.at(-1), /since=a/);
  assert.equal(world.cursor, 'b');
  readers(false);
  assert.equal(wake, null);
});

test('a withdrawn teaching station never becomes a claimable assignment', async () => {
  const { loadAtlas } = await import('../src/atlas.js');
  const detail = JSON.parse(readFileSync(new URL('../desk/items/l001.json', import.meta.url)));
  const slot = { id: 'l001', name: detail.title, country: detail.spec.country, ...detail.detail };
  const result = await loadAtlas(async () => ({
    ok: true,
    json: async () => ({ version: 1, lights: [], slots: [slot] }),
  }));
  assert.deepEqual(result.slots, []);
});

test('the last keyboard focus point survives a burst of pointer movement', async () => {
  const { mountPresence } = await import('../src/presence.js');
  const moves = [];
  const api = { join: async () => ({ move: (p) => moves.push(p), leave() {} }) };
  const presence = mountPresence(() => {}, async () => api);
  await presence.enable(true);
  presence.move({ x: 0, y: 0 });
  presence.move({ x: 1, y: 1 });
  presence.move({ x: 2, y: 2, slot: 'l007' });
  assert.equal(moves.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 230));
  assert.deepEqual(moves, [{ x: 0, y: 0 }, { x: 2, y: 2, slot: 'l007' }]);
  await presence.enable(false);
});

test('the recorded public desk response reconciles three dated placements with the teaching stations', async () => {
  const recording = JSON.parse(readFileSync(new URL('./fixtures/live/desk.json', import.meta.url)));
  const lights = ['l001', 'l002', 'l003', 'l004', 'l005', 'l006'].map((id) => ({ ...source, id }));
  const world = new atlas.LiveAtlas();
  world.activity(recording.activity);
  world.publish({ lights, slots: [], fallback: false });
  assert.equal(world.status('l004'), 'Placed by ~sol-seed-d');
  assert.equal(world.cursor, recording.activity.cursor);
  const { makeReplay } = await import('../src/replay.js');
  const plan = makeReplay(lights, recording.timeline.items);
  assert.deepEqual(plan.steps.map((e) => e.id), lights.map((l) => l.id));
  assert.deepEqual(plan.frame(plan.steps.length).lights, world.lights);
});

test('disabled or unavailable presence clears the count and ignores stale callbacks', async () => {
  const { mountPresence } = await import('../src/presence.js');
  let failed, screenshot;
  const absent = mountPresence((s) => failed = s, async () => {
    throw Error('unavailable');
  });
  await absent.enable(true);
  assert.deepEqual(failed, { count: null, peers: [] });
  let emit;
  const fake = {
    join: async (_, { onChange }) => {
      emit = onChange;
      return { active: true, move() {}, leave() {} };
    },
  };
  const presence = mountPresence((s) => screenshot = s, async () => fake);
  await presence.enable(true);
  emit({ enabled: true, count: 700, visitors: Array.from({ length: 700 }, (_, x) => ({ x, y: 0 })) });
  assert.equal(screenshot.peers.length, 50);
  emit({ enabled: false, count: 700, visitors: [{ x: 0, y: 0 }] });
  assert.deepEqual(screenshot, { count: null, peers: [] });
  await presence.enable(false);
});
