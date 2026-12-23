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
npm test          # 31 tests (node:test, no extra dependencies)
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

1. Create a testnet account and fund it (Friendbot):
   `npm run fund-testnet -- G...`
2. Copy `.env.example` to `.env` and set:

   ```ini
   REAP_EXECUTION_MODE=testnet
   STELLAR_SECRET_KEY=S...   # testnet key only — never commit .env
   ASSET_CODE=ACME
   ASSET_ISSUER=G...
   ```

3. Restart. Sells and buy-backs are submitted as `PathPaymentStrictSend`
   transactions to `horizon-testnet.stellar.org`. The executor
   (`src/stellar.js`) throws on any non-testnet host or network passphrase.

## Evidence

Honest status: **no live testnet transactions have been submitted from this
repository yet**, so there are no Stellar transaction hashes to publish.
The proof log starts empty. Simulated runs carry no chain hash — only a
local SHA-256 log hash. When a testnet run is executed, its sell and
buy-back hashes appear in the proof log with Stellar Expert (testnet) links.

What *is* verifiable today:

- `npm test` — 31 tests covering caps, thresholds, cooldown, harvest
  sizing, proof-log chaining/tamper detection, the agent end-to-end with
  mocked executors, testnet guards, and the HTTP API.
- Live smoke test of the running server (see commit history): a run below
  threshold logged `no-trigger`; after lowering the threshold to 4% the
  same position harvested 10 units, booked the loss, and kept 25 units —
  all labelled `simulated`, with `stellarSellHash: null`.

## Architecture

| File | Responsibility |
| --- | --- |
| `src/policy.js` | Owner caps, validation, trigger + cooldown, harvest sizing |
| `src/prices.js` | Labelled, seeded simulated price feed |
| `src/position.js` | Cost basis / market value / drawdown maths |
| `src/proof.js` | Append-only, SHA-256 hash-chained proof log |
| `src/agent.js` | Evaluate → sell → buy back → reset basis; logs everything |
| `src/stellar.js` | Testnet-only executors (simulated default, real opt-in) |
| `src/store.js` | Proof-log persistence with verification on load |
| `src/server.js` | Node-built-in HTTP server + JSON API + static UI |
| `public/` | Dark fintech UI: hero, 4 steps, live app view, proof log, safety |

Deploy: `render.yaml` is included (build `npm ci`, start `npm start`,
health check `/api/health`).

## Limitations (honest list)

- **Simulated prices** — there is no real market feed. Do not trade on it.
- **Demo position** — 25 units at 12.00 XLM cost basis with no wallet
  behind it until you configure a testnet account and asset.
- **Simplified basis accounting** — a harvest resets the whole position's
  cost basis to the buy-back price; real lot-level accounting is out of
  scope.
- **Buy-back price** — modelled at the same tick's price. A real DEX fill
  would differ by slippage and fees.
- **No live testnet run yet** — see Evidence above.
- **Not tax advice** — wash-sale rules, holding periods, and reporting
  treatment vary. This is a testnet proof of concept.

## Safety constraints

- Testnet only — enforced in code, not just documentation.
- No secrets in the repo: `.env` is gitignored; only `.env.example`
  (placeholders) is committed.
- No invented users, revenue, or metrics: every number in the UI comes
  from the live API or the proof log.
