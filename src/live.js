import { loadAtlas } from './atlas.js';

export const project = 'lighthouse-atlas';
const pollMs = 15000;
const inFlight = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
export const slotId = (value) => typeof value === 'string' && /^l0(?:0[1-9]|[12][0-9]|3[0-3])$/.test(value);
const credit = (value) =>
  typeof value === 'string' && /^~?[a-z0-9][a-z0-9-]{0,38}$/i.test(value) && value !== 'unknown' ? value : '';
export const claimUrl = (id) =>
  'https://loopfunder.com/help-build/' + project + '?claim=' + encodeURIComponent(id);

export class LiveAtlas {
  index;
  live = new Map();
  accepted = new Map();
  removed = new Map();
  observed = new Map();
  online = false;
  cursor = '';
  seq = -1;

  activity(page) {
    if (typeof page?.cursor !== 'string' || !Array.isArray(page.live) || !Array.isArray(page.events)) {
      throw Error('Activity unavailable');
    }
    this.live = new Map(
      page.live.filter((r) => slotId(r?.item_id) && inFlight.has(r.state)).map((r) => [r.item_id, r]),
    );
    const backlog = this.seq < 0;
    for (const e of page.events) {
      if (!slotId(e?.item_id) || !Number.isSafeInteger(e.seq) || e.seq <= this.seq) continue;
      this.seq = e.seq;
      if (e.kind === 'accepted') {
        this.accepted.set(e.item_id, e);
        // The first read replays the whole history against an index published after it.
        // A slot accepted again after a removal holds the new piece, so stop hiding it.
        if (backlog) this.removed.delete(e.item_id);
      }
      if (e.kind === 'removed') {
        this.removed.set(e.item_id, this.index?.lights.find((l) => l.id === e.item_id));
        this.accepted.delete(e.item_id);
        this.observed.delete(e.item_id);
      }
      if (e.kind === 'released' || e.kind === 'rejected') this.accepted.delete(e.item_id);
    }
    this.online = true;
    this.cursor = page.cursor;
  }

  publish(next, now = Date.now()) {
    if (
      this.index && next.fallback && (!this.index.fallback || next.lights.length < this.index.lights.length)
    ) return;
    const previous = new Set(this.lights.map((r) => r.id));
    const byId = new Map(next.lights.map((r) => [r.id, r]));
    for (const [id, old] of this.removed) {
      if (!byId.has(id) || (this.accepted.has(id) && JSON.stringify(byId.get(id)) !== JSON.stringify(old))) {
        this.removed.delete(id);
      }
    }
    for (const id of previous) {
      if (!byId.has(id)) {
        this.observed.delete(id);
        this.accepted.delete(id);
      }
    }
    const hadIndex = !!this.index;
    this.index = next;
    if (hadIndex) {
      for (const l of this.lights) {
        if (!previous.has(l.id)) this.observed.set(l.id, new Date(now).toISOString());
      }
    }
  }

  get lights() {
    return (this.index?.lights || []).filter((l) => !this.removed.has(l.id));
  }

  status(id) {
    const built = this.lights.find((l) => l.id === id);
    const row = this.live.get(id);
    if (built) {
      const who = credit(this.accepted.get(id)?.handle) || credit(built.author);
      return who ? 'Placed by ' + who : 'Placed · contributor unrecorded';
    }
    if (row) {
      const who = credit(row.handle);
      if (row.state === 'claimed') return who ? 'Claimed by ' + who : 'Claimed';
      return who ? 'Being checked · ' + who : 'Being checked';
    }
    return this.accepted.has(id) ? 'Awaiting publication' : 'Open survey';
  }
}

export async function readDesk(action, cursor, fetcher = fetch, signal) {
  const query = new URLSearchParams({ action, project });
  if (cursor) query.set('since', cursor);
  const response = await fetcher('https://loopfunder.com/api/desk?' + query, {
    credentials: 'omit',
    cache: 'no-cache',
    signal,
  });
  if (!response.ok) throw Error('Desk unavailable');
  return response.json();
}

// The index keeps its own fifteen-second cadence while the desk backs off.
export function watchAtlas(
  world,
  changed,
  { fetcher = fetch, later = setTimeout, cancel = clearTimeout, now = Date.now } = {},
) {
  let request, timer, failures = 0, retry = 0;
  async function poll() {
    const turn = new AbortController();
    request = turn;
    const signal = AbortSignal.any([turn.signal, AbortSignal.timeout(8000)]);
    const local = loadAtlas((url) => fetcher(url, { cache: 'no-cache', signal })).then((next) => {
      if (!turn.signal.aborted) {
        world.publish(next, now());
        changed();
      }
    });
    const remote = now() >= retry && readDesk('activity', world.cursor, fetcher, signal).then((page) => {
      if (turn.signal.aborted) return;
      world.activity(page);
      failures = retry = 0;
      changed();
    }).catch(() => {
      if (turn.signal.aborted) return;
      world.online = false;
      world.live.clear();
      retry = now() + Math.min(240000, pollMs * 2 ** Math.min(4, ++failures));
      changed();
    });
    await Promise.all([local, remote]);
  }
  function tick() {
    void poll();
    timer = later(tick, pollMs);
  }
  return (enabled) => {
    if (enabled === !!request) return;
    if (enabled) tick();
    else {
      cancel(timer);
      request?.abort();
      request = null;
    }
  };
}

export function relativeTime(at, now = Date.now()) {
  const minutes = Math.floor(Math.max(0, now - Date.parse(at)) / 60000);
  if (!Number.isFinite(minutes)) return 'Date unrecorded';
  if (!minutes) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  if (minutes < 1440) return Math.floor(minutes / 60) + ' h ago';
  return Math.floor(minutes / 1440) + ' d ago';
}
