// Local demo of the decision logic (no chain). Real run: npm run harvest
import { DEFAULT_POLICY, checkCaps, evaluatePosition } from "./policy.js";
const scenarios = [
  { name: "Price fell 40% — harvest", quantity: 1000, costBasisUsd: 0.20, currentPriceUsd: 0.12 },
  { name: "Price fell 5% — below threshold", quantity: 1000, costBasisUsd: 0.20, currentPriceUsd: 0.19 },
  { name: "Price rose — nothing to book", quantity: 1000, costBasisUsd: 0.20, currentPriceUsd: 0.25 },
];
for (const s of scenarios) {
  const e = evaluatePosition({ ...s, policy: DEFAULT_POLICY });
  const caps = checkCaps({ harvestQuantity: e.harvestQuantity, estimatedProceedsXlm: e.harvestQuantity * 0.101, policy: DEFAULT_POLICY });
  console.log(`${s.name}: drawdown=${e.drawdownPct.toFixed(1)}% harvest=${e.harvestQuantity} bookedLoss=$${e.bookedLossUsd.toFixed(2)} caps=${caps.allowed ? "ok" : caps.reasons.join(",")}`);
}
console.log("Demo only — price feed simulated. Real testnet sell/buy-back: npm run testnet:setup && npm run harvest");
