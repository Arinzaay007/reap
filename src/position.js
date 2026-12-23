// Position maths. All values are in XLM per unit unless stated otherwise.

/** Price at which the drawdown exactly meets the owner's threshold. */
export function triggerPrice(costBasisPerUnit, thresholdPct) {
  if (!Number.isFinite(costBasisPerUnit) || costBasisPerUnit <= 0) return null;
  if (!Number.isFinite(thresholdPct) || thresholdPct < 0 || thresholdPct > 100) return null;
  return costBasisPerUnit * (1 - thresholdPct / 100);
}

export function computePosition({ units, costBasisPerUnit, currentPrice, thresholdPct }) {
  const totalCostBasis = units * costBasisPerUnit;
  const marketValue = units * currentPrice;
  const unrealisedGainLoss = marketValue - totalCostBasis;
  return {
    units,
    costBasisPerUnit,
    totalCostBasis,
    currentPrice,
    marketValue,
    unrealisedGainLoss,
    unrealisedGainLossPct: totalCostBasis > 0 ? (unrealisedGainLoss / totalCostBasis) * 100 : 0,
    drawdownPct: currentPrice < costBasisPerUnit
      ? ((costBasisPerUnit - currentPrice) / costBasisPerUnit) * 100
      : 0,
    triggerPrice: triggerPrice(costBasisPerUnit, thresholdPct),
  };
}
