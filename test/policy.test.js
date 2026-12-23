import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_POLICY, validatePolicy, evaluateTrigger, planHarvest, drawdownPct } from '../src/policy.js';
import { computePosition, triggerPrice } from '../src/position.js';
import { createSimulatedFeed, FEED_LABEL } from '../src/prices.js';

test('default policy is valid', () => {
  const r = validatePolicy(DEFAULT_POLICY);
  assert.equal(r.ok, true);
  assert.deepEqual(r.policy, DEFAULT_POLICY);
});

test('rejects out-of-range caps', () => {
  assert.equal(validatePolicy({ thresholdPct: 0 }).ok, false);
  assert.equal(validatePolicy({ thresholdPct: 51 }).ok, false);
  assert.equal(validatePolicy({ maxUnitsPerRun: -1 }).ok, false);
  assert.equal(validatePolicy({ maxProceedsXlm: 'abc' }).ok, false);
  assert.equal(validatePolicy({ cooldownMinutes: 99999 }).ok, false);
  assert.equal(validatePolicy({ enabled: 'yes' }).ok, false);
});

test('partial policy merges with defaults and coerces numeric strings', () => {
  const r = validatePolicy({ thresholdPct: '15' });
  assert.equal(r.ok, true);
  assert.equal(r.policy.thresholdPct, 15);
  assert.equal(r.policy.maxUnitsPerRun, DEFAULT_POLICY.maxUnitsPerRun);
});

test('drawdown only counts losses', () => {
  assert.equal(drawdownPct(12, 10), (2 / 12) * 100);
  assert.equal(drawdownPct(12, 13), -1 / 12 * 100);
  assert.equal(drawdownPct(0, 10), 0);
});

test('trigger fires at/above threshold, not below', () => {
  const policy = { ...DEFAULT_POLICY, thresholdPct: 10 };
  assert.equal(evaluateTrigger({ policy, costBasisPerUnit: 12, currentPrice: 10.8 }).trigger, true); // exactly 10%
  assert.equal(evaluateTrigger({ policy, costBasisPerUnit: 12, currentPrice: 10.81 }).trigger, false);
  assert.equal(evaluateTrigger({ policy, costBasisPerUnit: 12, currentPrice: 12.5 }).trigger, false);
});

test('disabled policy blocks and cooldown blocks', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const off = evaluateTrigger({ policy: { ...DEFAULT_POLICY, enabled: false }, costBasisPerUnit: 12, currentPrice: 5, now });
  assert.equal(off.blocked, true);
  const cd = evaluateTrigger({
    policy: { ...DEFAULT_POLICY, cooldownMinutes: 60 },
    costBasisPerUnit: 12, currentPrice: 5,
    lastRunAt: new Date(now - 30 * 60_000).toISOString(), now,
  });
  assert.equal(cd.blocked, true);
  const ok = evaluateTrigger({
    policy: { ...DEFAULT_POLICY, cooldownMinutes: 60 },
    costBasisPerUnit: 12, currentPrice: 5,
    lastRunAt: new Date(now - 61 * 60_000).toISOString(), now,
  });
  assert.equal(ok.trigger, true);
});

test('planHarvest honours maxUnitsPerRun and computes booked loss', () => {
  const plan = planHarvest({ policy: { ...DEFAULT_POLICY, maxUnitsPerRun: 10, maxProceedsXlm: 500 }, unitsHeld: 25, costBasisPerUnit: 12, currentPrice: 10 });
  assert.equal(plan.blocked, false);
  assert.equal(plan.sellUnits, 10);
  assert.equal(plan.proceedsXlm, 100);
  assert.equal(plan.bookedLossXlm, 20);
});

test('planHarvest trims sell size to maxProceedsXlm', () => {
  const plan = planHarvest({ policy: { ...DEFAULT_POLICY, maxUnitsPerRun: 10, maxProceedsXlm: 50 }, unitsHeld: 25, costBasisPerUnit: 12, currentPrice: 10 });
  assert.equal(plan.blocked, false);
  assert.equal(plan.sellUnits, 5);
  assert.equal(plan.proceedsXlm, 50);
});

test('planHarvest trims to a fractional unit under the cap, blocks dust lots, and blocks no units', () => {
  const fractional = planHarvest({ policy: { ...DEFAULT_POLICY, maxProceedsXlm: 1 }, unitsHeld: 25, costBasisPerUnit: 12, currentPrice: 10 });
  assert.equal(fractional.blocked, false);
  assert.equal(fractional.sellUnits, 0.1);
  assert.equal(planHarvest({ policy: { ...DEFAULT_POLICY, maxProceedsXlm: 0.00001 }, unitsHeld: 25, costBasisPerUnit: 12, currentPrice: 10 }).blocked, true);
  assert.equal(planHarvest({ policy: DEFAULT_POLICY, unitsHeld: 0, costBasisPerUnit: 12, currentPrice: 10 }).blocked, true);
});

test('triggerPrice is cost basis scaled by the threshold, null when unusable', () => {
  assert.ok(Math.abs(triggerPrice(12, 10) - 10.8) < 1e-9);
  assert.equal(triggerPrice(0, 10), null);
  assert.equal(triggerPrice(12, NaN), null);
  assert.equal(triggerPrice(12, 101), null);
  const withTrigger = computePosition({ units: 25, costBasisPerUnit: 12, currentPrice: 11, thresholdPct: 10 });
  assert.ok(Math.abs(withTrigger.triggerPrice - 10.8) < 1e-9);
  assert.equal(computePosition({ units: 25, costBasisPerUnit: 12, currentPrice: 11 }).triggerPrice, null);
});

test('computePosition reports market value and unrealised loss', () => {
  const p = computePosition({ units: 25, costBasisPerUnit: 12, currentPrice: 10 });
  assert.equal(p.totalCostBasis, 300);
  assert.equal(p.marketValue, 250);
  assert.equal(p.unrealisedGainLoss, -50);
  assert.ok(Math.abs(p.drawdownPct - 100 / 6) < 1e-9);
});

test('simulated feed is deterministic, labelled, and floored', () => {
  const a = createSimulatedFeed({ seed: 7, startPrice: 11.4 });
  const b = createSimulatedFeed({ seed: 7, startPrice: 11.4 });
  const seqA = Array.from({ length: 5 }, () => a.tick().price);
  const seqB = Array.from({ length: 5 }, () => b.tick().price);
  assert.deepEqual(seqA, seqB);
  assert.equal(a.label, FEED_LABEL);
  assert.equal(a.simulated, true);
  assert.ok(seqA.every((p) => p > 0));
});
