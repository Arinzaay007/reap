// Simulated price feed — clearly labelled everywhere it surfaces.
// This is NOT market data and never touches a real exchange or Horizon.
// Deterministic (seeded) so tests and demos are reproducible.

export const FEED_LABEL = 'SIMULATED PRICE FEED';
export const FEED_SOURCE = 'simulated';

// mulberry32: small deterministic PRNG.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a simulated feed.
 * @param {{seed?: number, startPrice?: number, volatility?: number, now?: () => number}} opts
 */
export function createSimulatedFeed({ seed = 42, startPrice = 0.12, volatility = 0.018, now = () => Date.now() } = {}) {
  const rand = mulberry32(seed);
  let current = startPrice;
  const history = [{ price: current, ts: new Date(now()).toISOString(), simulated: true, source: FEED_SOURCE }];

  return {
    label: FEED_LABEL,
    simulated: true,
    source: FEED_SOURCE,
    currentPrice() { return current; },
    tick() {
      // Random walk in [-volatility, +volatility]; floored so prices stay sane.
      current = Math.max(0.0001, current * (1 + (rand() - 0.5) * 2 * volatility));
      const point = { price: current, ts: new Date(now()).toISOString(), simulated: true, source: FEED_SOURCE };
      history.push(point);
      return point;
    },
    history(count) {
      return count ? history.slice(-count) : [...history];
    },
  };
}

// --- CoinGecko live feed (optional) ---------------------------------------
// With COINGECKO_API_KEY set (server env only — never in the repo), REAP
// reads a real USD price from CoinGecko's Demo API. Without a key, on a
// rate limit, or on any error, it falls back to the labelled simulated
// feed above. The active source is always reported honestly.

export const LIVE_FEED_LABEL = 'LIVE PRICE FEED (CoinGecko)';
export const LIVE_FEED_SOURCE = 'coingecko';
export const COINGECKO_BASE_URL = 'https://api.coingecko.com/api/v3';

export function createPriceFeed({
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  cacheMs = 60_000,
  timeoutMs = 5_000,
  simulated = createSimulatedFeed({ seed: 42, startPrice: 0.12, now }),
} = {}) {
  const apiKey = (env.COINGECKO_API_KEY || '').trim();
  const assetId = (env.COINGECKO_ASSET_ID || 'stellar').trim() || 'stellar';
  const vsCurrency = (env.COINGECKO_VS_CURRENCY || 'usd').trim().toLowerCase() || 'usd';

  let live = null; // { price, ts, fetchedAt }
  let fallbackReason = apiKey ? 'not-fetched-yet' : 'no-api-key';
  let lastAttemptAt = 0;
  const liveHistory = [];

  const isLive = () => live !== null;

  async function refresh({ force = false } = {}) {
    if (!apiKey) { fallbackReason = 'no-api-key'; return snapshot(); }
    const t = now();
    if (!force && t - lastAttemptAt < cacheMs) return snapshot();
    lastAttemptAt = t;
    const url = `${COINGECKO_BASE_URL}/simple/price?ids=${encodeURIComponent(assetId)}`
      + `&vs_currencies=${encodeURIComponent(vsCurrency)}&include_last_updated_at=true`;
    try {
      const res = await fetchImpl(url, {
        headers: { 'x-cg-demo-api-key': apiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429) { live = null; fallbackReason = 'rate-limited'; return snapshot(); }
      if (!res.ok) { live = null; fallbackReason = `http-${res.status}`; return snapshot(); }
      const body = await res.json();
      const price = body?.[assetId]?.[vsCurrency];
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
        live = null; fallbackReason = 'bad-response'; return snapshot();
      }
      const updatedAt = body[assetId].last_updated_at;
      live = {
        price,
        ts: updatedAt ? new Date(updatedAt * 1000).toISOString() : new Date(t).toISOString(),
        fetchedAt: new Date(t).toISOString(),
      };
      fallbackReason = null;
      liveHistory.push({ price, ts: live.ts, simulated: false, source: LIVE_FEED_SOURCE });
      if (liveHistory.length > 100) liveHistory.shift();
    } catch {
      live = null; fallbackReason = 'network-or-timeout';
    }
    return snapshot();
  }

  function snapshot() {
    if (isLive()) {
      return {
        label: LIVE_FEED_LABEL, source: LIVE_FEED_SOURCE, simulated: false,
        currentPrice: live.price, currency: vsCurrency.toUpperCase(), assetId,
        updatedAt: live.ts, fetchedAt: live.fetchedAt, fallbackReason: null,
        history: liveHistory.slice(-24),
      };
    }
    return {
      label: FEED_LABEL, source: FEED_SOURCE, simulated: true,
      currentPrice: simulated.currentPrice(), currency: vsCurrency.toUpperCase(), assetId,
      updatedAt: null, fetchedAt: null, fallbackReason,
      history: simulated.history(24),
    };
  }

  return {
    get label() { return isLive() ? LIVE_FEED_LABEL : FEED_LABEL; },
    get source() { return isLive() ? LIVE_FEED_SOURCE : FEED_SOURCE; },
    get simulated() { return !isLive(); },
    currentPrice() { return isLive() ? live.price : simulated.currentPrice(); },
    history(count) {
      const h = isLive() ? liveHistory : simulated.history();
      return count ? h.slice(-count) : [...h];
    },
    // Advance: live mode re-checks CoinGecko (cache-guarded); simulated
    // mode ticks the random walk. Returns the latest point.
    async tick() {
      if (apiKey) {
        await refresh();
        if (isLive()) return liveHistory.at(-1);
      }
      return simulated.tick();
    },
    refresh,
    snapshot,
  };
}
