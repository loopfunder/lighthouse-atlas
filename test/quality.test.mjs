import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkWithBase } from '../tools/desk-check/lighthouse.mjs';

const fixture = (kind, id) => JSON.parse(readFileSync(new URL('./fixtures/quality/' + kind + '/' + id + '.json', import.meta.url)));
function run(t, record, peers = []) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-quality-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  for (const peer of peers) writeFileSync(join(dir, peer.id + '.json'), JSON.stringify(peer));
  return checkWithBase(JSON.stringify(record), {itemId:record.id, existingDir:dir});
}

for (const [id, tier, reason] of [['l005','starter',/1 .*topics.*2/],['l016','standard',/2 .*topics.*3/],['l027','showcase',/1 .*corroborated.*2/]]) {
  test(tier + ' admits a researched entry and diagnoses the shortcut', t => {
    const good = run(t, fixture('pass', id));
    assert.equal(good.accepted, true, good.reason);
    assert.match(run(t, fixture('lazy', id)).reason, reason);
  });
}

test('copying the prose with new links and one changed date still fails a distant tower', t => {
  const candidate = fixture('pass','l005');
  const peer = fixture('pass','l027');
  peer.notes = candidate.notes.map(note => note.replace('1752','1759'));
  const result = run(t, candidate, [peer]);
  assert.match(result.reason, /research distance to l027 is \d+\/100, this slot needs 55/);
});

test('historical pages still count towards distance after fragments and link order change', t => {
  const candidate = fixture('pass','l005');
  const archived = readFileSync(new URL('../lights/l001.json', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'atlas-archive-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  writeFileSync(join(dir, 'l001.json'), archived);
  candidate.sources = JSON.parse(archived).sources.reverse().map(url => url + '#references');
  const result = checkWithBase(JSON.stringify(candidate), {itemId:candidate.id, existingDir:dir});
  assert.match(result.reason, /distance to l001 is 0\/100/);
});

test('a matching historical digest exempts only catalogue readback', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-history-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const bytes = readFileSync(new URL('../lights/l001.json', import.meta.url));
  const opts = {itemId:'l001', existingDir:dir, skipId:'l001'};
  assert.equal(checkWithBase(bytes, {...opts, catalogueReadback:true}).accepted, true);
  assert.match(checkWithBase(bytes, opts).reason, /0 research topics/);
  assert.match(checkWithBase(Buffer.concat([bytes,Buffer.from(' ')]), {...opts, catalogueReadback:true}).reason, /0 research topics/);
});

test('a note needs independent references, original wording, and a different topic', t => {
  const entry = fixture('pass','l005');
  for (const [notes, reason] of [
    [[entry.notes[0].replace('1,2','1,1'), entry.notes[1]], /distinct source numbers/],
    [[entry.notes[0].replace('1,2','1,3'), entry.notes[1]], /1 to 2/],
    [[entry.notes[0],entry.notes[1].replace('fabric','history')], /2 notes use history/],
    [[entry.notes[0],entry.notes[0].replace('history','service')], /0 new word pairs/],
    [[entry.notes[0],'service | 1 | This tower flashes.'], /3 words in note 2/],
    [[entry.notes[0],'service | 1 | The light the light the light the light.'], /2 distinct words/],
  ]) assert.match(run(t, {...entry, notes}).reason, reason);
  const padded = {...entry, sources:[...entry.sources,'https://www.nps.gov/other/record']};
  assert.match(run(t, padded).reason, /2 sources attached to a note.*3/);
});

test('a missing quality policy cannot admit an otherwise complete study', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-policy-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const specsDir = join(dir, 'items');
  mkdirSync(specsDir);
  const item = JSON.parse(readFileSync(new URL('../desk/items/l005.json', import.meta.url)));
  delete item.spec.quality;
  writeFileSync(join(specsDir,'l005.json'),JSON.stringify(item));
  const result = checkWithBase(JSON.stringify(fixture('pass','l005')), {itemId:'l005', specsDir});
  assert.match(result.reason, /base item spec/);
});
