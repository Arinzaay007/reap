// Try-an-account: read-only Stellar testnet lookup + capped simulation.
// No keys, no signing, nothing is ever submitted from here. Balances come
// from Horizon testnet; cost basis is NOT on-chain, so the simulation uses
// a cost the visitor enters (or the labelled demo basis) and says so.

import { evaluateTrigger, planHarvest } from './policy.js';

export const TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
export const SAMPLE_ACCOUNT = 'GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI';
export const DEMO_COST_BASIS = 0.2;

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// Stellar StrKey check: base32 decode, version byte 48 (account), CRC16-XModem.
export function isValidStellarAddress(address) {
  if (typeof address !== 'string' || !/^G[A-Z2-7]{55}$/.test(address)) return false;
  let bits = 0; let value = 0; const bytes = [];
  for (const ch of address) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  if (bytes.length !== 35 || bytes[0] !== 48) return false;
  let crc = 0;
  for (const byte of bytes.slice(0, 33)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return bytes[33] === (crc & 0xff) && bytes[34] === ((crc >> 8) & 0xff);
}

export function normaliseBalances(raw = []) {
  return raw.map((b) => ({
    assetType: b.asset_type,
    assetCode: b.asset_type === 'native' ? 'XLM' : (b.asset_code || 'UNKNOWN'),
    assetIssuer: b.asset_issuer || null,
    balance: Number(b.balance),
  })).filter((b) => Number.isFinite(b.balance));
}

export async function fetchAccountBalances(address, { fetchImpl = globalThis.fetch, horizonUrl = TESTNET_HORIZON } = {}) {
  if (!isValidStellarAddress(address)) {
    const err = new Error('That is not a valid Stellar account address (it should start with G and be 56 characters).');
    err.status = 400; throw err;
  }
  let res;
  try {
    res = await fetchImpl(`${horizonUrl}/accounts/${encodeURIComponent(address)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
  } catch {
    const err = new Error('Could not reach Horizon testnet just now. Try again in a moment.');
    err.status = 502; throw err;
  }
  if (res.status === 404) {
    const err = new Error('Account not found on Stellar testnet — it may be unfunded, or this is a mainnet address. REAP only reads testnet.');
    err.status = 404; throw err;
  }
  if (!res.ok) {
    const err = new Error(`Horizon testnet returned HTTP ${res.status}.`);
    err.status = 502; throw err;
  }
  const body = await res.json();
  return normaliseBalances(body.balances || []);
}

export function pickBalance(balances, assetCode) {
  if (!balances.length) return null;
  if (assetCode) {
    const wanted = String(assetCode).trim().toUpperCase();
    return balances.find((b) => b.assetCode.toUpperCase() === wanted) || null;
  }
  // Prefer the largest non-native holding; fall back to native XLM.
  const nonNative = balances.filter((b) => b.assetType !== 'native' && b.balance > 0);
  const pool = nonNative.length ? nonNative : balances;
  return [...pool].sort((a, b) => b.balance - a.balance)[0];
}

/**
 * Simulate what REAP would do with this account inside the owner's caps.
 * Pure function: no network, no signing, nothing sent.
 */
export function simulateTryAccount({ address, balances, policy, costBasisPerUnit, currentPrice, assetCode = null, costSource = 'visitor-entered' }) {
  const picked = pickBalance(balances, assetCode);
  const base = {
    simulated: true, nothingSent: true, network: 'testnet', address,
    balances, caps: policy, costBasisPerUnit, currentPrice, costSource,
    costBasisNote: 'Cost basis is not stored on-chain. This simulation uses the cost shown, entered by you or the labelled demo basis — it is not read from the account.',
  };
  if (!picked || picked.balance <= 0) {
    return { ...base, ok: false, reason: assetCode ? `No ${String(assetCode).toUpperCase()} balance on this account.` : 'No positive balance on this account to simulate with.' };
  }
  const decision = evaluateTrigger({ policy, costBasisPerUnit, currentPrice });
  const plan = decision.trigger
    ? planHarvest({ policy, unitsHeld: picked.balance, costBasisPerUnit, currentPrice })
    : { blocked: true, reason: decision.reason };
  const wouldHarvest = Boolean(decision.trigger && !plan.blocked);
  return {
    ...base, ok: true,
    asset: { code: picked.assetCode, issuer: picked.assetIssuer, unitsHeld: picked.balance },
    drawdownPct: decision.drawdownPct,
    wouldHarvest,
    reason: wouldHarvest
      ? `Drawdown ${decision.drawdownPct.toFixed(2)}% meets the ${policy.thresholdPct}% threshold. Inside the caps, REAP would sell and buy back — simulated here, nothing sent.`
      : plan.reason,
    harvest: wouldHarvest ? {
      sellUnits: plan.sellUnits,
      proceeds: plan.proceedsXlm,
      bookedLoss: plan.bookedLossXlm,
      unitsKeptAfterBuyBack: picked.balance,
      cappedBy: plan.sellUnits < picked.balance ? 'owner caps (max units / max proceeds)' : 'full balance',
    } : null,
  };
}
