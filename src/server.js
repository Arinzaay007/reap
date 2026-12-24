// Web server: static UI from public/, small JSON API, no framework.
// State is in memory; proof log persists to data/proof-log.json.

import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_POLICY, validatePolicy } from './policy.js';
import { createPriceFeed } from './prices.js';
import { computePosition } from './position.js';
import { createProofLog, verifyProofLog, stellarExpertTxUrl } from './proof.js';
import { loadProofLog, saveProofLog } from './store.js';
import { runAgent } from './agent.js';
import { RECORDED_RUNS } from './evidence.js';
import { sorobanConfig, readContractCaps } from './soroban.js';
import { fetchAccountBalances, simulateTryAccount, DEMO_COST_BASIS } from './try-account.js';
import {
  createSimulatedExecutor, createTestnetOfferExecutor, getStellarConfig, assertTestnetOnly,
} from './stellar.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');
const PROOF_FILE = join(ROOT, 'data', 'proof-log.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export function createState(env = process.env, { proofFile = PROOF_FILE } = {}) {
  const stellarConfig = getStellarConfig(env);
  const proofLog = existsSync(proofFile) ? loadProofLog(proofFile) : createProofLog();
  return {
    policy: { ...DEFAULT_POLICY },
    feed: createPriceFeed({ env }),
    executor: stellarConfig.mode === 'testnet'
      ? buildTestnetExecutor(env, stellarConfig)
      : createSimulatedExecutor(),
    stellarConfig,
    proofLog,
    position: { units: 1000, costBasisPerUnit: 0.2 },
    soroban: sorobanConfig(env),
    lastRunAt: null,
    persist: () => { try { saveProofLog(proofFile, proofLog); } catch { /* persistence is best-effort; the in-memory log remains authoritative for this process */ } },
  };
}

function buildTestnetExecutor(env, config) {
  try {
    return createTestnetOfferExecutor({
      secretKey: config.secretKey,
      horizonUrl: config.horizonUrl,
      assetCode: config.assetCode,
      assetIssuer: config.assetIssuer,
      sellPriceXlm: config.sellPriceXlm,
      buyMaxPriceXlm: config.buyMaxPriceXlm,
    });
  } catch (err) {
    // Unconfigured testnet mode: keep a placeholder that always fails loudly.
    // The agent records such attempts as blocked — never as simulations.
    return {
      kind: 'testnet-unconfigured',
      async sell() { throw new Error(`Testnet executor unconfigured: ${err.message}`); },
      async buyBack() { throw new Error(`Testnet executor unconfigured: ${err.message}`); },
    };
  }
}

export function stateView(state) {
  const currentPrice = state.feed.currentPrice();
  const position = computePosition({ ...state.position, currentPrice, thresholdPct: state.policy.thresholdPct });
  const last = state.proofLog.last();
  return {
    policy: state.policy,
    position,
    feed: state.feed.snapshot ? state.feed.snapshot() : {
      label: state.feed.label, source: state.feed.source,
      simulated: state.feed.simulated === true, currentPrice,
      history: state.feed.history(24),
    },
    execution: {
      mode: state.stellarConfig.mode,
      configured: state.stellarConfig.configured,
      executor: state.executor.kind,
      testnetOnly: true,
      network: 'testnet',
    },
    lastRunAt: state.lastRunAt,
    proof: {
      count: state.proofLog.count(),
      verified: verifyProofLog(state.proofLog.entries()).ok,
      lastRun: last ? {
        id: last.id, ts: last.ts, type: last.type, status: last.status,
        bookedLossXlm: last.bookedLossXlm ?? null,
        stellarSellHash: last.stellarSellHash ?? null,
        stellarBuyBackHash: last.stellarBuyBackHash ?? null,
      } : null,
    },
    asset: { code: state.stellarConfig.assetCode || 'DEMO', issuer: state.stellarConfig.assetIssuer || null, demoPosition: !state.stellarConfig.hasAsset },
    // On-chain mirror of the caps, when REAP_SOROBAN_CONTRACT_ID is set.
    // Off-chain policy above remains the source of truth for decisions.
    soroban: state.soroban ? { enabled: state.soroban.enabled, contractId: state.soroban.contractId } : { enabled: false, contractId: null },
  };
}

export function serialiseRun(run) {
  return {
    ...run,
    sellExpertUrl: stellarExpertTxUrl(run.stellarSellHash),
    buyBackExpertUrl: stellarExpertTxUrl(run.stellarBuyBackHash),
  };
}

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; if (data.length > 64_000) reject(new Error('Body too large.')); });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid JSON.')); }
    });
    req.on('error', reject);
  });
}

export function createHandler(state = createState()) {
  return async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
      if (url.pathname === '/api/health') {
        return json(res, 200, { ok: true, network: 'testnet', mode: state.stellarConfig.mode, time: new Date().toISOString() });
      }
      if (url.pathname === '/api/state' && req.method === 'GET') {
        await state.feed.refresh?.();
        return json(res, 200, stateView(state));
      }
      if (url.pathname === '/api/evidence' && req.method === 'GET') {
        // Recorded run, kept separate from the live proof log.
        return json(res, 200, { network: 'testnet', runs: RECORDED_RUNS });
      }
      if (url.pathname === '/api/soroban' && req.method === 'GET') {
        // Optional on-chain caps mirror. Falls back to off-chain caps
        // (and says so) when unconfigured or unreachable — never throws.
        return json(res, 200, await readContractCaps(state.soroban || sorobanConfig({})));
      }
      if (url.pathname === '/api/proof' && req.method === 'GET') {
        const entries = state.proofLog.entries();
        return json(res, 200, { count: entries.length, verified: verifyProofLog(entries).ok, entries: entries.map(serialiseRun) });
      }
      if (url.pathname === '/api/try-account' && req.method === 'POST') {
        const body = await readBody(req);
        const address = String(body.address || '').trim();
        const cost = Number(body.costBasisPerUnit);
        const costBasisPerUnit = Number.isFinite(cost) && cost > 0 ? cost : DEMO_COST_BASIS;
        const priceIn = Number(body.currentPrice);
        await state.feed.refresh?.();
        const currentPrice = Number.isFinite(priceIn) && priceIn > 0 ? priceIn : state.feed.currentPrice();
        try {
          const balances = await fetchAccountBalances(address, { fetchImpl: state.tryAccountFetch || globalThis.fetch });
          return json(res, 200, simulateTryAccount({
            address, balances, policy: state.policy, costBasisPerUnit, currentPrice,
            assetCode: body.assetCode || null,
            costSource: Number.isFinite(cost) && cost > 0 ? 'visitor-entered' : 'demo basis (0.20) — cost basis is not on-chain',
          }));
        } catch (err) {
          return json(res, err.status || 502, { ok: false, simulated: true, nothingSent: true, error: err.message });
        }
      }
      if (url.pathname === '/api/policy' && req.method === 'POST') {
        const result = validatePolicy(await readBody(req));
        if (!result.ok) return json(res, 400, { ok: false, errors: result.errors });
        state.policy = result.policy;
        return json(res, 200, { ok: true, policy: state.policy });
      }
      if (url.pathname === '/api/price/tick' && req.method === 'POST') {
        await state.feed.tick();
        return json(res, 200, stateView(state));
      }
      if (url.pathname === '/api/run' && req.method === 'POST') {
        const body = await readBody(req).catch(() => ({}));
        await state.feed.refresh?.();
        const { decision, run, position } = await runAgent({
          policy: state.policy,
          feed: state.feed,
          executor: state.executor,
          proofLog: state.proofLog,
          position: state.position,
          lastRunAt: state.lastRunAt,
          tick: body.tick === true,
        });
        state.position = position;
        if (run.type === 'harvest') state.lastRunAt = run.ts;
        state.persist();
        return json(res, 200, { ok: true, decision, run: serialiseRun(run), position: state.position });
      }
      if (url.pathname.startsWith('/api/')) return json(res, 404, { ok: false, error: 'Not found.' });

      // Static files, with a path-traversal guard.
      const PAGE_ROUTES = ['/', '/position', '/runs', '/try', '/verify', '/setup'];
      const requested = PAGE_ROUTES.includes(url.pathname) ? '/index.html' : url.pathname;
      const filePath = normalize(join(PUBLIC_DIR, requested));
      if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) {
        return json(res, 404, { ok: false, error: 'Not found.' });
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
      res.end(readFileSync(filePath));
    } catch (err) {
      json(res, 500, { ok: false, error: err.message });
    }
  };
}

export function createApp(state = createState()) {
  return createServer(createHandler(state));
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  assertTestnetOnly();
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, '0.0.0.0', () => {
    console.log(`REAP listening on http://0.0.0.0:${port} (Stellar testnet only)`);
  });
}
