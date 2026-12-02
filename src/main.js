import { featuredEntry, isSurveySlot, selectedEntry } from './atlas.js';
import { sourceLink } from './source-link.js';

import { LiveAtlas, watchAtlas, claimUrl, relativeTime } from './live.js';
import { replayPlayer } from './replay.js';
import { mountPresence } from './presence.js';
import { drawPins } from './chart-pins.js';
import { countLine, countParts, readBoard } from './count-line.js';

const world = new LiveAtlas();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const sitesById = new Map();
let frame = null, projection, peers = [], closed = false, ready = false;
let wanted = !reduced.matches;
let lastDetails, lastRegister, lastAssignments, previousActivity;
const byId = (id) => document.getElementById(id);
const canvas = byId('map');
const context = canvas.getContext('2d');
const worldButton = byId('world');
const focusButton = byId('focus');
const list = byId('entry-list');
const title = byId('light-title');
const tierFilter = byId('tier-filter');
let slots;
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const metrics = new Intl.NumberFormat('en', { maximumFractionDigits: 4 });
const regionName = (country) => names.of(country);
let entries = [];
let selected;
let outline = [];
let markers = [];
let closeUp = false;
let indexUnavailable = false;
// One count line from the desk board read at page load (and again when a new
// contributor's piece is published); without it, only the built part shows.
const words = { built_one: 'lighthouse', built_many: 'lighthouses', item_one: 'entry slot', item_many: 'entry slots' };
const founders = new Set(['l001', 'l002', 'l003']);
let board = null, boardAsked = 0;
function askBoard() {
  boardAsked = Date.now();
  readBoard('lighthouse-atlas').then((next) => { board = next; updateChart(); }).catch(() => {});
}
function showCount(live) {
  byId('count-line').hidden = !live;
  byId('replay-tally').hidden = live;
  if (!live) return;
  const ids = world.lights.map((l) => l.id);
  byId('count-line').textContent = indexUnavailable ? '—' : countLine(countParts(ids, board, founders), words);
  if (board && Date.now() - boardAsked > 60000 && ids.some((id) => board.tickets.has(id) && !board.merged.has(id))) askBoard();
}
const inspect = byId('inspect');
const copy = byId('copy');
const manualLink = byId('manual-link');

function coordinate(value, positive, negative) {
  return `${metrics.format(Math.abs(value))}° ${value >= 0 ? positive : negative}`;
}

function renderDetails(announce = false) {
  const id = location.hash.slice(1);
  const site = (slots || []).find(s => s.id === id) || (frame?.historic.includes(id) && sitesById.get(id));
  selected = site || selectedEntry(entries, location.hash);
  if (!selected) closeUp = false;
  worldButton.setAttribute('aria-pressed', String(!closeUp));
  focusButton.setAttribute('aria-pressed', String(closeUp));
  focusButton.disabled = !Number.isFinite(selected?.longitude);
  for (const link of list.querySelectorAll('a')) {
    if (link.hash === `#${selected?.id}`) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  const key = JSON.stringify([selected,site ? world.status(id) : null,frame?.historic.includes(id),indexUnavailable,
    entries.map(l => [l.id,l.first_lit,l.name])]);
  if (key === lastDetails) return;
  lastDetails = key;
  byId('survey-detail').replaceChildren();
  byId('card-kind').textContent = site ? 'Survey card' : 'Station card';
  if (!selected || site) {
    for (const k of ['light-country','coordinates','station-id','station-context','station-notes','contributor','sources'])
      byId(k).replaceChildren();
    for (const k of ['inspect','copy','manual-link','facts','light-status']) byId(k).hidden = true;
    document.title = 'Lighthouse Atlas · A field guide to coastal lights';
    title.textContent = site?.name || (frame ? 'Before the first station' : indexUnavailable ? 'Records unavailable' : 'The first light is still to come');
    if (site) {
      byId('station-id').textContent = site.id.toUpperCase();
      byId('light-country').textContent = regionName(site.country);
      const historic = frame?.historic.includes(id);
      const state = historic ? 'Historical station' : world.status(id);
      byId('survey-detail').append(chartImage(site.preview),element('p',state,'survey-state'));
      if (!historic) appendSurvey(byId('survey-detail'),site,!player.active && state === 'Open survey');
      if (announce) byId('selection-announcement').textContent = site.name + ' · ' + state;
    }
    return;
  }

  const status = byId('light-status');
  byId('light-country').textContent = regionName(selected.country);
  status.textContent = selected.active ? 'Active' : 'Inactive';
  status.dataset.active = String(selected.active);
  status.hidden = false;
  title.textContent = selected.name;
  document.title = `${selected.name} · Lighthouse Atlas`;
  byId('station-id').textContent = selected.id.toUpperCase();
  inspect.textContent = `Inspect ${selected.name}`;
  inspect.href = `#${selected.id}`;
  inspect.hidden = false;
  copy.hidden = false;
  copy.textContent = 'Copy link';
  manualLink.hidden = true;
  byId('coordinates').textContent = [
    coordinate(selected.latitude, 'N', 'S'), coordinate(selected.longitude, 'E', 'W'),
  ].join('  ·  ');
  byId('facts').hidden = false;
  byId('first-lit').textContent = String(selected.first_lit);
  byId('height').textContent = `${metrics.format(selected.height_m)} m`;
  renderStationNotes(selected);
  byId('contributor').textContent = selected.author === 'unknown'
    ? 'Station contributor’s name unavailable in this index' : `Contributed by ${selected.author}`;
  byId('sources').replaceChildren(...selected.sources.map((value, index) => {
    const url = sourceLink(value);
    const link = document.createElement('a');
    link.href = url.href;
    link.rel = 'noreferrer';
    const host = url.hostname.replace(/^www\./, '');
    link.textContent = host;
    link.setAttribute('aria-label', `Source ${index + 1} from ${host}`);
    const li = document.createElement('li');
    li.append(link);
    return li;
  }));
  if (announce) byId('selection-announcement').textContent = `${selected.name} selected`;
}

function element(tag, text, style) {
  const node = document.createElement(tag);
  if (style) node.className = style;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chartImage(path) {
  const img = element('img');
  img.src = './' + path;
  img.alt = '';
  img.width = 264;
  img.height = 148;
  img.loading = 'lazy';
  return img;
}

function renderStationNotes(station) {
  const section = byId('station-notes');
  const notes = Array.isArray(station.notes) ? station.notes : [];
  section.replaceChildren();
  if (notes.length) section.append(element('h4', station.curated ? 'Curator’s field notes' : 'Field notes'));
  for (const note of notes) {
    if (typeof note !== 'string') continue;
    const [topic, numbers, body] = note.split(' | ');
    if (!body || !numbers) continue;
    const line = element('p');
    line.append(element('strong', topic + ' '), document.createTextNode(body + ' '));
    for (const number of numbers.split(',')) {
      const target = Number(number) - 1;
      if (!Number.isInteger(target) || !station.sources[target]) continue;
      const ref = element('a', '[' + number + ']');
      ref.href = sourceLink(station.sources[target]).href;
      ref.rel = 'noreferrer';
      ref.setAttribute('aria-label', topic + ' source ' + number);
      line.append(ref);
    }
    section.append(line);
  }
  const others = entries.filter((other) => other.id !== station.id);
  const nearestYear = others.sort((a, b) =>
    Math.abs(a.first_lit - station.first_lit) - Math.abs(b.first_lit - station.first_lit))[0];
  const text = byId('station-context');
  text.replaceChildren();
  if (nearestYear) {
    const delta = station.first_lit - nearestYear.first_lit;
    const when = delta === 0 ? 'in the same year as' :
      `${Math.abs(delta)} ${Math.abs(delta) === 1 ? 'year' : 'years'} ${delta < 0 ? 'before' : 'after'}`;
    const link = element('a', nearestYear.name);
    link.href = '#' + nearestYear.id;
    text.append('First lit ' + when + ' ', link, ', its closest contemporary in this register.');
  }
}

function appendSurvey(card,site,open) {
  card.append(element('p',site.tier + ' · ' + (site.effort?.minutes ?? site.minutes) + ' min','slot-effort'));
  if (open) {
    const action = element('a','Claim this spot');
    action.href = claimUrl(site.id);
    card.append(element('p','How it works — reserve this survey on the board and give its instructions to your agent.'), action);
  }
}

function renderAssignments() {
  const value = tierFilter.value;
  const filtered = slots?.filter(slot => world.status(slot.id) === 'Open survey' && (value === 'all' || slot.tier === value));
  const key = JSON.stringify([value,filtered]);
  if (key === lastAssignments) return;
  lastAssignments = key;
  const order = ['showcase','standard','starter'];
  filtered?.sort((a,b) => order.indexOf(a.tier)-order.indexOf(b.tier));
  byId('slot-status').textContent = !filtered ? 'Assignment index unavailable.' :
    filtered.length + ' open ' + (filtered.length === 1 ? 'assignment' : 'assignments');
  byId('slot-list').replaceChildren(...(filtered || []).map(slot => {
    const card = element('li'), link = element('a',slot.name);
    link.href = '#' + slot.id;
    link.onclick = e => { if (!modified(e)) { e.preventDefault(); select(link.hash,true); } };
    const heading = element('h3'); heading.append(link);
    card.append(chartImage(slot.preview),element('p',slot.id + ' / ' + regionName(slot.country),'record-meta'),heading);
    if (slot.summary) card.append(element('p',slot.summary));
    if (slot.needs) {
      const details = element('details'), needs = element('ul');
      for (const line of slot.needs) needs.append(element('li',line));
      details.append(element('summary','Survey requirements'),element('p',slot.effort.why),needs);
      card.append(details);
    }
    appendSurvey(card,slot,true);
    return card;
  }));
}
const modified = e => e.ctrlKey || e.shiftKey || e.metaKey || e.altKey;

function strokeLine(a, b) {
  context.beginPath();
  context.moveTo(...a);
  context.lineTo(...b);
  context.stroke();
}

function draw() {
  if (!context) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (width === 0 || height === 0) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelsAcross = Math.round(width * ratio);
  const pixelsDown = Math.round(height * ratio);
  if (canvas.width !== pixelsAcross || canvas.height !== pixelsDown) {
    canvas.width = pixelsAcross;
    canvas.height = pixelsDown;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const worldScale = Math.min(width / 360, height / 180);
  const scale = closeUp && selected ? worldScale * 12 : worldScale;
  const longitude = closeUp ? selected?.longitude ?? 0 : 0;
  const latitude = closeUp ? selected?.latitude ?? 0 : 0;
  const project = (lon, lat) => [
    width / 2 + (closeUp ? ((lon - longitude + 540) % 360) - 180 : lon) * scale,
    height / 2 + (latitude - lat) * scale,
  ];

  context.strokeStyle = '#385354';
  context.lineWidth = 1;
  for (let lat = -60; lat <= 60; lat += 30) {
    const [, y] = project(0, lat);
    strokeLine([0, y], [width, y]);
  }
  for (let lon = -180; lon < 180; lon += 30) {
    const [x] = project(lon, 0);
    strokeLine([x, 0], [x, height]);
  }

  context.strokeStyle = '#a1b9a7';
  context.lineWidth = closeUp ? 1.6 : 1;
  context.beginPath();
  for (const line of outline) {
    let previousX = null;
    for (const [lon, lat] of line) {
      const [x, y] = project(lon, lat);
      if (previousX === null || Math.abs(previousX - x) > 180 * scale) context.moveTo(x, y);
      else context.lineTo(x, y);
      previousX = x;
    }
  }
  context.stroke();

  if (!closeUp) {
    context.fillStyle = '#a3bcb7';
    context.textAlign = 'center';
    context.font = `italic ${width > 480 ? 14 : 10}px Georgia`;
    for (const [text, lon, lat] of [['Pacific', -134, -12], ['Atlantic', -32, -19], ['Indian', 75, -32]]) {
      context.fillText(text, ...project(lon, lat));
    }
  }

  projection = {scale,longitude,latitude,width,height};
  const built = new Set(entries.map(l => l.id));
  const historical = (frame?.historic || []).map(id => sitesById.get(id)).filter(Boolean);
  const historyIds = new Set(historical.map(site => site.id));
  markers = [...entries, ...(slots || []), ...historical].map(entry => {
    const id = entry.id;
    let kind = 'open';
    let status = world.status(id);
    if (historyIds.has(id)) {
      kind = 'historic';
      status = 'Historical station';
    } else if (built.has(id)) {
      kind = 'built';
      if (frame && !frame.end) status = 'Charted station';
    } else if (world.live.has(id)) {
      kind = world.live.get(id).state === 'claimed' ? 'claimed' : 'checking';
    } else if (world.accepted.has(id)) {
      kind = 'waiting';
    }
    return {entry, status, kind, selected: id === selected?.id, point: project(entry.longitude, entry.latitude)};
  }).filter(({point: [x, y]}) => x >= 0 && x <= width && y >= 0 && y <= height);
  drawPins({layer:byId('map-pins'),context,markers,width,height,
    onSelect:id => select('#'+id,true),onFocus:describePin});
  const pins = byId('map-pins');
  const highlighted = pins.querySelector(':focus') || pins.querySelector('button:hover');
  byId('pin-caption').textContent = highlighted?.title || '';
  drawVisitors(project);
}

function drawVisitors(project) {
  byId('peer-pins').replaceChildren(...peers.map(peer => {
    const [x,y] = project(peer.x,peer.y);
    const marker = element('i',undefined,'peer');
    marker.style.left = x + 'px'; marker.style.top = y + 'px'; marker.title = peer.label;
    return marker;
  }));
}
function closestMarker(event) {
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX-rect.left, y = event.clientY-rect.top;
  let best = 12, match = null;
  for (const m of markers) {
    const d = Math.hypot(x-m.point[0],y-m.point[1]);
    if (d < best) { best=d; match=m.entry; }
  }
  return match;
}

function showMobileProfile() {
  if (selected && location.hash === '#' + selected.id && window.matchMedia('(max-width: 52rem)').matches) {
    title.closest('article').scrollIntoView({ block: 'start' });
  }
}

function select(hash, focus = false) {
  if (location.hash !== hash) history.pushState(null, '', hash);
  renderDetails(!focus);
  draw();
  if (selected) shareSite(selected.id);
  if (focus) title.focus();
  showMobileProfile();
}

function toggleFocus(value) {
  closeUp = value;
  renderDetails();
  draw();
}

async function loadOutline() {
  try {
    const response = await fetch('./src/world-outline.json');
    if (!response.ok) throw new Error('outline unavailable');
    const parsed = await response.json();
    if (!Array.isArray(parsed) || !parsed.length) throw new Error('invalid outline');
    outline = parsed;
    byId('map-status').hidden = true;
  } catch {
    byId('map-status').textContent = 'Coastline unavailable. Browse lighthouse markers or the directory.';
    byId('map-status').hidden = false;
  }
  draw();
}

function updateChart() {
  if (!world.index) return;
  entries = frame?.lights || world.lights;
  const landing = byId('landing');
  if (!landing.hidden && !entries.some(light => light.id === landing.dataset.id)) clearLanding();
  const open = (world.index.slots || []).map(s => ({...sitesById.get(s.id),...s}));
  for (const id of world.removed.keys()) {
    if (isSurveySlot(id) && !open.some(s => s.id === id) && sitesById.has(id)) open.push(sitesById.get(id));
  }
  slots = Array.isArray(world.index.slots) || open.length ? open : undefined;
  if (frame && !frame.end) slots = [];
  indexUnavailable = world.index.fallback && !world.lights.length;
  byId('light-count').textContent = indexUnavailable ? '—' : String(entries.length + (frame?.historic.length || 0));
  const historical = (frame?.historic || []).map(id => sitesById.get(id)).filter(Boolean);
  const countries = new Set([...entries, ...historical].map(station => station.country));
  byId('country-count').textContent = indexUnavailable ? '—' : String(countries.size);
  showCount(!frame || frame.end);
  byId('index-status').hidden = !world.index.fallback && entries.length > 0;
  byId('index-status').textContent = indexUnavailable ? 'The register could not be loaded.' : world.index.fallback ? 'Full index unavailable. Showing available seed entries.' : frame ? 'No published stations at this step.' : 'No stations have been added yet.';
  renderAssignments();
  const key = JSON.stringify(entries);
  if (key !== lastRegister) { renderRegister(); lastRegister = key; }
  renderLead();
  renderDetails();
  draw();
}

// The hero leads with real station charts of built entries: the featured entry
// first, then contributors' newest stations, then the founding ones.
let lastLead;
function renderLead() {
  const lights = world.lights;
  const lead = featuredEntry(lights);
  const rest = lights.filter((l) => l !== lead)
    .sort((a, b) => Number(Boolean(a.curated)) - Number(Boolean(b.curated)) || b.id.localeCompare(a.id));
  const shown = (lead ? [lead, ...rest] : rest).slice(0, 6);
  const key = JSON.stringify(shown.map((l) => [l.id, l.name]));
  if (key === lastLead) return;
  lastLead = key;
  byId('lead-stations').replaceChildren(...shown.map((entry) => {
    const link = element('a');
    link.href = `#${entry.id}`;
    const img = chartImage(`thumbs/${entry.id}.svg`);
    img.loading = 'eager';
    link.append(img, element('span', `${entry.id.toUpperCase()} · ${entry.name}`, 'lead-name'));
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      select(link.hash, true);
    });
    const li = element('li');
    li.append(link);
    return li;
  }));
}

function renderRegister() {
  list.replaceChildren(...entries.map((entry) => {
    const link = document.createElement('a');
    link.href = `#${entry.id}`;
    link.append(chartImage(`thumbs/${entry.id}.svg`));
    for (const [kind, text] of [
      ['meta', `${entry.id} / ${regionName(entry.country)}`], ['name', entry.name],
      ['data', `First lit ${entry.first_lit} · ${entry.height_m} m`], ['by', entry.author === 'unknown' ? 'Station contributor’s name unavailable' : `By ${entry.author}`],
    ]) {
      const field = document.createElement('span');
      field.className = `record-${kind}`;
      field.textContent = text;
      link.append(field);
    }
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      select(link.hash, true);
    });
    const li = document.createElement('li');
    li.append(link);
    return li;
  }));
}
function happening() {
  if (!world.index || player.active) return;
  const data = [];
  const add = (id, name, at) => data.push({ id, name, at, status: world.status(id) });
  for (const slot of slots || []) {
    if (world.live.has(slot.id) || world.accepted.has(slot.id)) {
      add(slot.id, slot.name, world.live.get(slot.id)?.since || world.accepted.get(slot.id)?.at);
    }
  }
  const arrivals = world.lights.map((l) => ({
    id: l.id,
    name: l.name,
    at: world.accepted.get(l.id)?.at || world.observed.get(l.id),
  }))
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || a.id.localeCompare(b.id));
  for (const l of arrivals.slice(0, 5)) add(l.id, l.name, l.at);
  const next = new Map(data.map((l) => [l.id, l.status]));
  const changes = data.filter((l) => previousActivity?.get(l.id) !== l.status).map((l) =>
    l.name + ' · ' + l.status
  );
  if (previousActivity) {
    // Removals and reopened surveys are not announced: a removed station simply leaves the chart.
    if (changes.length) byId('activity-announce').textContent = changes.join('. ');
  }
  previousActivity = next;
  const list = byId('activity-list');
  const existing = new Map([...list.children].map((li) => [li.dataset.id, li]));
  for (const [i, row] of data.entries()) {
    let li = existing.get(row.id);
    if (!li) {
      li = element('li');
      li.dataset.id = row.id;
      const link = element('a', row.name);
      link.href = '#' + row.id;
      link.onclick = (e) => {
        if (!modified(e)) {
          e.preventDefault();
          select(link.hash, true);
        }
      };
      li.append(link, element('small'));
    }
    const text = row.status + ' · ' + relativeTime(row.at);
    if (li.lastChild.textContent !== text) li.lastChild.textContent = text;
    if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
    existing.delete(row.id);
  }
  for (const li of existing.values()) li.remove();
}

const presence = mountPresence((state) => {
  peers = state.peers;
  byId('people-count').textContent = state.count === null
    ? ''
    : state.count + (state.count === 1 ? ' person here' : ' people here');
  draw();
});
function describePin(id) {
  const marker = markers.find((m) => m.entry.id === id);
  byId('pin-caption').textContent = marker ? marker.entry.name + ' · ' + marker.status : '';
  if (marker) shareSite(id);
}
function shareSite(id) {
  const s = entries.find((l) => l.id === id) || sitesById.get(id);
  if (s) presence.move({ x: s.longitude, y: s.latitude, slot: id });
}
function syncReaders() {
  const live = ready && !closed && !document.hidden && !player.active;
  watch(live);
  void presence.enable(live && wanted && !!world.index);
  byId('people').textContent = wanted ? 'Hide visitors' : 'Show visitors';
  byId('people').setAttribute('aria-pressed', String(wanted));
}
let landingTimer;
function clearLanding() {
  clearTimeout(landingTimer);
  byId('landing').hidden = true;
}
function highlightStation(id) {
  const station = entries.find((light) => light.id === id);
  if (!player.active && station) {
    clearLanding();
    const label = byId('landing');
    label.dataset.id = id;
    label.textContent = station.name + ' · ' + world.status(id);
    label.hidden = false;
    landingTimer = setTimeout(clearLanding, 3500);
  }
  if (reduced.matches) return;
  const pin = byId('map-pins').querySelector('[data-id="' + id + '"]');
  pin?.animate([
    { outline: '4px solid #fff5b5', transform: 'translate(-50%,-75%)' },
    { outline: '0 solid transparent', transform: 'translate(-50%,-50%)' },
  ], { duration: 900 });
}
const player = replayPlayer({
  world,
  reduced,
  render: (next, arrival) => {
    frame = next;
    updateChart();
    if (arrival) highlightStation(arrival);
  },
  mode: (active) => {
    clearLanding();
    for (const id of ['happening', 'people', 'people-count']) byId(id).hidden = active;
    document.querySelector('.assignments').hidden = active;
    syncReaders();
  },
});
let initialized = false;
const watch = watchAtlas(world, () => {
  if (!world.index) return;
  const previous = new Set(entries.map((l) => l.id));
  updateChart();
  void player.sync();
  happening();
  syncReaders();
  if (!initialized) {
    initialized = true;
    if (selected && location.hash === '#' + selected.id) shareSite(selected.id);
    showMobileProfile();
  } else if (!player.active) {
    for (const station of entries) if (!previous.has(station.id)) highlightStation(station.id);
  }
});
byId('people').onclick = () => {
  wanted = !wanted;
  syncReaders();
};
reduced.addEventListener('change', () => {
  wanted = !reduced.matches;
  if (reduced.matches) { for (const a of byId('map-pins').getAnimations({ subtree: true })) a.cancel(); }
  syncReaders();
});
document.addEventListener('visibilitychange', syncReaders);
window.addEventListener('pagehide', () => {
  closed = true;
  syncReaders();
});
window.addEventListener('pageshow', () => {
  closed = false;
  syncReaders();
});

tierFilter.addEventListener('change', renderAssignments);
worldButton.addEventListener('click', () => toggleFocus(false));
inspect.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  select(inspect.hash, true);
  if (!window.matchMedia('(max-width: 52rem)').matches) title.closest('article').scrollIntoView({ block: 'center' });
});
copy.addEventListener('click', async () => {
  if (!selected) return;
  const station = selected;
  const url = new URL(`#${station.id}`, location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    if (station !== selected) return;
    copy.textContent = 'Link copied';
    byId('selection-announcement').textContent = `Link copied for ${station.name}`;
  } catch {
    if (station !== selected) return;
    manualLink.hidden = false;
    manualLink.value = url;
    manualLink.focus();
    manualLink.select();
    byId('selection-announcement').textContent = 'Copy the selected station link.';
  }
});
focusButton.addEventListener('click', () => toggleFocus(true));
canvas.addEventListener('pointermove', (event) => {
  canvas.style.cursor = closestMarker(event) ? 'pointer' : 'default';
  if (projection && wanted && !player.active) {
    const r=canvas.getBoundingClientRect(), p=projection;
    presence.move({x:((p.longitude+(event.clientX-r.left-p.width/2)/p.scale+540)%360)-180,
      y:p.latitude-(event.clientY-r.top-p.height/2)/p.scale});
  }
});
canvas.addEventListener('click', (event) => {
  const entry = closestMarker(event);
  if (entry) select(`#${entry.id}`);
});
document.querySelector('.skip').addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  list.focus();
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#entry-list') return;
  renderDetails(true);
  draw();
  if (selected) shareSite(selected.id);
  showMobileProfile();
});

async function start() {
  void loadOutline();
  try {
    const response=await fetch('./src/survey-sites.json',{signal:AbortSignal.timeout(6000)});
    if (response.ok) for (const site of await response.json()) sitesById.set(site.id,site);
  } catch { /* The field register still works without the survey layer. */ }
  ready = true;
  askBoard();
  if (context) new ResizeObserver(draw).observe(canvas);
  syncReaders();
}
void start();
