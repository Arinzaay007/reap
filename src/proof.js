// Append-only proof log.
// Two hashes are kept strictly separate:
//  - `logHash`  : SHA-256 over the entry + its predecessor. Proves the local
//                 log has not been edited after the fact. NOT a chain hash.
//  - stellar*Hash: real Stellar transaction hashes, only when a testnet
//                 execution actually submitted one. null for simulations.

import { createHash } from 'node:crypto';

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function hashEntry(entry, prevHash) {
  // logHash itself must never be part of the hashed payload.
  const { logHash: _ignored, ...rest } = entry;
  return createHash('sha256').update(canonicalJson({ ...rest, prevHash })).digest('hex');
}

export function createProofLog(seedEntries = []) {
  const entries = seedEntries.map((e) => ({ ...e }));

  return {
    entries() { return entries.map((e) => ({ ...e })); },
    count() { return entries.length; },
    last() { return entries.length ? entries[entries.length - 1] : null; },
    /** Append an entry; assigns id + prevHash + logHash. Returns the stored entry. */
    append(entry) {
      const prevHash = entries.length ? entries[entries.length - 1].logHash : 'GENESIS';
      const stored = {
        id: `run-${String(entries.length + 1).padStart(3, '0')}`,
        ts: entry.ts || new Date().toISOString(),
        prevHash,
        ...entry,
      };
      stored.logHash = hashEntry(stored, prevHash);
      entries.push(stored);
      return stored;
    },
  };
}

/** Recompute the whole chain. Returns { ok, badIndex? }. */
export function verifyProofLog(entries) {
  let prevHash = 'GENESIS';
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.prevHash !== prevHash) return { ok: false, badIndex: i };
    if (entry.logHash !== hashEntry(entry, prevHash)) return { ok: false, badIndex: i };
    prevHash = entry.logHash;
  }
  return { ok: true };
}

export function stellarExpertTxUrl(hash) {
  return hash ? `https://stellar.expert/explorer/testnet/tx/${hash}` : null;
}
