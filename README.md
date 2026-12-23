# REAP — Book the loss. Keep the asset.

A tax-loss harvesting agent on **Stellar testnet**. REAP watches a position
against its cost basis. The owner sets hard caps once — a drawdown threshold,
a maximum units per run, a maximum proceeds amount, and a cooldown. When the
position falls past the threshold, the agent sells and buys back inside those
caps, so the loss is booked while the asset is kept. Every evaluation is
written to an append-only proof log.

> **Testnet only. Simulated price feed. Not tax advice.**
> This demo moves no real money and its prices are a labelled simulation,
> not market data. Tax-loss harvesting rules vary by jurisdiction —
> consult a qualified tax professional.

## Run it (one command)

```bash
npm ci && npm start
```

Then open <http://localhost:3000>. No keys or configuration are needed —
the default execution mode is `simulated`, and the UI shows the position,
caps panel, drawdown, and proof log. Press **Check now** to run an evaluation;
it is logged whether or not it triggers.

```bash
npm test          # 44 tests (node:test, no extra dependencies)
```

## How it works

1. **Set hard caps** — threshold %, max units per run, max proceeds (XLM),
   cooldown. Caps are validated in `src/policy.js` and enforced on every run.
2. **Watch** — the agent compares the current price with the recorded cost
   basis. The demo feed is a seeded, deterministic random walk, labelled
   `SIMULATED PRICE FEED` in the API and the UI.
3. **Sell + buy back** — past the threshold, and only inside the caps and
   cooldown, the agent sells up to the allowed size and buys the same units
   back. The cost basis resets to the buy-back price; the units are kept.
   A failed sell or buy-back is logged as `blocked`, never as a harvest.
4. **Proof** — every run (harvest, no-trigger, blocked) goes into a
   hash-chained proof log (`src/proof.js`, persisted to
   `data/proof-log.json`). Log hashes prove the record was not edited;
   Stellar transaction hashes appear only after a real testnet submit and
   link to Stellar Expert (testnet).

## Real testnet execution (opt-in)

Testnet execution is **off by default**. To use it:

1. Seed a demo setup (Friendbot-funded issuer/agent/market accounts, demo
   asset, market-maker offers): `npm run testnet:setup`
   — or fund a single account: `npm run fund-testnet -- G...`
2. Copy `.env.example` to `.env` (the setup script generates it) and set:

   ```ini
   REAP_EXECUTION_MODE=testnet
   # REAP_AGENT_SECRET, REAP_ASSET_CODE, REAP_ISSUER_ACCOUNT are written
   # by testnet:setup; STELLAR_SECRET_KEY / ASSET_CODE / ASSET_ISSUER
   # are accepted as fallbacks. Testnet keys only — never commit .env.
   ```

3. Restart. Testnet execution is **offer-based**, matching the recorded
   run: sell places a `manageSellOffer` at `REAP_SELL_PRICE_XLM` (default
   0.09), buy-back uses `pathPaymentStrictReceive` capped at
   `REAP_BUY_MAX_PRICE_XLM` (default 0.11) per unit. A one-off real run is
   `npm run harvest`. The executor (`src/stellar.js`) throws on any
   non-testnet host or network passphrase.

## Evidence

**Verified on Stellar Expert on 2026-12-23** (`src/evidence.js`,
shown in the UI's recorded-evidence section, separate from the live
proof log):

- Agent: `GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI`
- Position: 1,000 REAP, cost basis $0.20, simulated current price $0.12
  (−40%, threshold 15%) → harvested 100 REAP, booked $8.00 loss.
- Sell 100 REAP @ 0.09 XLM — ledger 6391374, Successful:
  https://stellar.expert/explorer/testnet/tx/e7d1ca2b975e65827cdcc372994834998f6c955390f680383db526118e8b76b8
- Buy back 100 REAP for 10.1 XLM — ledger 6391375, Successful:
  https://stellar.expert/explorer/testnet/tx/a99003fb978787fc501cd841ae0b13608d1dc3f91251dfba1716bcf7c05db077

The live proof log (runs made through this codebase's server) still starts
empty. Simulated runs carry no chain hash — only a local SHA-256 log hash.
When a testnet run is executed here, its sell and buy-back hashes appear in
the proof log with Stellar Expert (testnet) links.

What *is* verifiable today:

- `npm test` — 44 tests covering caps, thresholds, cooldown, harvest
  sizing, proof-log chaining/tamper detection, the agent end-to-end with
  mocked executors, testnet guards, and the HTTP API.
- The demo position matches the recorded run (1,000 units, 0.20 cost
  basis, simulated price from 0.12), so the on-screen story and the
  evidence above are the same numbers. Simulated runs are labelled and
  carry `stellarSellHash: null`.

## Architecture

| File | Responsibility |
| --- | --- |
| `src/policy.js` | Owner caps, validation, trigger + cooldown, harvest sizing |
| `src/prices.js` | Price feed: CoinGecko live (optional key) with labelled simulated fallback |
| `src/position.js` | Cost basis / market value / drawdown maths |
| `src/proof.js` | Append-only, SHA-256 hash-chained proof log |
| `src/agent.js` | Evaluate → sell → buy back → reset basis; logs everything |
| `src/stellar.js` | Testnet-only executors (simulated default; offer-based real opt-in) |
| `src/store.js` | Proof-log persistence with verification on load |
| `src/server.js` | Node-built-in HTTP server + JSON API + static UI |
| `src/evidence.js` | Recorded testnet run (hashes verified on Stellar Expert) |
| `src/env.js` | `.env` loader for the testnet scripts |
| `scripts/testnet-setup.js` | Friendbot accounts, demo asset, market-maker offers |
| `scripts/harvest.js` | One real offer-based testnet harvest run |
| `public/` | Dark fintech UI: hero, 4 steps, live app view, proof log, evidence, safety |

Deploy: `render.yaml` is included (build `npm ci`, start `npm start`,
health check `/api/health`).

## Limitations (honest list)

- **Prices** — with `COINGECKO_API_KEY` set in the server environment,
  REAP reads a live USD price from CoinGecko's Demo API (asset id
  configurable via `COINGECKO_ASSET_ID`, default `stellar`; cached 60s).
  Without a key, on a rate limit, or on any error it falls back to the
  seeded simulated feed. The UI and `/api/state` always say which source
  is active — `LIVE (CoinGecko, timestamp)` or `SIMULATED`. The key is
  never committed to this repo.
- **Demo position** — 1,000 units at 0.20 cost basis, mirroring the
  recorded run. No wallet behind it until you configure a testnet
  account and asset.
- **Simplified basis accounting** — a harvest resets the whole position's
  cost basis to the buy-back price; real lot-level accounting is out of
  scope.
- **Buy-back price** — in the simulated demo it is modelled at the same
  tick's price. The real testnet executor fills at fixed offer prices
  (0.09 sell / ≤0.11 buy-back by default), which is what the recorded
  run used; real assets need real DEX depth and slippage guards.
- **No live run through this server yet** — the verified hashes are the
  recorded run in Evidence. `npm run harvest` reproduces it locally
  after `npm run testnet:setup`.
- **Not tax advice** — wash-sale rules, holding periods, and reporting
  treatment vary. This is a testnet proof of concept.

## Safety constraints

- Testnet only — enforced in code, not just documentation.
- No secrets in the repo: `.env` is gitignored; only `.env.example`
  (placeholders) is committed.
- No invented users, revenue, or metrics: every number in the UI comes
  from the live API or the proof log.
