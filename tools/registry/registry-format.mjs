#!/usr/bin/env node
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Build the static atlas from the files and their most recent adding commits.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ID, parseRecord, readRecordFile } from '../desk-check/lighthouse.mjs';
import { sourceLink } from '../../src/source-link.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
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
  return addedCredit("lights/" + file, cwd);
}

export function main() {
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
