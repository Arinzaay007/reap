import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_POLICY, checkCaps, evaluatePosition } from "../src/policy.js";

test("harvests when drawdown passes threshold, capped quantity", () => {
  const e = evaluatePosition({ quantity: 1000, costBasisUsd: 0.20, currentPriceUsd: 0.12, policy: DEFAULT_POLICY });
  assert.equal(e.shouldHarvest, true);
  assert.equal(e.harvestQuantity, 100);
  assert.ok(Math.abs(e.bookedLossUsd - 8) < 1e-9);
});
test("does not harvest below threshold or on gains", () => {
  assert.equal(evaluatePosition({ quantity: 1000, costBasisUsd: 0.20, currentPriceUsd: 0.19, policy: DEFAULT_POLICY }).shouldHarvest, false);
  assert.equal(evaluatePosition({ quantity: 1000, costBasisUsd: 0.20, currentPriceUsd: 0.25, policy: DEFAULT_POLICY }).bookedLossUsd, 0);
});
test("caps block oversize and cooldown", () => {
  assert.equal(checkCaps({ harvestQuantity: 101, estimatedProceedsXlm: 1, policy: DEFAULT_POLICY }).allowed, false);
  assert.equal(checkCaps({ harvestQuantity: 10, estimatedProceedsXlm: 999, policy: DEFAULT_POLICY }).allowed, false);
  assert.equal(checkCaps({ harvestQuantity: 10, estimatedProceedsXlm: 1, policy: DEFAULT_POLICY, lastRunAt: Date.now() }).allowed, false);
  assert.equal(checkCaps({ harvestQuantity: 10, estimatedProceedsXlm: 1, policy: DEFAULT_POLICY }).allowed, true);
});
