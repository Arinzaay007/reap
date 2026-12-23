// One REAL harvest run on Stellar TESTNET (simulated price feed decides,
// labelled; sell + buy-back are real testnet DEX transactions).
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { planHarvest, testnetHarvest } from "../src/harvest.js";
const plan = planHarvest();
console.log("SIMULATED price feed:", plan.position);
console.log("evaluation:", plan.evaluation);
if (!plan.evaluation.shouldHarvest) { console.log("Below threshold — no harvest."); process.exit(0); }
if (!plan.caps.allowed) { console.error("Blocked by owner caps:", plan.caps.reasons); process.exit(1); }
const run = await testnetHarvest(plan);
console.log("SELL tx", run.sellTx); console.log("BUY-BACK tx", run.buyTx);
console.log("balances before:", run.balancesBefore.join(" "));
console.log("balances after:", run.balancesAfter.join(" "));
mkdirSync("data", { recursive: true });
const runs = existsSync("data/runs.json") ? JSON.parse(readFileSync("data/runs.json", "utf8")) : [];
runs.push(run); writeFileSync("data/runs.json", JSON.stringify(runs, null, 2));
console.log(JSON.stringify(run, null, 2));
