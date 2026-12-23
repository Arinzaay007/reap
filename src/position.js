// Position maths. All values are in XLM per unit unless stated otherwise.

export function computePosition({ units, costBasisPerUnit, currentPrice }) {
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
  };
}
