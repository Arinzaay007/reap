// Local demo of the decision logic (no chain). Real run: npm run harvest
import { DEFAULT_POLICY, evaluateTrigger, planHarvest } from './policy.js';

const scenarios = [
  { name: 'Price fell 40% — harvest', units: 25, costBasisPerUnit: 12, currentPrice: 7.2 },
  { name: 'Price fell 5% — below threshold', units: 25, costBasisPerUnit: 12, currentPrice: 11.4 },
  { name: 'Price rose — nothing to book', units: 25, costBasisPerUnit: 12, currentPrice: 13 },
];

for (const s of scenarios) {
  const decision = evaluateTrigger({ policy: DEFAULT_POLICY, costBasisPerUnit: s.costBasisPerUnit, currentPrice: s.currentPrice });
  const plan = decision.trigger
    ? planHarvest({ policy: DEFAULT_POLICY, unitsHeld: s.units, costBasisPerUnit: s.costBasisPerUnit, currentPrice: s.currentPrice })
    : null;
  console.log(`${s.name}: drawdown=${decision.drawdownPct.toFixed(1)}% trigger=${decision.trigger}${plan ? ` sell=${plan.sellUnits} bookedLoss=${plan.bookedLossXlm.toFixed(2)} XLM` : ''}`);
}
console.log('Demo only — price feed simulated. Real testnet sell/buy-back: npm run testnet:setup && npm run harvest');
