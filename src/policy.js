// Owner capped permission + harvest decision logic (pure, unit-tested).

export function evaluatePosition({ quantity, costBasisUsd, currentPriceUsd, policy }) {
  const drawdownPct = costBasisUsd > 0 ? ((costBasisUsd - currentPriceUsd) / costBasisUsd) * 100 : 0;
  const unrealizedLossUsd = Math.max(0, (costBasisUsd - currentPriceUsd) * quantity);
  const shouldHarvest = drawdownPct >= policy.thresholdPct && quantity > 0;
  const harvestQuantity = shouldHarvest
    ? Math.min(quantity, policy.maxQuantityPerRun)
    : 0;
  const bookedLossUsd = Math.max(0, (costBasisUsd - currentPriceUsd) * harvestQuantity);
  return { drawdownPct, unrealizedLossUsd, shouldHarvest, harvestQuantity, bookedLossUsd };
}

export function checkCaps({ harvestQuantity, estimatedProceedsXlm, policy, lastRunAt = null, now = Date.now() }) {
  const reasons = [];
  if (harvestQuantity <= 0) reasons.push("nothing to harvest");
  if (harvestQuantity > policy.maxQuantityPerRun) reasons.push("over max quantity per run");
  if (estimatedProceedsXlm > policy.maxProceedsXlmPerRun) reasons.push("over max proceeds cap");
  if (lastRunAt && now - lastRunAt < policy.cooldownMs) reasons.push("cooldown active");
  return { allowed: reasons.length === 0, reasons };
}

export const DEFAULT_POLICY = {
  thresholdPct: 15,
  maxQuantityPerRun: 100,
  maxProceedsXlmPerRun: 50,
  cooldownMs: 60_000,
};
