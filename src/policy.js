// Owner policy / hard caps. Pure functions — no I/O, no secrets.
// Caps are validated once here and enforced by the agent on every run.
// A cap that would be invalid never reaches the agent.

export const POLICY_LIMITS = {
  thresholdPct: { min: 1, max: 50 },
  maxUnitsPerRun: { min: 0.00001, max: 10000 },
  maxProceedsXlm: { min: 0.00001, max: 1000000 },
  cooldownMinutes: { min: 0, max: 10080 }, // up to 7 days
};

export const DEFAULT_POLICY = Object.freeze({
  enabled: true,
  thresholdPct: 10,
  maxUnitsPerRun: 10,
  maxProceedsXlm: 500,
  cooldownMinutes: 60,
});

function coerceNumber(value) {
  if (typeof value === 'string' && value.trim() === '') return NaN;
  return Number(value);
}

/** Validate + normalise an owner-supplied policy. Returns { ok, errors, policy? }. */
export function validatePolicy(input) {
  const errors = [];
  const src = input && typeof input === 'object' ? input : {};
  const policy = { ...DEFAULT_POLICY };

  if (typeof src.enabled === 'boolean') policy.enabled = src.enabled;
  else if (src.enabled !== undefined) errors.push('enabled must be a boolean');

  for (const field of Object.keys(POLICY_LIMITS)) {
    if (src[field] === undefined) continue;
    const n = coerceNumber(src[field]);
    const { min, max } = POLICY_LIMITS[field];
    if (!Number.isFinite(n)) {
      errors.push(`${field} must be a number`);
    } else if (n < min || n > max) {
      errors.push(`${field} must be between ${min} and ${max}`);
    } else {
      policy[field] = n;
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, errors: [], policy };
}

export function drawdownPct(costBasisPerUnit, currentPrice) {
  if (!Number.isFinite(costBasisPerUnit) || costBasisPerUnit <= 0) return 0;
  if (!Number.isFinite(currentPrice) || currentPrice < 0) return 0;
  return ((costBasisPerUnit - currentPrice) / costBasisPerUnit) * 100;
}

/**
 * Decide whether a harvest may run.
 * @returns {{trigger: boolean, blocked: boolean, drawdownPct: number, reason: string}}
 */
export function evaluateTrigger({ policy, costBasisPerUnit, currentPrice, lastRunAt = null, now = Date.now() }) {
  const dd = drawdownPct(costBasisPerUnit, currentPrice);
  if (!policy.enabled) {
    return { trigger: false, blocked: true, drawdownPct: dd, reason: 'Agent disabled by owner policy.' };
  }
  if (lastRunAt) {
    const elapsedMs = now - new Date(lastRunAt).getTime();
    const cooldownMs = policy.cooldownMinutes * 60_000;
    if (Number.isFinite(elapsedMs) && elapsedMs < cooldownMs) {
      const remainingMin = Math.ceil((cooldownMs - elapsedMs) / 60_000);
      return { trigger: false, blocked: true, drawdownPct: dd, reason: `Cooldown active — ${remainingMin} more minute(s) before another run.` };
    }
  }
  if (dd + 1e-9 < policy.thresholdPct) {
    return { trigger: false, blocked: false, drawdownPct: dd, reason: `Drawdown ${dd.toFixed(2)}% is below the ${policy.thresholdPct}% threshold.` };
  }
  return { trigger: true, blocked: false, drawdownPct: dd, reason: `Drawdown ${dd.toFixed(2)}% meets the ${policy.thresholdPct}% threshold.` };
}

/**
 * Size a harvest inside the hard caps.
 * @returns {{blocked: boolean, reason?: string, sellUnits?: number, proceedsXlm?: number, bookedLossXlm?: number}}
 */
export function planHarvest({ policy, unitsHeld, costBasisPerUnit, currentPrice }) {
  if (!Number.isFinite(unitsHeld) || unitsHeld <= 0) {
    return { blocked: true, reason: 'No units held.' };
  }
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
    return { blocked: true, reason: 'No usable price.' };
  }
  let sellUnits = Math.min(unitsHeld, policy.maxUnitsPerRun);
  let proceedsXlm = sellUnits * currentPrice;
  if (proceedsXlm > policy.maxProceedsXlm) {
    sellUnits = Math.floor((policy.maxProceedsXlm / currentPrice) * 1e7) / 1e7;
    proceedsXlm = sellUnits * currentPrice;
  }
  // Smallest sellable lot: below this the proceeds are dust, not a harvest.
  if (sellUnits < 0.00001) {
    return { blocked: true, reason: `maxProceedsXlm (${policy.maxProceedsXlm} XLM) allows less than the minimum sellable lot at this price.` };
  }
  const bookedLossXlm = sellUnits * (costBasisPerUnit - currentPrice);
  return { blocked: false, sellUnits, proceedsXlm, bookedLossXlm };
}
