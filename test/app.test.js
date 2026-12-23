import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import { RECORDED_RUNS } from "../src/evidence.js";

async function withServer(fn) {
  const app = createApp({ dataDir: mkdtempSync(join(tmpdir(), "reap-")) });
  const srv = app.listen(0, "127.0.0.1");
  await new Promise(r => srv.once("listening", r));
  try { await fn(`http://127.0.0.1:${srv.address().port}`); }
  finally { srv.close(); }
}

test("state serves position, caps, simulated label, recorded proof", async () => {
  await withServer(async (base) => {
    const s = await (await fetch(base + "/api/state")).json();
    assert.equal(s.priceFeed, "simulated");
    assert.equal(s.demoHarvestMode, "simulated");
    assert.equal(s.evaluation.shouldHarvest, true);
    assert.ok(s.runs.some(r => !r.simulated && /^[0-9a-f]{64}$/.test(r.sellTx)));
    const html = await (await fetch(base + "/")).text();
    assert.match(html, /Book the loss/);
    assert.match(html, /not tax advice/i);
  });
});

test("demo harvest is simulated, labelled, no fake hashes, cooldown enforced", async () => {
  await withServer(async (base) => {
    const r1 = await (await fetch(base + "/api/demo-harvest", { method: "POST" })).json();
    assert.equal(r1.ok, true);
    assert.equal(r1.run.simulated, true);
    assert.equal(r1.run.sellTx, null);
    const r2 = await fetch(base + "/api/demo-harvest", { method: "POST" });
    assert.equal(r2.status, 429);
  });
});

test("recorded evidence hashes are well-formed testnet links", () => {
  for (const r of RECORDED_RUNS) {
    assert.match(r.sellUrl, /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/);
    assert.match(r.buyUrl, /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/);
  }
});
