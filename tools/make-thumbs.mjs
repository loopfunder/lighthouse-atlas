// Regional survey plates. The scale is shared by every station on the register.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const coord = (value, plus, minus) => Math.abs(value).toFixed(2) + '° ' + (value < 0 ? minus : plus);

function shorePath(lines, lon, lat) {
  // Local equirectangular projection, four chart units per km. Rounded coordinates
  // combine vertices that would draw in the same pixel even on the full-size plate.
  const east = 4 * 111.195 * Math.cos(lat * Math.PI / 180);
  const north = 4 * 111.195;
  const marks = [];
  for (const line of lines) {
    let previous = null;
    let drawing = false;
    for (const [x, y] of line) {
      const point = [Math.round(98 + (x - lon) * east), Math.round(61 - (y - lat) * north)];
      if (previous && (previous[0] !== point[0] || previous[1] !== point[1])) {
        // Keep crossings with both endpoints outside the frame, including peninsulas.
        const visible = Math.min(previous[0], point[0]) <= 199 && Math.max(previous[0], point[0]) >= 0 &&
          Math.min(previous[1], point[1]) <= 119 && Math.max(previous[1], point[1]) >= 0;
        if (visible) {
          if (!drawing) marks.push('M' + previous.join(' '));
          marks.push('L' + point.join(' '));
        }
        drawing = visible;
      }
      previous = point;
    }
  }
  return marks.join('');
}

export function renderPlate(item, light, coast) {
  const [lon, lat] = light ? [light.longitude, light.latitude] : item.spec.anchor;
  const caption = light ? (light.active ? 'IN SERVICE' : 'INACTIVE') : item.detail.tier.toUpperCase();
  const coastPath = shorePath(coast, lon, lat);
  const title = escape(light?.name ?? item.title);
  // The right-hand column is a measuring rule. The bracket records structural
  // height on a common 150 m scale. Empty brackets are intentionally unsized.
  const bracket = light ? Math.max(1, light.height_m / 150 * 63) : 52;
  const top = 91 - bracket;
  // The open station has no surveyed height. Draw its lantern in broken lines,
  // separate from the measuring scale used for recorded structures.
  const scale = light
    ? `<path d="M214 28v63m0-63h4m-4 21h4m-4 21h4m-4 21h4" fill="none" stroke="#b1ac94"/>
<path d="M220 91h25m-13 0V${top.toFixed(1)}m-6 0h12" fill="none" stroke="#87613c" stroke-width="2"/>`
    : '<path d="M214 91h34m-29 0 6-40h12l6 40m-20-40h16m-13-2v-9h10v9m-13-10 8-7 8 7z" fill="none" stroke="#87613c" stroke-width="1.7" stroke-dasharray="4 2"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="264" height="148" viewBox="0 0 264 148" role="img">
<title>${title} · ${caption}</title>
<defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#466567" stroke-width=".8"/></pattern><clipPath id="chart"><rect width="198" height="118"/></clipPath></defs>
<rect width="264" height="148" fill="#203e42"/>
<g clip-path="url(#chart)"><rect width="198" height="118" fill="url(#grid)"/><path d="${coastPath}" fill="none" stroke="#c6d8c6" stroke-width="1.6" stroke-linejoin="round"/>
<circle cx="98" cy="61" r="12" fill="none" stroke="#f2c77b"${light ? '' : ' stroke-dasharray="3 3"'}/>
<circle cx="98" cy="61" r="4" fill="${light?.active ? '#f2c77b' : '#203e42'}" stroke="#f2c77b" stroke-width="1.8"/>
<path d="M8 107v4h40v-4" fill="none" stroke="#e2eadb"/><text x="9" y="103" font-family="monospace" font-size="11" stroke="#203e42" stroke-width="3" paint-order="stroke" fill="#f1f3e3">10 km</text></g>
<rect x="198" width="66" height="118" fill="#e9e2cf"/><g fill="#2c4946" font-family="monospace" text-anchor="middle">
<text x="231" y="19" font-size="13">${item.spec.country}</text>
${scale}
<text x="231" y="110" font-size="14">${light ? light.height_m + ' m' : 'SURVEY'}</text></g>
<rect y="118" width="264" height="30" fill="#162e32"/>
<g font-family="monospace" fill="#f9edd1"><text x="7" y="137" font-size="14">${coord(lat, 'N', 'S')} · ${coord(lon, 'E', 'W')}</text><text x="257" y="137" text-anchor="end" font-size="14">${light ? light.first_lit : caption}</text></g></svg>\n`;
}

export function plateFiles(item, light, coast) {
  const id = item.item_id;
  const path = `thumbs/${id}.svg`;
  const slotPath = `thumbs/slot-${id}.svg`;
  const files = new Map();
  if (![path, slotPath].includes(item.detail.preview)) throw new Error('Unexpected preview path for ' + id);
  if (light) files.set(path, renderPlate(item, light, coast));
  if (!light) files.set(slotPath, renderPlate(item, null, coast));
  // Preserve desk URLs as slots fill and reopen.
  if (!files.has(item.detail.preview)) files.set(item.detail.preview, [...files.values()][0]);
  return files;
}

export function makeThumbs(items, lights, { cwd = root, check = false } = {}) {
  const coast = JSON.parse(gunzipSync(readFileSync(join(cwd, 'desk/coastline.json.gz')), { maxOutputLength: 5 * 1024 * 1024 }));
  if (!check) mkdirSync(join(cwd, 'thumbs'), { recursive: true });
  for (const item of items) {
    const light = lights.find((light) => light.id === item.item_id);
    for (const [path, svg] of plateFiles(item, light, coast)) {
      if (Buffer.byteLength(svg) >= 20000) throw new Error(path + ' exceeds the plate size budget');
      if (check) {
        if (readFileSync(join(cwd, path), 'utf8') !== svg) throw new Error(path + ' is out of date');
      } else writeFileSync(join(cwd, path), svg);
    }
  }
}

export function readItems() {
  return readdirSync(join(root, 'desk/items')).filter((file) => /^l\d{3}\.json$/.test(file)).sort()
    .map((file) => read(join(root, 'desk/items', file)));
}

if (import.meta.main) {
  const lights = readdirSync(join(root, 'lights')).filter((name) => /^l\d{3}\.json$/.test(name))
    .map((file) => read(join(root, 'lights', file)));
  makeThumbs(readItems(), lights, { check: process.argv.includes('--check') });
}
