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
      ? `Harvest #${r.id} (${r.status}): sold ${fmt(r.sell.units)} units for ${fmt(r.sell.proceedsXlm)} XLM, bought back ${fmt(r.buyBack.units)} units. Booked loss ${fmt(r.bookedLossXlm)} XLM. ${r.simulated ? 'Simulated — no on-chain hash.' : 'Hashes on the Every run page.'}`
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


// --- Multi-page routing: each nav click is its own page/view. ---
const ROUTES = { '/': 'home', '/position': 'position', '/runs': 'runs', '/try': 'try', '/verify': 'verify', '/setup': 'setup' };
const TITLES = { home: 'REAP — Book the loss. Keep the asset.', position: 'Position · REAP', runs: 'Every run · REAP', try: 'Try an account · REAP', verify: 'Verify · REAP', setup: 'Set up · REAP' };
function showPage(path) {
  const page = ROUTES[path] || 'home';
  document.querySelectorAll('.page').forEach((el) => { el.hidden = el.dataset.page !== page; });
  document.querySelectorAll('[data-page-link]').forEach((a) => {
    const active = a.dataset.pageLink === page;
    a.classList.toggle('nav-active', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.title = TITLES[page];
  window.scrollTo(0, 0);
}
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-route]');
  if (!link) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin || !(url.pathname in ROUTES)) return;
  event.preventDefault();
  history.pushState({}, '', url.pathname);
  showPage(url.pathname);
});
window.addEventListener('popstate', () => showPage(location.pathname));
showPage(location.pathname);

// --- Try an account ---
$('trySample').addEventListener('click', () => {
  $('tryAddress').value = 'GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI';
  $('tryForm').requestSubmit();
});
$('tryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('tryError').hidden = true;
  $('tryBtn').disabled = true;
  $('tryBtn').textContent = 'Reading testnet account…';
  try {
    const body = await api('/api/try-account', {
      method: 'POST',
      body: JSON.stringify({
        address: $('tryAddress').value.trim(),
        costBasisPerUnit: $('tryCost').value,
        currentPrice: $('tryPrice').value || undefined,
        assetCode: $('tryAsset').value.trim() || undefined,
      }),
    });
    const balances = body.balances.map((b) => `<div><dt>${esc(b.assetCode)}${b.assetIssuer ? ` <span class="muted">(${esc(b.assetIssuer.slice(0, 6))}…)</span>` : ''}</dt><dd>${fmt(b.balance, 7)}</dd></div>`).join('');
    const harvest = body.harvest ? `
      <dl class="kv">
        <div><dt>Would sell, then buy back</dt><dd>${fmt(body.harvest.sellUnits, 7)} ${esc(body.asset.code)}</dd></div>
        <div><dt>Proceeds (capped)</dt><dd>${fmt(body.harvest.proceeds, 4)}</dd></div>
        <div><dt>Loss that would be booked</dt><dd class="loss">${fmt(body.harvest.bookedLoss, 4)}</dd></div>
        <div><dt>Units kept after buy-back</dt><dd>${fmt(body.harvest.unitsKeptAfterBuyBack, 7)} ${esc(body.asset.code)}</dd></div>
        <div><dt>Sized by</dt><dd>${esc(body.harvest.cappedBy)}</dd></div>
      </dl>` : '<p class="section-note">No harvest would run under the current caps and inputs.</p>';
    $('tryResult').innerHTML = `
      <p class="run-result"><strong>${body.wouldHarvest ? 'REAP would harvest.' : 'REAP would not harvest.'}</strong> ${esc(body.reason || '')}</p>
      <dl class="kv">
        <div><dt>Account</dt><dd class="hash">${esc(body.address)}</dd></div>
        <div><dt>Asset simulated</dt><dd>${body.asset ? `${esc(body.asset.code)} · ${fmt(body.asset.unitsHeld, 7)} units` : '—'}</dd></div>
        <div><dt>Drawdown vs your cost</dt><dd>${body.drawdownPct != null ? fmt(body.drawdownPct) + '%' : '—'} (threshold ${fmt(body.caps.thresholdPct, 1)}%)</dd></div>
        <div><dt>Cost basis used</dt><dd>${fmt(body.costBasisPerUnit, 4)} · ${esc(body.costSource)}</dd></div>
        <div><dt>Current price used</dt><dd>${fmt(body.currentPrice, 4)}</dd></div>
        <div><dt>Caps</dt><dd>max ${fmt(body.caps.maxUnitsPerRun)} units · max ${fmt(body.caps.maxProceedsXlm)} proceeds · ${fmt(body.caps.cooldownMinutes, 0)} min cooldown</dd></div>
      </dl>
      ${harvest}
      <h3 class="mini-label" style="margin-top:1.2rem">Balances read from Horizon testnet</h3>
      <dl class="kv">${balances || '<div><dt>Balances</dt><dd>none</dd></div>'}</dl>
      <p class="mini-note">${esc(body.costBasisNote)} Simulated only — nothing was sent, signed, or submitted.</p>`;
    $('tryResultCard').hidden = false;
    $('tryResultCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    const el = $('tryError');
    el.textContent = err.message;
    el.hidden = false;
  } finally {
    $('tryBtn').disabled = false;
    $('tryBtn').textContent = 'Simulate a harvest';
  }
});

// --- Verify: recompute the hash chain in the browser ---
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
$('verifyBtn').addEventListener('click', async () => {
  $('verifyBtn').disabled = true;
  $('verifyResult').textContent = 'Fetching every run and recomputing hashes in your browser…';
  try {
    const data = await api('/api/proof');
    let prevHash = 'GENESIS';
    let bad = -1;
    for (let i = 0; i < data.entries.length; i++) {
      const entry = data.entries[i];
      const { logHash, sellExpertUrl, buyBackExpertUrl, ...rest } = entry;
      const expected = await sha256Hex(canonicalJson({ ...rest, prevHash }));
      if (entry.prevHash !== prevHash || logHash !== expected) { bad = i; break; }
      prevHash = logHash;
    }
    const ok = bad === -1;
    $('verifyBadge').textContent = data.count === 0 ? 'EMPTY LOG' : ok ? 'CHAIN VERIFIED IN BROWSER' : 'CHAIN BROKEN';
    $('verifyBadge').className = ok ? 'badge' : 'badge badge-sim';
    $('verifyResult').textContent = data.count === 0
      ? 'The live proof log is empty on this deployment, so there is nothing to recompute yet. Press Check now on the Position page, then verify again. The recorded testnet run below is separate evidence.'
      : ok
        ? `Verified: ${data.count} run(s), every hash and link recomputed in your browser and matching. Server reported verified: ${data.verified ? 'yes' : 'no'}.`
        : `Verification failed at entry ${bad + 1}. Do not trust this log.`;
    $('verifyDetail').innerHTML = data.entries.length
      ? `<dl class="kv">${data.entries.map((r) => `<div><dt>${esc(r.id)} · ${esc(r.type)}/${esc(r.status)}</dt><dd class="hash">log ${esc((r.logHash || '').slice(0, 16))}…${r.stellarSellHash ? ` · <a href="${esc(r.sellExpertUrl)}" target="_blank" rel="noopener">sell on Stellar Expert</a>` : ' · simulated, no chain hash'}</dd></div>`).join('')}</dl>`
      : '';
  } catch (err) {
    $('verifyResult').textContent = `Verification could not run: ${err.message}`;
  } finally {
    $('verifyBtn').disabled = false;
  }
});
