import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, nativeToScVal } from '@stellar/stellar-sdk';
import {
  sorobanConfig, assertTestnetRpcUrl, parseCapsScVal, readContractCaps,
} from '../src/soroban.js';
import { createApp } from '../src/server.js';

test('soroban mirror is off by default and enabled by contract id', () => {
  assert.deepEqual(sorobanConfig({}), {
    enabled: false, contractId: null, rpcUrl: 'https://soroban-testnet.stellar.org',
  });
  const cfg = sorobanConfig({ REAP_SOROBAN_CONTRACT_ID: 'CABC123' });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.contractId, 'CABC123');
});

test('only the testnet Soroban RPC host is accepted', () => {
  assert.equal(assertTestnetRpcUrl('https://soroban-testnet.stellar.org'), true);
  assert.throws(() => assertTestnetRpcUrl('https://soroban-mainnet.stellar.org'), /non-testnet/);
  assert.throws(() => assertTestnetRpcUrl('not a url'), /Invalid/);
});

test('parseCapsScVal maps a get_caps struct into plain values', () => {
  const owner = Keypair.random().publicKey();
  const agent = Keypair.random().publicKey();
  const scVal = nativeToScVal({
    owner, agent, enabled: true, threshold_bps: 1500,
    max_units: 1000000000, max_proceeds: 500000000, cooldown_secs: 3600,
  }, { type: 'struct' });
  const caps = parseCapsScVal(scVal);
  assert.equal(caps.owner, owner);
  assert.equal(caps.agent, agent);
  assert.equal(caps.enabled, true);
  assert.equal(caps.thresholdBps, 1500);
  assert.equal(caps.maxUnitsStroops, '1000000000');
  assert.equal(caps.maxProceedsStroops, '500000000');
  assert.equal(caps.cooldownSecs, 3600);
});

test('parsed caps survive JSON serialization (the /api/soroban response path)', () => {
  const owner = Keypair.random().publicKey();
  const agent = Keypair.random().publicKey();
  const scVal = nativeToScVal({
    owner, agent, enabled: true, threshold_bps: 1500,
    max_units: 1000000000, max_proceeds: 500000000, cooldown_secs: 3600,
  }, { type: 'struct' });
  // JSON.stringify throws on BigInt values; the API must never 500 on a
  // successful contract read, so stroops travel as strings.
  const roundTripped = JSON.parse(JSON.stringify(parseCapsScVal(scVal)));
  assert.deepEqual(roundTripped, {
    owner, agent, enabled: true, thresholdBps: 1500,
    maxUnitsStroops: '1000000000', maxProceedsStroops: '500000000', cooldownSecs: 3600,
  });
});

test('readContractCaps reports off-chain when unconfigured', async () => {
  const result = await readContractCaps(sorobanConfig({}));
  assert.deepEqual(result, { enabled: false, available: false, caps: null, source: 'off-chain' });
});

test('readContractCaps falls back (never throws) on a non-testnet RPC URL', async () => {
  const result = await readContractCaps(sorobanConfig({
    REAP_SOROBAN_CONTRACT_ID: 'CABC123',
    SOROBAN_RPC_URL: 'https://soroban-mainnet.stellar.org',
  }));
  assert.equal(result.enabled, true);
  assert.equal(result.available, false);
  assert.equal(result.caps, null);
  assert.equal(result.source, 'off-chain-fallback');
  assert.match(result.error, /non-testnet/);
});

async function withApp(t, state) {
  const server = createApp(state);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('/api/soroban reports disabled state without a contract id', async (t) => {
  const base = await withApp(t, { soroban: sorobanConfig({}) });
  const body = await (await fetch(`${base}/api/soroban`)).json();
  assert.equal(body.enabled, false);
  assert.equal(body.source, 'off-chain');
});

test('/api/soroban falls back instead of 500-ing when the RPC is unusable', async (t) => {
  const base = await withApp(t, {
    soroban: sorobanConfig({
      REAP_SOROBAN_CONTRACT_ID: 'CABC123',
      SOROBAN_RPC_URL: 'https://soroban-mainnet.stellar.org',
    }),
  });
  const res = await fetch(`${base}/api/soroban`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.available, false);
  assert.equal(body.source, 'off-chain-fallback');
});

test('fetchContractCaps builds a Contract.call op and reads simulation retval (SDK 17 shape)', async () => {
  const { fetchContractCaps } = await import('../src/soroban.js');
  const owner = Keypair.random().publicKey();
  const agent = Keypair.random().publicKey();
  const retval = nativeToScVal({
    owner, agent, enabled: true, threshold_bps: 1500,
    max_units: 1000000000, max_proceeds: 500000000, cooldown_secs: 3600,
  }, { type: 'struct' });
  let seenTx = null;
  const rpcServer = {
    async simulateTransaction(tx) {
      seenTx = tx;
      return { result: { retval, auth: [] } };
    },
  };
  const caps = await fetchContractCaps({
    contractId: 'CD7FTTVSFM33CXET44NG23TPJOHDQ7A7YDACUCQA7UDC2UFRREDOMUPM',
    rpcServer,
  });
  assert.equal(caps.thresholdBps, 1500);
  assert.equal(caps.maxUnitsStroops, '1000000000');
  assert.equal(seenTx.operations.length, 1);
  assert.equal(seenTx.operations[0].type, 'invokeHostFunction');
});
