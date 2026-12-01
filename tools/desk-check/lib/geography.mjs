export const COAST_LIMIT_M = 5000;
export const COPY_LIMIT_M = 200;
export const COAST_VERTEX_BUDGET = 260_000;

const EARTH_RADIUS_M = 6371008.8;
const TO_RAD = Math.PI / 180;
const EPSILON_M = 0.000001;

export const inRange = (x, lower, upper) => Number.isFinite(x) && x >= lower && x <= upper;
export const isPoint = (p) => Array.isArray(p) && p.length === 2 &&
  inRange(p[0], -180, 180) && inRange(p[1], -90, 90);
export const within = (distance, limit) => distance <= limit + EPSILON_M;

function unitVector([lon, lat]) {
  if (Math.abs(lat) === 90) return [0, 0, Math.sign(lat)];
  const lambda = (lon === 180 ? -180 : lon) * TO_RAD;
  const phi = lat * TO_RAD;
  const cos = Math.cos(phi);
  return [cos * Math.cos(lambda), cos * Math.sin(lambda), Math.sin(phi)];
}
const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
const dot = ([a, b, c], [d, e, f]) => a * d + b * e + c * f;

function chord([a, b, c], [d, e, f]) {
  return Math.hypot(a - d, b - e, c - f);
}
function chordMetres(length) {
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, length / 2));
}
export function distanceMetres(a, b) {
  return chordMetres(chord(unitVector(a), unitVector(b)));
}

// Each segment is a minor great-circle arc. The signs select a projected
// foot between the ends. When it falls outside, an endpoint is closest.
function segmentChord(p, a, b, previous, current) {
  const normal = cross(a, b);
  const size = Math.hypot(...normal);
  const endpoints = Math.min(previous, current);
  if (size < 1e-15) {
    if (dot(a, b) < 0) throw new Error('base coastline contains an ambiguous antipodal segment');
    return endpoints;
  }
  if (dot(cross(a, p), normal) < 0 || dot(cross(p, b), normal) < 0) return endpoints;
  const angle = Math.asin(Math.min(1, Math.abs(dot(p, normal) / size)));
  return Math.min(endpoints, 2 * Math.sin(angle / 2));
}

export function coastlineDistanceMetres(point, lines) {
  if (!Array.isArray(lines) || lines.length === 0) throw new Error('base coastline is missing');
  if (lines.length > COAST_VERTEX_BUDGET / 2) throw new Error('coastline too large to verify');

  let vertices = 0;
  let best = Infinity;
  const p = unitVector(point);
  for (const line of lines) {
    if (!Array.isArray(line) || line.length < 2) throw new Error('base coastline has an invalid line');
    vertices += line.length;
    if (vertices > COAST_VERTEX_BUDGET) throw new Error('coastline too large to verify');
  }
  for (const line of lines) {
    let previous = null;
    let previousChord = 0;
    for (const coordinate of line) {
      if (!isPoint(coordinate)) throw new Error('base coastline has an invalid coordinate');
      const current = unitVector(coordinate);
      const currentChord = chord(p, current);
      if (previous) best = Math.min(best, segmentChord(p, previous, current, previousChord, currentChord));
      previous = current;
      previousChord = currentChord;
    }
  }
  return chordMetres(best);
}

export function insideCountry(point, boxes) {
  const [lon, lat] = point;
  if (!Array.isArray(boxes) || boxes.length < 1 || boxes.length > 12 || !boxes.every((box) =>
    Array.isArray(box) && box.length === 4 && isPoint(box.slice(0, 2)) && isPoint(box.slice(2)) &&
    box[0] <= box[2] && box[1] <= box[3])) throw new Error('base country boxes are missing or invalid');
  return boxes.some(([west, south, east, north]) =>
    (Math.abs(lat) === 90 || lon >= west && lon <= east || lon === 180 && west === -180 || lon === -180 && east === 180) &&
    lat >= south && lat <= north);
}
