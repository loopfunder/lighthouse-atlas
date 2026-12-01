#!/usr/bin/env node
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const desk = new URL('../../desk/', import.meta.url);
const directory = new URL('items/', desk);
const catalogue = JSON.parse(readFileSync(new URL('catalogue.json', desk), 'utf8'));
const check = process.argv.includes('--check');
if (catalogue.length !== 33 || new Set(catalogue.map(([name]) => name)).size !== 33) {
  throw new Error('Expected 33 unique, named lighthouse assignments');
}
if (!check) mkdirSync(directory, { recursive: true });

const files = new Set();
for (const [index, [name, country, longitude, latitude, reference, note]] of catalogue.entries()) {
  const number = index + 1;
  const id = `l${String(number).padStart(3, '0')}`;
  const slotPath = `lights/${id}.json`;
  const points = number <= 13 ? 10 : number <= 23 ? 20 : 30;
  const minSources = points === 30 ? 3 : 2;
  const anchorMax = points === 10 ? 1200 : 750;
  const tier = number <= 3 ? 'Atlas seed' : points === 10 ? 'A warm-up' :
    points === 20 ? 'Corroborate the record' : 'Research three sources';
  const item = {
    item_id: id,
    title: name,
    brief: `${tier}. Document ${name} (${country}) in ${slotPath}. ${note}

Start with ${reference}. Use at least ${minSources} sources from distinct publishers, including one trusted host. Follow docs/FORMAT.md. Save only ${slotPath}, run node tools/desk-check/local.mjs ${slotPath}, and title the pull request ${id}.`,
    acceptance: `One new JSON file at ${slotPath} (at most 4,096 bytes), with ${minSources} or more citations from distinct publishers and coordinates within ${anchorMax} m of the item reference point, 5 km of the charted coast and outside the merged records' 200 m exclusion zones. The local check must print ACCEPTED. The check does not open the sources: make sure they are independent and support the tower identity, country, position, first lighting, tower height and service status.`,
    slot_path: slotPath,
    check_kind: 'auto',
    points,
    depends_on: [],
    references: [reference],
    spec: { name, country, anchor: [longitude, latitude], max_anchor_m: anchorMax, min_sources: minSources },
  };
  const file = `${id}.json`;
  files.add(file);
  const target = new URL(file, directory);
  const content = `${JSON.stringify(item, null, 2)}\n`;
  if (!check) writeFileSync(target, content);
  else if (readFileSync(target, 'utf8') !== content) throw new Error(`Regenerate desk/items/${file}`);
}
if (check && readdirSync(directory).some((file) => !files.has(file))) throw new Error('Unexpected file in desk/items');
console.log('33 items, including 30 open assignments in three tiers');
