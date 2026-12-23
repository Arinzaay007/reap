import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProofLog } from '../src/proof.js';
import { loadProofLog, saveProofLog } from '../src/store.js';

test('proof log persists and reloads with verification', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reap-'));
  const file = join(dir, 'nested', 'proof-log.json');
  const log = createProofLog();
  log.append({ type: 'harvest', status: 'simulated', bookedLossXlm: 20, simulated: true });
  saveProofLog(file, log);

  const reloaded = loadProofLog(file);
  assert.equal(reloaded.count(), 1);
  assert.equal(reloaded.entries()[0].bookedLossXlm, 20);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).length, 1);
});

test('missing proof file starts empty; corrupt chain is rejected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reap-'));
  assert.equal(loadProofLog(join(dir, 'nope.json')).count(), 0);

  const file = join(dir, 'proof-log.json');
  const log = createProofLog();
  log.append({ type: 'evaluation', status: 'no-trigger' });
  saveProofLog(file, log);
  const tampered = JSON.parse(readFileSync(file, 'utf8'));
  tampered[0].status = 'harvest';
  writeFileSync(file, JSON.stringify(tampered));
  assert.throws(() => loadProofLog(file), /verification/);
});
