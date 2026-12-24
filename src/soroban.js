// Optional on-chain mirror of the owner caps (Soroban, testnet only).
//
// The Node server still enforces caps off-chain in src/policy.js — that
// behaviour never changes. When REAP_SOROBAN_CONTRACT_ID is set, the
// server additionally reads the contract's caps over Soroban RPC so a
// judge can compare the two. If the contract can't be read, the server
// falls back to off-chain caps and says so; it never throws here.

import { Account, Contract, Keypair, Networks, TransactionBuilder, rpc, scValToNative } from '@stellar/stellar-sdk';

export const DEFAULT_SOROBAN_RPC_URL = 'https://soroban-testnet.stellar.org';

export function assertTestnetRpcUrl(rpcUrl = DEFAULT_SOROBAN_RPC_URL) {
  let host;
  try { host = new URL(rpcUrl).hostname; } catch { throw new Error('Invalid Soroban RPC URL.'); }
  if (host !== 'soroban-testnet.stellar.org') {
    throw new Error(`Refusing non-testnet Soroban RPC host: ${host}`);
  }
  return true;
}

export function sorobanConfig(env = process.env) {
  return {
    enabled: Boolean(env.REAP_SOROBAN_CONTRACT_ID),
    contractId: env.REAP_SOROBAN_CONTRACT_ID || null,
    rpcUrl: env.SOROBAN_RPC_URL || DEFAULT_SOROBAN_RPC_URL,
  };
}

/** Turn a `get_caps` return value (ScVal struct) into a plain object.
 * Stroops are decimal strings, not BigInts: this object ends up in JSON
 * API responses, and JSON.stringify throws on BigInt values. */
export function parseCapsScVal(scVal) {
  const raw = scValToNative(scVal);
  if (!raw || typeof raw !== 'object') throw new Error('get_caps did not return a struct.');
  const caps = {
    owner: String(raw.owner),
    agent: String(raw.agent),
    enabled: Boolean(raw.enabled),
    thresholdBps: Number(raw.threshold_bps),
    maxUnitsStroops: String(BigInt(raw.max_units)),
    maxProceedsStroops: String(BigInt(raw.max_proceeds)),
    cooldownSecs: Number(raw.cooldown_secs),
  };
  if (!Number.isFinite(caps.thresholdBps) || !Number.isFinite(caps.cooldownSecs)) {
    throw new Error('get_caps returned malformed numeric fields.');
  }
  return caps;
}

/**
 * Read the caps from the deployed contract with a simulated (never
 * submitted) `get_caps` invocation. Throws on any failure; callers
 * should catch and fall back to off-chain caps.
 */
export async function fetchContractCaps({ contractId, rpcUrl = DEFAULT_SOROBAN_RPC_URL, sourcePublicKey, rpcServer }) {
  assertTestnetRpcUrl(rpcUrl);
  if (!contractId) throw new Error('Missing REAP_SOROBAN_CONTRACT_ID.');
  const server = rpcServer || new rpc.Server(rpcUrl);
  const source = new Account(sourcePublicKey || Keypair.random().publicKey(), '0');
  const tx = new TransactionBuilder(source, { networkPassphrase: Networks.TESTNET, fee: '100' })
    .addOperation(new Contract(contractId).call('get_caps'))
    .setTimeout(30)
    .build();
  const simulation = await server.simulateTransaction(tx);
  if (simulation.error) throw new Error(`Soroban simulation failed: ${simulation.error}`);
  const scVal = simulation.result?.retval ?? simulation.result?.result ?? simulation.result;
  if (!scVal) throw new Error('Soroban simulation returned no result.');
  return parseCapsScVal(scVal);
}

/**
 * Never-throwing read for the API: reports the contract caps when the
 * contract is configured and reachable, otherwise says plainly that the
 * off-chain caps are the source of truth for this run.
 */
export async function readContractCaps(config = sorobanConfig({})) {
  if (!config.enabled) {
    return { enabled: false, available: false, caps: null, source: 'off-chain' };
  }
  try {
    const caps = await fetchContractCaps({ contractId: config.contractId, rpcUrl: config.rpcUrl });
    return { enabled: true, available: true, caps, source: 'contract', contractId: config.contractId };
  } catch (err) {
    return {
      enabled: true, available: false, caps: null,
      source: 'off-chain-fallback', contractId: config.contractId,
      error: err.message,
    };
  }
}
