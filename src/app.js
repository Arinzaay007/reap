import express from "express";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_POLICY, evaluatePosition } from "./policy.js";
import { DEMO_POSITION, planHarvest, simulatedRun } from "./harvest.js";
import { RECORDED_RUNS } from "./evidence.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function createApp({ dataDir = join(root, "data"), testnetHarvest = null } = {}) {
  const app = express();
  app.use(express.json());
  app.use(express.static(join(root, "public")));
  const runsFile = join(dataDir, "runs.json");
  const loadRuns = () => {
    let local = [];
    try { if (existsSync(runsFile)) local = JSON.parse(readFileSync(runsFile, "utf8")); } catch { local = []; }
    const seen = new Set(local.map(r => r.sellTx).filter(Boolean));
    return [...local, ...RECORDED_RUNS.filter(r => !seen.has(r.sellTx))]
      .sort((a, b) => new Date(b.at) - new Date(a.at));
  };
  const saveRun = (run) => {
    mkdirSync(dataDir, { recursive: true });
    let local = [];
    try { if (existsSync(runsFile)) local = JSON.parse(readFileSync(runsFile, "utf8")); } catch { local = []; }
    local.push(run);
    writeFileSync(runsFile, JSON.stringify(local, null, 2));
  };

  app.get("/api/state", (req, res) => {
    const runs = loadRuns();
    res.json({
      product: "REAP",
      network: "Stellar testnet",
      priceFeed: "simulated",
      position: { ...DEMO_POSITION, asset: "REAP (demo asset)", priceFeed: "simulated" },
      policy: DEFAULT_POLICY,
      evaluation: evaluatePosition({ ...DEMO_POSITION, policy: DEFAULT_POLICY }),
      totals: {
        runs: runs.length,
        realTestnetRuns: runs.filter(r => !r.simulated).length,
        bookedLossUsd: runs.reduce((s, r) => s + (r.bookedLossUsd || 0), 0),
      },
      demoHarvestMode: testnetHarvest ? "testnet" : "simulated",
      runs,
    });
  });

  // Demo trigger. Public deployment: simulated only, labelled, no hashes.
  // Real testnet only when the server was started with keys + opt-in
  // (server.js wires testnetHarvest in that case). Never mainnet.
  app.post("/api/demo-harvest", async (req, res) => {
    const runs = loadRuns();
    const last = runs.find(r => !r.recorded);
    const plan = planHarvest({ lastRunAt: last ? new Date(last.at).getTime() : null });
    if (!plan.evaluation.shouldHarvest) return res.json({ ok: false, reason: "below threshold — no harvest", plan });
    if (!plan.caps.allowed) return res.status(429).json({ ok: false, reason: plan.caps.reasons.join(", "), plan });
    try {
      const run = testnetHarvest ? await testnetHarvest(plan) : simulatedRun(plan);
      saveRun(run);
      res.json({ ok: true, run });
    } catch (e) {
      res.status(500).json({ ok: false, reason: String(e.message || e) });
    }
  });
  return app;
}
