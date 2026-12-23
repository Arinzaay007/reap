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
