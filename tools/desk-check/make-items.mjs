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

const tiers = {
  starter: {
    points: 1, minutes: 12, model: 'light',
    why: 'Locate two independent accounts, verify the tower identity and tie two observations to their pages.',
    min_topics: 2, min_corroborated: 1, min_distance: 35,
  },
  standard: {
    points: 3, minutes: 24, model: 'standard',
    why: 'Reconcile the tower history and measurement across sources, then write and check three distinct observations.',
    min_topics: 3, min_corroborated: 1, min_distance: 45,
  },
  showcase: {
    points: 6, minutes: 45, model: 'heavy',
    why: 'Trace several accounts of the standing tower, resolve dates or dimensions and independently corroborate two notes.',
    min_topics: 4, min_corroborated: 2, min_distance: 55,
  },
};
const files = new Set();
for (const [index, [name, country, longitude, latitude, reference, note, summary]] of catalogue.entries()) {
  const number = index + 1;
  const id = `l${String(number).padStart(3, '0')}`;
  const slotPath = `lights/${id}.json`;
  const tier = number <= 3 ? ['starter', 'standard', 'showcase'][index]
    : number <= 13 ? 'starter' : number <= 23 ? 'standard' : 'showcase';
  const { points, minutes, model, why, min_topics, min_corroborated, min_distance } = tiers[tier];
  const minSources = tier === 'showcase' ? 3 : 2;
  const anchorMax = number <= 13 ? 1200 : 750;
  const quality = { min_topics, min_corroborated, min_distance };
  const notes = `Cover at least ${min_topics} topics in separate notes, with ${min_corroborated} or more notes supported by two publishers each.`;
  const needs = [
    `Report this tower’s position within ${anchorMax} m of its reference and within 5 km of the charted coast.`,
    'Establish the standing tower’s first lighting, structural height in metres and service status.',
    `Cite ${minSources}–6 independent publishers, use one listed trusted host and use every source in a note.`,
    notes,
    'Write 8–45 words per note, at least 6 distinct words and at least 3 word pairs new to this record.',
    'Use each topic once, up to 6 notes. Give the topic, source numbers and one sentence ending in a full stop.',
    `Meet the research distance floor of ${min_distance}/100 against each record, or its own floor if higher.`,
    'Place the pin more than 200 m from every accepted tower. Submit only the assigned JSON, up to 4,096 bytes.',
  ];
  const item = {
    item_id: id,
    title: name,
    brief: `Build the ${tier} record for ${name} (${country}). ${note} ${notes}

Start with ${reference}. Use at least ${minSources} independent publishers. Follow docs/FORMAT.md and docs/QUALITY.md. Save only ${slotPath}, run node tools/desk-check/local.mjs ${slotPath}, and title the pull request ${id}.`,
    acceptance: `For this ${tier} slot, submit ${slotPath}. ${needs.join(' ')} The local check must print ACCEPTED. The check does not open the sources. Verify each fact against the pages you cite.`,
    slot_path: slotPath,
    check_kind: 'auto',
    points: number <= 3 ? 10 : points,
    depends_on: [],
    references: [reference],
    spec: { name, country, anchor: [longitude, latitude], max_anchor_m: anchorMax, min_sources: minSources, quality },
    detail: { summary, tier, effort: { minutes, model, why },
      preview: `thumbs/${number <= 6 ? '' : 'slot-'}${id}.svg`, needs },
  };
  const file = `${id}.json`;
  files.add(file);
  const target = new URL(file, directory);
  const content = `${JSON.stringify(item, null, 2)}\n`;
  if (!check) writeFileSync(target, content);
  else if (readFileSync(target, 'utf8') !== content) throw new Error(`Regenerate desk/items/${file}`);
}
if (check && readdirSync(directory).some((file) => !files.has(file))) throw new Error('Unexpected file in desk/items');
console.log('33 named items across three tiers');
