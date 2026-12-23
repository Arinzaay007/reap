// The harvest agent. One evaluation = one proof-log entry, always.
// Flow: tick price -> compute drawdown -> caps check -> (sell, buy back)
// -> reset cost basis to the buy-back price, keep the units.
// Blocked and no-trigger evaluations are logged too: the log is the audit.

import { evaluateTrigger, planHarvest } from './policy.js';
import { computePosition } from './position.js';

/**
 * @param {{
 *   policy: object, feed: object, executor: object, proofLog: object,
 *   position: {units: number, costBasisPerUnit: number},
 *   lastRunAt: string|null, now?: number, tick?: boolean,
 * }} state
 * Returns { decision, run, position } where position is the position
 * AFTER the run (cost basis reset only on a successful harvest).
 */
export async function runAgent({ policy, feed, executor, proofLog, position, lastRunAt = null, now = Date.now(), tick = false }) {
  const point = tick ? feed.tick() : feed.history().at(-1) || { price: feed.currentPrice() };
  const currentPrice = point.price;
  const ts = new Date(now).toISOString();
  const before = computePosition({ units: position.units, costBasisPerUnit: position.costBasisPerUnit, currentPrice });
  const decision = evaluateTrigger({ policy, costBasisPerUnit: position.costBasisPerUnit, currentPrice, lastRunAt, now });

  const baseEntry = {
    ts,
    policySnapshot: { ...policy },
    positionSnapshot: before,
    price: { value: currentPrice, simulated: feed.simulated === true, source: feed.source || 'simulated' },
  };

  if (!decision.trigger) {
    const run = proofLog.append({
      ...baseEntry,
      type: 'evaluation',
      status: decision.blocked ? 'blocked' : 'no-trigger',
      reason: decision.reason,
      drawdownPct: decision.drawdownPct,
      sell: null, buyBack: null, bookedLossXlm: null,
      stellarSellHash: null, stellarBuyBackHash: null,
      simulated: feed.simulated === true,
    });
    return { decision, run, position };
  }

  const plan = planHarvest({ policy, unitsHeld: position.units, costBasisPerUnit: position.costBasisPerUnit, currentPrice });
  if (plan.blocked) {
    const run = proofLog.append({
      ...baseEntry,
      type: 'evaluation', status: 'blocked', reason: plan.reason,
      drawdownPct: decision.drawdownPct,
      sell: null, buyBack: null, bookedLossXlm: null,
      stellarSellHash: null, stellarBuyBackHash: null,
      simulated: feed.simulated === true,
    });
    return { decision: { ...decision, trigger: false, blocked: true, reason: plan.reason }, run, position };
  }

  // Sell first; only buy back if the sell succeeded. A failed sell must
  // never be recorded as a harvest.
  let sellResult;
  try {
    sellResult = await executor.sell({ units: plan.sellUnits, minProceedsXlm: plan.proceedsXlm, currentPrice });
  } catch (err) {
    const run = proofLog.append({
      ...baseEntry,
      type: 'evaluation', status: 'blocked', reason: `Sell failed: ${err.message}`,
      drawdownPct: decision.drawdownPct,
      sell: { units: plan.sellUnits, attempted: true }, buyBack: null, bookedLossXlm: null,
      stellarSellHash: null, stellarBuyBackHash: null,
      simulated: feed.simulated === true,
    });
    return { decision: { ...decision, trigger: false, blocked: true, reason: run.reason }, run, position };
  }

  const buyBackPrice = currentPrice; // buy back at the same tick's price in this model
  // Offer-based testnet executors fill at their offer price, not the feed
  // price: trust the executor's reported proceeds for the buy-back cap.
  const actualProceeds = typeof sellResult.proceedsXlm === 'number' ? sellResult.proceedsXlm : plan.proceedsXlm;
  let buyBackResult;
  try {
    buyBackResult = await executor.buyBack({ units: plan.sellUnits, proceedsXlm: actualProceeds, currentPrice: buyBackPrice });
  } catch (err) {
    const run = proofLog.append({
      ...baseEntry,
      type: 'evaluation', status: 'blocked', reason: `Buy-back failed after sell: ${err.message}`,
      drawdownPct: decision.drawdownPct,
      sell: { units: plan.sellUnits, hash: sellResult.hash ?? null },
      buyBack: { units: plan.sellUnits, attempted: true },
      bookedLossXlm: null,
      stellarSellHash: sellResult.hash ?? null, stellarBuyBackHash: null,
      simulated: feed.simulated === true,
    });
    return { decision: { ...decision, trigger: false, blocked: true, reason: run.reason }, run, position };
  }

  const simulated = sellResult.simulated === true || buyBackResult.simulated === true;
  const run = proofLog.append({
    ...baseEntry,
    type: 'harvest',
    status: simulated ? 'simulated' : 'executed',
    reason: decision.reason,
    drawdownPct: decision.drawdownPct,
    sell: { units: plan.sellUnits, proceedsXlm: plan.proceedsXlm, hash: sellResult.hash ?? null },
    buyBack: { units: plan.sellUnits, pricePerUnit: buyBackPrice, hash: buyBackResult.hash ?? null },
    bookedLossXlm: plan.bookedLossXlm,
    previousCostBasisPerUnit: position.costBasisPerUnit,
    stellarSellHash: sellResult.hash ?? null,
    stellarBuyBackHash: buyBackResult.hash ?? null,
    simulated,
  });

  // Keep the asset, reset the harvested units' cost basis to buy-back price.
  // (Simplified: whole-position basis resets; partial lots would need lot accounting.)
  const nextPosition = { units: position.units, costBasisPerUnit: buyBackPrice };
  return { decision, run, position: nextPosition };
}
