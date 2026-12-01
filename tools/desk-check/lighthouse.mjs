#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { decodeUtf8, finish, readBoundedFile, safeText, summary } from './lib/common.mjs';
import { parseStrictJson } from './lib/strict-json.mjs';
import {
  COAST_LIMIT_M, COPY_LIMIT_M, coastlineDistanceMetres, distanceMetres, inRange, insideCountry, isPoint, within,
} from './lib/geography.mjs';
import { sourceLink } from '../../src/source-link.js';

export const MAX_BYTES = 4096;
export const MAX_RECORDS = 33;
export const STAGE = 'lighthouse';
export const ID = /^l0(?:0[1-9]|[12][0-9]|3[0-3])$/;
const FILE = /^l0(?:0[1-9]|[12][0-9]|3[0-3])\.json$/;
const COUNTRY = /^[A-Z]{2}$/;
const NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'’()&-]{0,89}$/u;
const FIELDS = ['id', 'name', 'country', 'latitude', 'longitude', 'first_lit', 'height_m', 'active', 'sources'];
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const reject = (reason, itemId) => ({ stage: STAGE, accepted: false, item_id: itemId, reason });
const isObject = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);

export function readRecordFile(path) {
  return readBoundedFile(path, MAX_BYTES, 'entry');
}

export function parseRecord(data, expectedId) {
  if (typeof data !== 'string' && !Buffer.isBuffer(data)) throw new Error('entry must be UTF-8 JSON');
  if (data.length > MAX_BYTES || Buffer.byteLength(data) > MAX_BYTES) {
    throw new Error(`entry too large to verify (maximum ${MAX_BYTES} bytes)`);
  }
  if (data.length === 0) throw new Error('entry is empty');
  const decoded = decodeUtf8(Buffer.isBuffer(data) ? data : Buffer.from(data));
  if (decoded.reason) throw new Error(decoded.reason);

  let record;
  try {
    record = parseStrictJson(decoded.text, { maxDepth: 2, maxLength: MAX_BYTES });
  } catch (e) {
    throw new Error(`invalid JSON: ${e.message}`);
  }
  if (!isObject(record)) throw new Error('entry must be a JSON object');
  const fieldCount = FIELDS.length + Number(Object.hasOwn(record, 'notes'));
  if (Object.keys(record).length !== fieldCount || !FIELDS.every((key) => Object.hasOwn(record, key))) {
    throw new Error(`use exactly these fields: ${FIELDS.join(', ')}, notes`);
  }
  if (typeof record.id !== 'string' || !ID.test(record.id) || record.id !== expectedId) {
    throw new Error('id must match the assigned slot (l001 through l033)');
  }
  if (!validName(record.name)) throw new Error('use the exact lighthouse name printed in the item');
  if (typeof record.country !== 'string' || !COUNTRY.test(record.country)) throw new Error('country must be a two-letter uppercase country code');
  if (!inRange(record.latitude, -90, 90)) throw new Error('latitude must be a number from -90 to 90');
  if (!inRange(record.longitude, -180, 180)) throw new Error('longitude must be a number from -180 to 180');
  if (!Number.isInteger(record.first_lit) || !inRange(record.first_lit, 1500, 2026)) {
    throw new Error('first_lit must be a whole year from 1500 to 2026');
  }
  if (!inRange(record.height_m, 1, 150)) throw new Error('height_m must be a number from 1 to 150 metres');
  if (typeof record.active !== 'boolean') throw new Error('active must be true or false');
  if (!Array.isArray(record.sources) || !inRange(record.sources.length, 2, 6)) throw new Error('sources must contain 2 to 6 links');
  if (Object.hasOwn(record, 'notes')) parseNotes(record);
  return record;
}

function validName(name) {
  return typeof name === 'string' && NAME.test(name) && name === name.trim() && name.normalize('NFC') === name;
}

const TOPICS = new Set(['history', 'position', 'fabric', 'optics', 'service', 'access']);
const wordsIn = (text) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function shortfall(label, count, required) {
  if (count < required) throw new Error(`${count} ${label}, this slot needs at least ${required} (add ${required - count})`);
}

function parseNotes(record) {
  const lines = record.notes;
  if (!Array.isArray(lines) || lines.length > 6) throw new Error('notes must be an array with at most 6 topic lines');
  const topics = new Set();
  const cited = new Set();
  const phrases = new Set();
  let corroborated = 0;
  for (const [i, line] of lines.entries()) {
    const parts = typeof line === 'string' ? line.split(' | ') : [];
    const [topic, refs, prose] = parts;
    if (parts.length !== 3 || !TOPICS.has(topic) || !/^[1-6](?:,[1-6]){0,5}$/.test(refs)) {
      throw new Error(`note ${i+1} needs topic | source numbers | sentence as in docs/QUALITY.md`);
    }
    if (topics.has(topic)) throw new Error(`2 notes use ${topic}; use one note per topic`);
    topics.add(topic);
    const indices = refs.split(',').map(Number);
    if (indices.some(n => n > record.sources.length) || new Set(indices).size !== indices.length) {
      throw new Error(`note ${i+1} needs distinct source numbers from 1 to ${record.sources.length}`);
    }
    for (const n of indices) cited.add(n);
    if (indices.length > 1) corroborated++;
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,;:()'’“”"\-–—%°/]*[.]$/u.test(prose)) {
      throw new Error(`note ${i+1} needs plain text ending with a full stop`);
    }
    const words = wordsIn(prose);
    if (words.length > 45) throw new Error(`note ${i+1} has ${words.length} words; remove ${words.length-45} to reach 45`);
    shortfall(`words in note ${i+1}`, words.length, 8);
    shortfall(`distinct words in note ${i+1}`, new Set(words).size, 6);
    const pairs = new Set(words.slice(1).map((word, j) => words[j] + ' ' + word));
    const fresh = [...pairs].filter(pair => !phrases.has(pair)).length;
    shortfall(`new word pairs in note ${i+1}`, fresh, 3);
    for (const pair of pairs) phrases.add(pair);
  }
  return { topics:topics.size, cited:cited.size, corroborated, phrases };
}

function documentSet(record) {
  return new Set(record.sources.map(source => {
    const url = sourceLink(source);
    if (!url) throw new Error('base atlas has an invalid source page');
    return url.hostname.replace(/^www\./, '') + url.pathname.replace(/\/+$/, '') + url.search;
  }));
}

// Sørensen-Dice distance on sets, ignoring citation order and page fragments.
function distanceScore(a, b) {
  let shared = 0;
  for (const key of a) if (b.has(key)) shared++;
  return 100 * (1 - 2 * shared / (a.size + b.size));
}

function checkQuality(record, quality, existing) {
  const profile = parseNotes({...record, notes:record.notes ?? []});
  shortfall('research topics', profile.topics, quality.min_topics);
  shortfall('corroborated notes', profile.corroborated, quality.min_corroborated);
  shortfall('sources attached to a note', profile.cited, record.sources.length);
  const pages = documentSet(record);
  for (const peer of existing) {
    const pageDistance = distanceScore(pages, documentSet(peer));
    const score = peer.notes ?
      0.8 * distanceScore(profile.phrases, parseNotes(peer).phrases) + 0.2 * pageDistance :
      pageDistance;
    const points = Math.floor(score + 1e-8);
    const required = Math.max(quality.min_distance, peer.minDistance ?? 0);
    if (points < required) {
      throw new Error(`research distance to ${peer.id} is ${points}/100, this slot needs ${required} (short by ${required-points}); use independent tower-specific evidence`);
    }
  }
}

function readLegacy(specsDir) {
  const entries = JSON.parse(readBoundedFile(join(specsDir, '..', 'legacy.json'), 4096, 'base legacy list'));
  if (!Array.isArray(entries) || entries.length > MAX_RECORDS) throw new Error('base legacy list is invalid');
  const hashes = new Map();
  for (const entry of entries) {
    if (!isObject(entry) || !ID.test(entry.id) || typeof entry.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(entry.sha256) || hashes.has(entry.id)) throw new Error('base legacy list is invalid');
    hashes.set(entry.id, entry.sha256);
  }
  return hashes;
}

function validateSpec(spec) {
  if (!isObject(spec) || !validName(spec.name) ||
      typeof spec.country !== 'string' || !COUNTRY.test(spec.country) || !isPoint(spec.anchor) ||
      !Number.isInteger(spec.max_anchor_m) || !inRange(spec.max_anchor_m, 1, 2000) ||
      !isObject(spec.quality) ||
      !Number.isInteger(spec.quality.min_topics) || !inRange(spec.quality.min_topics, 2, 6) ||
      !Number.isInteger(spec.quality.min_corroborated) || !inRange(spec.quality.min_corroborated, 1, spec.quality.min_topics) ||
      !Number.isInteger(spec.quality.min_distance) || !inRange(spec.quality.min_distance, 1, 100) ||
      !Number.isInteger(spec.min_sources) || !inRange(spec.min_sources, 2, 6)) {
    throw new Error('base item spec is missing or invalid; ask the creator to fix it');
  }
}

export function validateSources(sources, trusted, minSources) {
  if (sources.length < minSources) throw new Error(`sources must contain at least ${minSources} links for this item`);
  if (!isObject(trusted) || !Object.keys(trusted).length ||
      !Object.values(trusted).every((publisher) => typeof publisher === 'string' && publisher.trim().length > 0)) throw new Error('base trusted host list is missing or invalid');

  const publishers = new Set();
  let hasTrusted = false;
  for (const [i, source] of sources.entries()) {
    const link = sourceLink(source);
    if (!link) throw new Error(`sources[${i}] must be a direct https page or document URL with a public DNS host (no credentials or port, max 512 characters); see the URL rules in docs/FORMAT.md`);
    const host = link.hostname;
    const normalizedHost = host.replace(/^www\./, '');
    const trustedPublisher = Object.hasOwn(trusted, host) ? trusted[host] : null;
    const key = trustedPublisher ?? trusted[normalizedHost] ?? trusted['www.' + normalizedHost] ?? normalizedHost;
    if (publishers.has(key)) throw new Error('sources must be from distinct publishers; find another source');
    publishers.add(key);
    hasTrusted ||= Boolean(trustedPublisher);
  }
  if (!hasTrusted) throw new Error('at least one source must use an exact trusted host listed in desk/geography.json');
}

export function checkLighthouse(data, { expectedId, spec, policy, coast, existing, historical = false } = {}) {
  try {
    const record = parseRecord(data, expectedId);
    validateSpec(spec);
    if (record.name !== spec.name) throw new Error('name must exactly match the lighthouse named by this item');
    if (record.country !== spec.country) throw new Error(`country must be ${spec.country} for this item`);
    const point = [record.longitude, record.latitude];
    if (!insideCountry(point, policy?.countries?.[record.country])) {
      throw new Error('coordinates fall outside the base country box; check the longitude sign and coordinate order');
    }
    if (!within(distanceMetres(point, spec.anchor), spec.max_anchor_m)) {
      throw new Error(`coordinates are more than ${spec.max_anchor_m} m from the reference location for this lighthouse`);
    }
    validateSources(record.sources, policy.trusted, historical ? 2 : spec.min_sources);
    if (!Array.isArray(existing)) throw new Error('base entries are required for the copy check');
    if (existing.length > MAX_RECORDS) throw new Error('base entries too large to verify');
    for (const entry of existing) {
      if (!entry || typeof entry.id !== 'string' || !ID.test(entry.id) || !isPoint([entry.longitude, entry.latitude])) {
        throw new Error('base atlas has an invalid entry; ask the creator to fix it');
      }
      if (entry.id === expectedId) throw new Error('this slot already has a base entry');
      if (within(distanceMetres(point, [entry.longitude, entry.latitude]), COPY_LIMIT_M)) {
        throw new Error(`location is within ${COPY_LIMIT_M} m of merged entry ${entry.id}; check you are documenting the assigned tower`);
      }
    }
    const distance = coastlineDistanceMetres(point, coast);
    if (!within(distance, COAST_LIMIT_M)) {
      throw new Error(`coordinates are more than ${COAST_LIMIT_M / 1000} km from the bundled coastline; verify the tower's position`);
    }
    if (!historical) checkQuality(record, spec.quality, existing);
    const stats = {
      country: record.country, first_lit: record.first_lit, height_m: record.height_m,
      active: record.active, coast_m: Math.round(distance), sources: record.sources.length,
    };
    const status = stats.active ? 'active' : 'inactive';
    return {
      stage: STAGE, accepted: true, item_id: expectedId, stats,
      summary: `${expectedId} (${stats.country}, first lit ${stats.first_lit}, ${stats.height_m} m, ${status}, ${stats.coast_m} m from coast, ${stats.sources} sources)`,
    };
  } catch (e) {
    return reject(safeText(e.message), expectedId);
  }
}

export function loadSpec(specsDir, id) {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('use a valid slot id (l001 through l033)');
  let item;
  try {
    item = JSON.parse(readFileSync(join(specsDir, `${id}.json`), 'utf8'));
  } catch {
    throw new Error(`could not read the base item spec for ${id}`);
  }
  if (!isObject(item) || item.item_id !== id || item.slot_path !== `lights/${id}.json` || item.check_kind !== 'auto') {
    throw new Error(`base item ${id} has a mismatched id, slot path or check setting`);
  }
  validateSpec(item.spec);
  return item.spec;
}

const digest = data => createHash('sha256').update(data).digest('hex');

function loadExisting(dir, skipId, legacy, specsDir) {
  const names = readdirSync(dir).filter((name) => FILE.test(name)).sort();
  return names.filter((name) => name !== `${skipId}.json`).map((name) => {
    try {
      const data = readRecordFile(join(dir, name));
      const peer = parseRecord(data, basename(name, '.json'));
      if (legacy.get(peer.id) !== digest(data)) {
        if (!peer.notes) throw new Error('unlisted historical record');
        peer.minDistance = loadSpec(specsDir, peer.id).quality.min_distance;
      }
      return peer;
    } catch {
      throw new Error(`base entry ${name} is invalid; ask the creator to fix it`);
    }
  });
}

export function checkWithBase(data, { itemId, root = ROOT, specsDir = join(root, 'desk', 'items'),
  existingDir = join(root, 'lights'), skipId, catalogueReadback = false } = {}) {
  try {
    const spec = loadSpec(specsDir, itemId);
    const policy = JSON.parse(readFileSync(join(root, 'desk', 'geography.json'), 'utf8'));
    let coast;
    try {
      coast = JSON.parse(gunzipSync(readFileSync(join(root, 'desk', 'coastline.json.gz')),
        { maxOutputLength: 5 * 1024 * 1024 }));
    } catch (error) {
      if (error.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('base coastline too large to verify (maximum 5 MiB expanded)');
      throw new Error('base coastline could not be loaded; ask the creator to fix it');
    }
    const legacy = readLegacy(specsDir);
    const existing = loadExisting(existingDir, skipId, legacy, specsDir);
    // Only registry publication sets catalogueReadback. Local checks also ignore the candidate path.
    const historical = catalogueReadback && skipId === itemId && legacy.get(itemId) === digest(data);
    return checkLighthouse(data, { expectedId: itemId, spec, policy, coast, existing, historical });
  } catch (e) {
    return reject(safeText(e.message), itemId);
  }
}

function main() {
  let out;
  let itemId;
  let verdict;
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: { gate: { type: 'string' }, out: { type: 'string' }, id: { type: 'string' },
        existing: { type: 'string' }, specs: { type: 'string' } },
    });
    out = values.out;
    if (values.gate) {
      const gate = JSON.parse(readFileSync(values.gate, 'utf8'));
      itemId = gate.item_id;
      if (typeof itemId !== 'string' || !ID.test(itemId) || gate.path !== `lights/${itemId}.json`) {
        throw new Error('gate verdict has a mismatched item id or slot path');
      }
      if (gate.kind === 'remove') {
        verdict = { stage: STAGE, kind: 'remove', accepted: true, item_id: itemId,
          summary: `removal of lights/${itemId}.json by the desk` };
      } else if (gate.kind === 'add') {
        if (gate.file !== 'submission.json' || !out || !values.existing || !values.specs) {
          throw new Error('gate check needs submission.json, --out, --existing and --specs');
        }
        verdict = checkWithBase(readRecordFile(join(dirname(values.gate), gate.file)), {
          itemId, specsDir: values.specs, existingDir: values.existing,
        });
      } else {
        throw new Error('gate verdict has an unknown kind');
      }
    } else {
      if (positionals.length !== 1) throw new Error('usage: node tools/desk-check/lighthouse.mjs <entry.json> [--id l004] [--existing lights] [--specs desk/items]');
      const [file] = positionals;
      itemId = values.id ?? basename(file, '.json');
      const existingDir = resolve(values.existing ?? join(ROOT, 'lights'));
      const skipId = resolve(file) === join(existingDir, `${itemId}.json`) ? itemId : undefined;
      verdict = checkWithBase(readRecordFile(file), { itemId, specsDir: values.specs, existingDir, skipId });
    }
  } catch (e) {
    verdict = reject(safeText(e.message), itemId);
  }
  summary(`### desk-check\n\n` + `    ${safeText(verdict.summary ?? verdict.reason)}`);
  process.exitCode = finish(out, verdict);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
