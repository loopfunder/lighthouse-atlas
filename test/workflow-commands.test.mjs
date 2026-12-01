import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { checkWithBase } from '../tools/desk-check/lighthouse.mjs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const checker = 'tools/desk-check/lighthouse.mjs';
const final = 'tools/desk-check/final.mjs';
const seed = JSON.parse(readFileSync(join(root, 'test/fixtures/seeds/l001.json')));
const dir = join(root, 'scratch');
const verdictAt = (out) => JSON.parse(readFileSync(join(out, 'verdict.json'), 'utf8'));
const gate = { kind: 'add', file: 'submission.json', path: 'lights/l001.json', item_id: 'l001' };

function withScratch(t) {
  mkdirSync(dir, { recursive: true });
  const out = mkdtempSync(join(dir, 'cli-test-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  return out;
}
function node(script, args, env) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, env, encoding: 'utf8' });
}
function check(out, existing, extra = []) {
  return node(checker, ['--gate', join(out, 'gate.json'), '--existing', existing, '--specs',
    'desk/items', '--out', out, ...extra], { ...process.env, GITHUB_STEP_SUMMARY: join(out, 'summary.md') });
}
function finish(out, stage = 'lighthouse') {
  return node(final, ['--out', out, '--stage', stage]);
}
function write(out, file, data) {
  writeFileSync(join(out, file), JSON.stringify(data));
}

test('the checker and final stage require a genuine accepted verdict from the trusted base', (t) => {
  const out = withScratch(t);
  const existing = join(out, 'existing');
  mkdirSync(existing);
  assert.equal(finish(out).status, 1);
  write(out, 'gate.json', gate);
  write(out, 'submission.json', seed);
  const success = check(out, existing);
  assert.equal(success.status, 0, success.stderr + success.stdout);
  assert.match(success.stdout, /ACCEPTED: l001 \(US, first lit 1870/);
  assert.equal(verdictAt(out).stage, 'lighthouse');
  assert.equal(finish(out).status, 0);
  assert.equal(finish(out, 'gate').status, 1);

  // A nearby record blocks even when it has another slot and another name.
  write(existing, 'l002.json', { ...seed, id: 'l002', name: 'Different Lighthouse' });
  const duplicate = check(out, existing);
  assert.match(duplicate.stdout, /200 m.*l002/);
  assert.equal(duplicate.status, 1);
  assert.equal(finish(out).status, 1);

  write(existing, 'l002.json', { id: 'l002' });
  assert.match(check(out, existing).stdout, /base entry l002.json is invalid/);
  rmSync(join(existing, 'l002.json'));

  // The fake item and its valid-looking slot cannot replace desk/items on base.
  mkdirSync(join(out, 'desk', 'items'), { recursive: true });
  const fake = JSON.parse(readFileSync(join(root, 'desk/items/l001.json')));
  fake.spec.name = 'Substitute Lighthouse';
  write(join(out, 'desk/items'), 'l001.json', fake);
  write(out, 'submission.json', { ...seed, name: 'Substitute Lighthouse' });
  assert.match(check(out, existing).stdout, /match the lighthouse/);
  assert.equal(finish(out).status, 1);
});

test('gate metadata cannot select a different path or record and removal needs no blob', (t) => {
  const out = withScratch(t);
  for (const fields of [
    { kind: 'other' }, { file: '../l001.json' }, { item_id: '../l001' }, { path: 'lights/l002.json' },
  ]) {
    write(out, 'gate.json', { ...gate, ...fields });
    const result = check(out, 'lights');
    assert.equal(result.status, 1, JSON.stringify(fields));
    assert.equal(verdictAt(out).accepted, false);
    assert.equal(finish(out).status, 1);
  }
  write(out, 'gate.json', { kind: 'remove', path: gate.path, item_id: gate.item_id });
  assert.match(check(out, 'lights').stdout, /ACCEPTED: removal of lights\/l001\.json by the desk/);
  assert.equal(verdictAt(out).kind, 'remove');
  assert.equal(finish(out).status, 0);
});

test('direct invocation rejects symlinks, extra bytes and absent base specs', (t) => {
  const out = withScratch(t);
  const slot = join(out, 'l001.json');
  symlinkSync(join(root, 'lights/l001.json'), slot);
  assert.match(node(checker, [slot]).stdout, /REJECTED:/);
  rmSync(slot);
  writeFileSync(slot, Buffer.alloc(4097));
  assert.match(node(checker, [slot]).stdout, /too large to verify/);
  write(out, 'l001.json', seed);
  assert.match(node(checker, [slot, '--specs', join(out, 'missing')]).stdout, /base item spec/);
  assert.match(node(checker, [slot, '--id', '../x']).stdout, /valid slot id/);
  assert.match(node(checker, [slot]).stdout, /slot already has a base entry/);
});

test('the maximum-size record still needs to obey all validation rules', (t) => {
  const out = withScratch(t);
  const existing = join(out, 'existing');
  mkdirSync(existing);
  write(out, 'gate.json', gate);
  const source = JSON.stringify(seed);
  writeFileSync(join(out, 'submission.json'), source.padEnd(4096));
  assert.equal(check(out, existing).status, 0);
  writeFileSync(join(out, 'submission.json'), source.padEnd(4097));
  assert.match(check(out, existing).stdout, /too large to verify/);
  assert.equal(finish(out).status, 1);
});

test('gate CLI bounds the change-list file before inspecting the repository', (t) => {
  const out = withScratch(t);
  const changes = join(out, 'changes');
  writeFileSync(changes, Buffer.alloc(4097));
  const result = node('tools/desk-check/gate.mjs', ['--repo', join(out, 'unused'), '--name-status', changes,
    '--project', 'desk/project.json', '--out', out]);
  assert.equal(result.status, 1);
  assert.match(verdictAt(out).reason, /change list too large to verify/);
});

test('file size is checked before reading sparse submissions', (t) => {
  const out = withScratch(t);
  const file = join(out, 'l001.json');
  writeFileSync(file, '');
  truncateSync(file, 64 * 1024 * 1024);
  const run = node(checker, [file]);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /entry too large to verify/);
});

test('coastline decompression cap is inclusive at five MiB', (t) => {
  const root = withScratch(t);
  const existingDir = join(root, 'lights');
  mkdirSync(join(root, 'desk'));
  mkdirSync(existingDir);
  writeFileSync(join(root, 'desk', 'geography.json'), readFileSync('desk/geography.json'));
  const coast = JSON.stringify([[[seed.longitude,seed.latitude], [seed.longitude,seed.latitude]]]);
  for (const extra of [0,1]) {
    writeFileSync(join(root, 'desk', 'coastline.json.gz'), gzipSync(coast.padEnd(5*1024*1024 + extra)));
    const result = checkWithBase(JSON.stringify(seed), { root, itemId: seed.id, specsDir: 'desk/items', existingDir });
    assert.equal(result.accepted, extra === 0, result.reason);
    if (extra) assert.match(result.reason, /coastline too large to verify/);
  }
});
