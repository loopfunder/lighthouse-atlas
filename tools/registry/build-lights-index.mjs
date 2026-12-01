#!/usr/bin/env node
// Build the static atlas from the files and their most recent adding commits.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ID, parseRecord, readRecordFile } from '../desk-check/lighthouse.mjs';
import { sourceLink } from '../../src/source-link.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NOREPLY_RE = /^(?:[0-9]+\+)?([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})@users\.noreply\.github\.com$/i;
const DESK_APP_RE = /^\d+\+loopfunder-desk\[bot\]@users\.noreply\.github\.com$/;
const BUILDER_LINE_RE = /^Builder: ~([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})$/;

export function handleFrom({ email, name }) {
  const m = NOREPLY_RE.exec(email ?? '');
  if (m) return m[1].toLowerCase();
  if (typeof name === 'string' && HANDLE_RE.test(name)) return name.toLowerCase();
  return null;
}

export function authorFrom({ email, name, message }) {
  if (DESK_APP_RE.test(email ?? '')) {
    for (const line of String(message ?? '').split(/\r?\n/)) {
      const m = BUILDER_LINE_RE.exec(line);
      if (m) return `~${m[1].toLowerCase()}`;
    }
  }
  return handleFrom({ email, name });
}

// git log output, one record per adding commit ("e-mail NUL name NUL message RS"), newest first
// (--topo-order: a commit is listed before its ancestors whatever its date says). The commit that
// added the file as it exists now is the first record.
export function parseLog(out) {
  const records = String(out).split('\x1e').map((r) => r.replace(/^\n/, '')).filter((r) => r.trim());
  const newest = records[0];
  if (!newest) return {};
  const [email, name, message] = newest.split('\0');
  return { email, name, message };
}

const SEED_AUTHOR = 'msanchezgrice';

export function buildLightsIndex(entries) {
  const lights = [];
  const skipped = [];
  for (const entry of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = entry.file.replace(/\.json$/, '');
    try {
      const record = parseRecord(entry.text, id);
      if (!record.sources.every(sourceLink)) throw new Error('invalid source link');
      const author = authorFrom(entry) ?? (/^l00[1-3]$/.test(id) ? SEED_AUTHOR : 'unknown');
      lights.push({ ...record, author });
    } catch (error) {
      skipped.push({ file: entry.file, reason: error.message });
    }
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-lights-index.mjs', lights }, skipped };
}

export function addedBy(file, cwd = ROOT) {
  try {
    return parseLog(execFileSync('git', ['log', '--topo-order', '--diff-filter=A',
      '--format=%ae%x00%an%x00%B%x1e', '--', `lights/${file}`],
    { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch {
    return {};
  }
}

function main() {
  const dir = join(ROOT, 'lights');
  const files = readdirSync(dir).filter((name) => name.endsWith('.json') && ID.test(name.slice(0, -5)));
  const entries = files.map((file) => ({
    file, text: readRecordFile(join(dir, file)),
    ...(process.argv.includes('--no-history') ? {} : addedBy(file)),
  }));
  const { index, skipped } = buildLightsIndex(entries);
  if (skipped.length) {
    for (const { file, reason } of skipped) console.error(`${file}: ${reason}`);
    process.exitCode = 1;
    return;
  }
  const content = `${JSON.stringify(index, null, 2)}\n`;
  const target = join(dir, 'index.json');
  let previous;
  try {
    previous = readFileSync(target, 'utf8');
  } catch {}
  if (process.argv.includes('--check') && previous !== content) {
    console.error('lights/index.json is out of date');
    process.exitCode = 1;
  } else if (previous !== content) {
    writeFileSync(target, content);
  }
  console.log(`lights/index.json: ${index.lights.length} entries`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
