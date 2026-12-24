// REAP demo UI — every number is rendered from /api/state or /api/proof.
// Nothing is hard-coded except the honest labels. Auto-ticks advance the
// simulated feed every 5 seconds (labelled as such).

const $ = (id) => document.getElementById(id);
const fmt = (n, digits = 2) => (typeof n === 'number' && Number.isFinite(n) ? n.toFixed(digits) : '—');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shortHash = (h) => (h ? `${esc(h.slice(0, 10))}…` : null);

async function api(path, options) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || body.errors?.join(' ') || `Request failed (${res.status})`);
  return body;
}

function renderState(state) {
  const p = state.position;
  const live = state.feed.simulated === false;
  const unit = live ? state.feed.currency || 'USD' : 'XLM';
  $('feedBadge').textContent = live ? 'LIVE FEED · CoinGecko' : 'SIMULATED FEED';
  $('feedBadge').className = live ? 'badge' : 'badge badge-sim';
  $('feedBar').innerHTML = live
    ? `<strong>Live price feed (CoinGecko)</strong> · updated ${esc(state.feed.updatedAt || '')}`
    : '<strong>Simulated price feed</strong> · not market data';
  $('feedReason').textContent = live ? `Live CoinGecko price · updated ${state.feed.updatedAt || '—'}` : `Simulated feed${state.feed.fallbackReason ? ` · fallback: ${state.feed.fallbackReason}` : ''} · not market data`;
  $('heroPriceLabel').textContent = live ? `Live price (${unit} / unit)` : 'Simulated price (XLM / unit)';
  $('heroPriceSub').textContent = live ? `CoinGecko · ${state.feed.updatedAt || ''}` : 'Simulated feed';
  $('currentPriceLabel').textContent = live ? `Current price (live, CoinGecko)` : 'Current price (simulated)';
  $('triggerPriceLabel').textContent = live ? 'Trigger price (live)' : 'Trigger price (simulated)';
  $('ticksLabel').textContent = live ? 'Recent live prices' : 'Recent simulated ticks';
  $('heroPrice').textContent = `${fmt(state.feed.currentPrice, 4)} ${unit}`;
  $('heroDrawdown').textContent = `${fmt(p.drawdownPct)}%`;
  $('heroThreshold').textContent = `Threshold: ${fmt(state.policy.thresholdPct, 1)}%`;
  $('heroRuns').textContent = String(state.proof.count);
  $('heroStatus').textContent = p.drawdownPct + 1e-9 >= state.policy.thresholdPct ? 'Past threshold' : 'Watching';
  $('heroMode').textContent = `Testnet · ${state.execution.mode} execution`;

  $('assetCode').textContent = state.asset.demoPosition
    ? `${state.asset.code} (demo — no wallet yet)` : state.asset.code;
  $('unitsHeld').textContent = fmt(p.units);
  $('costBasis').textContent = `${fmt(p.costBasisPerUnit)} XLM`;
  $('currentPrice').textContent = `${fmt(state.feed.currentPrice, 4)} ${unit}`;
  // Server-computed from cost basis × (1 − threshold/100); null if unusable.
  $('triggerPrice').textContent = state.position.triggerPrice != null ? `${fmt(state.position.triggerPrice)} XLM` : '—';
  $('totalCost').textContent = `${fmt(p.totalCostBasis)} XLM`;
  $('marketValue').textContent = `${fmt(p.marketValue)} XLM`;
  $('unrealised').textContent = `${p.unrealisedGainLoss >= 0 ? '+' : ''}${fmt(p.unrealisedGainLoss)} XLM (${fmt(p.unrealisedGainLossPct)}%)`;
  $('unrealised').style.color = p.unrealisedGainLoss < 0 ? 'var(--danger)' : 'var(--accent)';

  $('drawdownValue').textContent = `${fmt(p.drawdownPct)}%`;
  $('drawdownThreshold').textContent = `${fmt(state.policy.thresholdPct, 1)}%`;
  $('drawdownFill').style.width = `${Math.min(100, p.drawdownPct)}%`;
  $('thresholdMarker').style.left = `${Math.min(100, state.policy.thresholdPct)}%`;
  $('triggerNote').textContent = p.drawdownPct + 1e-9 >= state.policy.thresholdPct
    ? 'Drawdown is at or past the threshold. Press “Check now” to run an evaluation (logged either way).'
    : `Drawdown is ${fmt(state.policy.thresholdPct - p.drawdownPct)} percentage points below the threshold.`;

  const ticks = state.feed.history.slice(-8).map((t) => `${fmt(t.price)}`).join(' → ');
  $('recentTicks').textContent = state.feed.history.length ? `${ticks} ${unit}` : '—';

  // Caps form — only fill when the user has not typed into it yet, or
  // after a save, so live refreshes never clobber in-progress edits.
  const formDirty = [...document.querySelectorAll('#capsForm input')].some((el) => el.matches(':focus'));
  if (!formDirty) {
    $('thresholdPct').value = state.policy.thresholdPct;
    $('maxUnitsPerRun').value = state.policy.maxUnitsPerRun;
    $('maxProceedsXlm').value = state.policy.maxProceedsXlm;
    $('cooldownMinutes').value = state.policy.cooldownMinutes;
    $('enabled').checked = state.policy.enabled;
  }
  $('executionMode').textContent = state.execution.mode;
}

function renderProof(data) {
  $('proofMeta').textContent = data.count === 0
    ? 'No runs logged yet. Chain verification: n/a (empty log).'
    : `${data.count} run(s) logged · chain verified: ${data.verified ? 'yes' : 'NO — investigate'}`;
  $('proofEmpty').hidden = data.count > 0;
  if (!data.entries.length) {
    $('proofBody').innerHTML = '<tr><td colspan="8" class="empty">No runs yet.</td></tr>';
    return;
  }
  $('proofBody').innerHTML = [...data.entries].reverse().map((r) => {
    const sellProof = r.stellarSellHash
      ? `<a class="hash" href="${esc(r.sellExpertUrl)}" target="_blank" rel="noopener">${shortHash(r.stellarSellHash)}</a>`
      : '<span class="hash">—</span>';
    const buyProof = r.stellarBuyBackHash
      ? `<a class="hash" href="${esc(r.buyBackExpertUrl)}" target="_blank" rel="noopener">${shortHash(r.stellarBuyBackHash)}</a>`
      : '<span class="hash">—</span>';
    const proofCell = r.simulated || (!r.stellarSellHash && !r.stellarBuyBackHash)
      ? `<span class="hash">Simulated — no on-chain hash</span><br /><span class="hash">log ${shortHash(r.logHash)}</span>`
      : `${sellProof} / ${buyProof}<br /><span class="hash">log ${shortHash(r.logHash)}</span>`;
    return `<tr>
      <td class="hash">${esc(r.id)}</td>
      <td>${esc(new Date(r.ts).toLocaleString())}</td>
      <td>${esc(r.type)} <span class="status status-${esc(r.status)}">${esc(r.status)}</span></td>
      <td>${r.drawdownPct != null ? fmt(r.drawdownPct) + '%' : '—'}</td>
      <td>${r.sell ? `${fmt(r.sell.units)} units${r.sell.proceedsXlm != null ? ` · ${fmt(r.sell.proceedsXlm)} XLM` : ''}` : '—'}</td>
      <td>${r.buyBack ? `${fmt(r.buyBack.units)} units` : '—'}</td>
      <td>${r.bookedLossXlm != null ? `${fmt(r.bookedLossXlm)} XLM` : '—'}</td>
      <td>${proofCell}</td>
    </tr>`;
  }).join('');
}

function renderEvidence(data) {
  const list = $('evidenceList');
  if (!data.runs?.length) {
    list.innerHTML = '<p class="empty-state">No recorded evidence published yet.</p>';
    return;
  }
  list.innerHTML = data.runs.map((r) => `
    <article class="card evidence-card">
      <div class="card-head"><h3>Recorded run — ${esc(new Date(r.at).toLocaleString())}</h3><span class="badge">TESTNET · RECORDED</span></div>
      <dl class="kv">
        <div><dt>Agent</dt><dd class="hash">${esc(r.agent)}</dd></div>
        <div><dt>Position</dt><dd>${fmt(r.quantity, 0)} units · cost $${fmt(r.costBasisUsd)} · current $${fmt(r.currentPriceUsd)} (simulated feed)</dd></div>
        <div><dt>Drawdown / threshold</dt><dd>${fmt(r.drawdownPct, 0)}% / 15%</dd></div>
        <div><dt>Harvested</dt><dd>${fmt(r.harvestQuantity, 0)} units · booked loss $${fmt(r.bookedLossUsd)}</dd></div>
        <div><dt>Sell tx</dt><dd><a class="hash" href="${esc(r.sellUrl)}" target="_blank" rel="noopener">${esc(r.sellTx)}</a> <span class="muted">ledger ${esc(r.sellLedger)}</span></dd></div>
        <div><dt>Buy-back tx</dt><dd><a class="hash" href="${esc(r.buyUrl)}" target="_blank" rel="noopener">${esc(r.buyTx)}</a> <span class="muted">ledger ${esc(r.buyLedger)}</span></dd></div>
      </dl>
      <p class="mini-note">Hashes re-verified on Stellar Expert (${esc(r.verifiedOnStellarExpert)}). See the README evidence section.</p>
    </article>`).join('');
}

async function refresh() {
  try {
    const [state, proof, evidence] = await Promise.all([api('/api/state'), api('/api/proof'), api('/api/evidence')]);
    renderState(state);
    renderProof(proof);
    renderEvidence(evidence);
    return state;
  } catch (err) {
    $('triggerNote').textContent = `Could not reach the API: ${err.message}`;
    return null;
  }
}

$('capsForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('capsError').hidden = true;
  try {
    await api('/api/policy', {
      method: 'POST',
      body: JSON.stringify({
        enabled: $('enabled').checked,
        thresholdPct: $('thresholdPct').value,
        maxUnitsPerRun: $('maxUnitsPerRun').value,
        maxProceedsXlm: $('maxProceedsXlm').value,
        cooldownMinutes: $('cooldownMinutes').value,
      }),
    });
    $('policyBadge').textContent = 'Saved ✓';
    await refresh();
  } catch (err) {
    const el = $('capsError');
    el.textContent = err.message;
    el.hidden = false;
    $('policyBadge').textContent = 'Not saved';
  }
});

$('runBtn').addEventListener('click', async () => {
  $('runBtn').disabled = true;
  try {
    const body = await api('/api/run', { method: 'POST', body: JSON.stringify({ tick: true }) });
    const r = body.run;
    $('runResult').textContent = r.type === 'harvest'
      ? `Harvest #${r.id} (${r.status}): sold ${fmt(r.sell.units)} units for ${fmt(r.sell.proceedsXlm)} XLM, bought back ${fmt(r.buyBack.units)} units. Booked loss ${fmt(r.bookedLossXlm)} XLM. ${r.simulated ? 'Simulated — no on-chain hash.' : 'Hashes in the proof log below.'}`
      : `Evaluation #${r.id} (${r.status}): ${r.reason}`;
    await refresh();
  } catch (err) {
    $('runResult').textContent = `Run failed: ${err.message}`;
  } finally {
    $('runBtn').disabled = false;
  }
});

refresh();
// Advance the simulated feed regularly so the demo visibly watches.
setInterval(async () => {
  try { await api('/api/price/tick', { method: 'POST', body: '{}' }); await refresh(); }
  catch { /* keep last rendered state; next cycle retries */ }
}, 5000);
