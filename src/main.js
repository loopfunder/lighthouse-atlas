import { loadAtlas, selectedEntry } from './atlas.js';
import { sourceLink } from './source-link.js';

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
const inspect = byId('inspect');
const copy = byId('copy');
const manualLink = byId('manual-link');

function coordinate(value, positive, negative) {
  return `${metrics.format(Math.abs(value))}° ${value >= 0 ? positive : negative}`;
}

function renderDetails(announce = false) {
  selected = selectedEntry(entries, location.hash);
  worldButton.setAttribute('aria-pressed', String(!closeUp));
  focusButton.setAttribute('aria-pressed', String(closeUp));
  focusButton.disabled = !selected;
  for (const link of list.querySelectorAll('a')) {
    if (link.hash === `#${selected?.id}`) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  if (!selected) {
    title.textContent = indexUnavailable ? 'Records unavailable' : 'The first light is still to come';
    byId('coordinates').textContent = indexUnavailable ? 'Reload the page to try again.' : 'The first contributed tower will appear here, with its measurements and sources.';
    worldButton.disabled = true;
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
    ? 'Contributor credit unavailable in this index' : `Contributed by ${selected.author}`;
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

function renderAssignments() {
  const value = tierFilter.value;
  const filtered = (slots ?? []).filter((slot) => value === 'all' || slot.tier === value);
  const order = ['showcase', 'standard', 'starter'];
  filtered.sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier));
  byId('slot-status').textContent = slots === undefined ? 'Assignment index unavailable.' :
    `${filtered.length} open ${filtered.length === 1 ? 'assignment' : 'assignments'}`;
  byId('slot-list').replaceChildren(...filtered.map((slot) => {
    const card = element('li');
    const details = element('details');
    const requirements = element('ul');
    for (const need of slot.needs) requirements.append(element('li', need));
    details.append(element('summary', 'Survey requirements'), element('p', slot.effort.why), requirements);
    const action = element('a', 'Add this piece with your own agent');
    action.href = 'https://loopfunder.com/help-build/lighthouse-atlas';
    card.append(chartImage(slot.preview),
      element('p', slot.id + ' / ' + regionName(slot.country), 'record-meta'),
      element('h3', slot.name), element('p', slot.summary),
      element('p', `${slot.tier} · ${slot.effort.minutes} min · ${slot.effort.model} model`, 'slot-effort'),
      details, action);
    return card;
  }));
}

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

  markers = entries.map((entry) => ({
    entry, point: project(entry.longitude, entry.latitude),
  })).filter(({ point: [x, y] }) => x >= 0 && x <= width && y >= 0 && y <= height);
  // Place the selected marker last so it stays visible in a cluster.
  for (const marker of markers.filter(({ entry }) => entry !== selected)
    .concat(markers.filter(({ entry }) => entry === selected))) {
    const [x, y] = marker.point;
    const current = marker.entry === selected;
    context.strokeStyle = marker.entry.active ? '#f4c276' : '#d7e7e2';
    context.fillStyle = '#f4c276';
    if (current) {
      context.beginPath();
      context.arc(x, y, 11, 0, 2 * Math.PI);
      context.stroke();
    }
    context.beginPath();
    context.arc(x, y, current ? 4.5 : 3.5, 0, 2 * Math.PI);
    if (marker.entry.active) context.fill();
    else context.stroke();
    const label = marker.entry.id.slice(1);
    context.font = 'bold 11px monospace';
    const labelX = x > width - 40 ? x - 36 : x + 10;
    const labelY = Math.max(1, Math.min(height - 17, y - 17));
    marker.label = [labelX, labelY];
    context.fillStyle = current ? '#f4c276' : '#243f40';
    context.fillRect(labelX, labelY, 25, 16);
    context.fillStyle = current ? '#233b38' : '#e6ebdf';
    context.textAlign = 'center';
    context.fillText(label, labelX + 12.5, labelY + 11.5);
  }
}

function closestMarker(event) {
  const rect = canvas.getBoundingClientRect();
  let best = 20;
  let match = null;
  const localX = event.clientX - rect.left;
  const localY = event.clientY - rect.top;
  for (const { entry, point: [x, y], label: [left, top] } of markers) {
    const distance = Math.hypot(localX - x, localY - y);
    if (localX >= left && localX <= left + 25 && localY >= top && localY <= top + 16) return entry;
    if (distance < best) {
      best = distance;
      match = entry;
    }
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

async function start() {
  void loadOutline();
  const atlas = await loadAtlas();
  entries = atlas.lights;
  slots = atlas.slots;
  renderAssignments();
  indexUnavailable = atlas.fallback && !entries.length;
  byId('light-count').textContent = indexUnavailable ? '—' : String(entries.length);
  byId('country-count').textContent = indexUnavailable ? '—' : String(new Set(entries.map((entry) => entry.country)).size);
  byId('index-status').hidden = !atlas.fallback && entries.length > 0;
  byId('index-status').textContent = indexUnavailable ? 'The register could not be loaded. Try again when connected.' : atlas.fallback ? 'Full index unavailable. Showing available seed entries.' : 'No stations have been added yet.';
  list.replaceChildren(...entries.map((entry) => {
    const link = document.createElement('a');
    link.href = `#${entry.id}`;
    link.append(chartImage(`thumbs/${entry.id}.svg`));
    for (const [kind, text] of [
      ['meta', `${entry.id} / ${regionName(entry.country)}`], ['name', entry.name],
      ['data', `First lit ${entry.first_lit} · ${entry.height_m} m`], ['by', entry.author === 'unknown' ? 'Contributor credit unavailable' : `By ${entry.author}`],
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
  title.tabIndex = -1;
  renderDetails();
  draw();
  showMobileProfile();
  if (context) new ResizeObserver(draw).observe(canvas);
}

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
  showMobileProfile();
});

start();
