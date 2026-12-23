// File persistence for the proof log (data/proof-log.json, gitignored).
// The log is only ever appended to; a corrupt file is rejected loudly
// rather than silently discarding history.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createProofLog, verifyProofLog } from './proof.js';

export function loadProofLog(filePath) {
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!Array.isArray(raw)) throw new Error('Proof log file is not an array.');
    const verification = verifyProofLog(raw);
    if (!verification.ok) throw new Error(`Proof log failed verification at entry ${verification.badIndex}.`);
    return createProofLog(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return createProofLog();
    throw err;
  }
}

export function saveProofLog(filePath, proofLog) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(proofLog.entries(), null, 2)}\n`, 'utf8');
}
