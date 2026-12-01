import { loadAtlas, selectedEntry } from './atlas.js';
import { sourceLink } from './source-link.js';

const byId = (id) => document.getElementById(id);
const canvas = byId('map');
const context = canvas.getContext('2d');
const worldButton = byId('world');
const focusButton = byId('focus');
const list = byId('entry-list');
const title = byId('light-title');
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const metrics = new Intl.NumberFormat('en', { maximumFractionDigits: 4 });
const regionName = (country) => names.of(country);
let entries = [];
let selected;
let outline = [];
let markers = [];
let closeUp = false;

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
    title.textContent = 'No entries available';
    return;
  }

  const status = byId('light-status');
  byId('light-country').textContent = regionName(selected.country);
  status.textContent = selected.active ? 'Active' : 'Inactive';
  status.dataset.active = String(selected.active);
  status.hidden = false;
  title.textContent = selected.name;
  byId('coordinates').textContent = [
    coordinate(selected.latitude, 'N', 'S'), coordinate(selected.longitude, 'E', 'W'),
  ].join('  ·  ');
  byId('facts').hidden = false;
  byId('first-lit').textContent = String(selected.first_lit);
  byId('height').textContent = `${metrics.format(selected.height_m)} m`;
  byId('contributor').textContent = `Contributed by ${selected.author}`;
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

  context.strokeStyle = '#36525b';
  context.lineWidth = 1;
  for (let lat = -60; lat <= 60; lat += 30) {
    const [, y] = project(0, lat);
    strokeLine([0, y], [width, y]);
  }
  for (let lon = -180; lon < 180; lon += 30) {
    const [x] = project(lon, 0);
    strokeLine([x, 0], [x, height]);
  }

  context.strokeStyle = '#8faeaa';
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
  }
}

function closestMarker(event) {
  const rect = canvas.getBoundingClientRect();
  let best = 20;
  let match = null;
  for (const { entry, point: [x, y] } of markers) {
    const distance = Math.hypot(event.clientX - rect.left - x, event.clientY - rect.top - y);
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
  } catch {
    byId('map-status').textContent = 'Coastline unavailable. Browse lighthouse markers or the directory.';
    byId('map-status').hidden = false;
  }
}

async function start() {
  const [atlas] = await Promise.all([loadAtlas(), loadOutline()]);
  entries = atlas.lights;
  byId('light-count').textContent = String(entries.length);
  byId('country-count').textContent = String(new Set(entries.map((entry) => entry.country)).size);
  if (atlas.fallback) {
    byId('index-status').textContent = entries.length ? 'Full index unavailable. Showing available seed entries.' : 'The atlas index could not be loaded.';
    byId('index-status').hidden = false;
  }
  list.replaceChildren(...entries.map((entry) => {
    const link = document.createElement('a');
    link.href = `#${entry.id}`;
    link.textContent = entry.name;
    const label = document.createElement('small');
    label.textContent = entry.country;
    label.setAttribute('aria-label', regionName(entry.country));
    link.append(label);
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

worldButton.addEventListener('click', () => toggleFocus(false));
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
