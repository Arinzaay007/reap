# REAP — Full Build Description

## What it is

**REAP** is a tax-loss harvesting agent on **Stellar testnet**. The owner
sets hard caps once — a drawdown threshold, a maximum units per run, a
maximum proceeds amount, and a cooldown between runs. The agent watches a
position against its recorded cost basis; when the price falls past the
threshold, it sells (only inside those caps) and immediately buys the same
units back, so the loss is booked while the asset is kept. Every evaluation
— harvest, no-trigger, or blocked — is written to an append-only,
hash-chained proof log.

Tagline: *"Book the loss. Keep the asset."*

It is a proof of concept, not a finished product: **testnet only, no real
money, not tax advice.** Prices come from a live CoinGecko feed when a key
is configured, otherwise from a clearly labelled simulation. The default
mode submits nothing to any chain.

## How a run works

1. **Set hard caps** — `thresholdPct`, `maxUnitsPerRun`, `maxProceedsXlm`,
   `cooldownMinutes`. Validated in `src/policy.js` and re-checked on every
   run before anything is sold.
2. **Watch** — the agent compares the current price with the recorded cost
   basis and computes drawdown. The price source is always labelled on
   screen and in the API (`LIVE FEED · CoinGecko` with timestamp, or
   `SIMULATED FEED` with the fallback reason).
3. **Sell, then buy back** — only when drawdown ≥ threshold and inside
   caps/cooldown. The sell is capped at the max units; the buy-back
   restores the same units. The whole position's cost basis resets to the
   buy-back price (simplified lot accounting — flagged as a limit). A
   failed sell or buy-back is logged as `blocked`, never as a harvest.
4. **Proof** — the run is appended to a hash-chained log (`src/proof.js`,
   persisted to `data/proof-log.json`). Each entry hashes itself plus the
   previous entry's hash, so editing history breaks the chain. Stellar
   transaction hashes appear only after a real testnet submit and link to
   Stellar Expert (testnet); simulated runs carry `stellarSellHash: null`.

## Components

| Piece | What it does |
| --- | --- |
| `src/policy.js` | Owner caps, `POLICY_LIMITS` ranges (threshold 1–50%, units 0.00001–10,000, proceeds 0.00001–1,000,000 XLM, cooldown 0–10,080 min), trigger/cooldown evaluation, harvest sizing |
| `src/prices.js` | CoinGecko live USD price (optional `COINGECKO_API_KEY`, 60s cache, 5s timeout) with a seeded deterministic simulated fallback |
| `src/position.js` | Cost basis, market value, drawdown maths, trigger price |
| `src/agent.js` | Orchestrates evaluate → sell → buy back → reset basis; logs everything |
| `src/stellar.js` | Executors. Simulated default (no chain contact); opt-in testnet executor that is **offer-based** — `manageSellOffer` at a fixed price, then `pathPaymentStrictReceive` capped per unit. Refuses any non-testnet host or network passphrase in code |
| `src/proof.js` / `src/store.js` | SHA-256 hash-chained append-only log; persistence that re-verifies the chain on load and rejects corrupt logs |
| `src/server.js` | Node-built-in HTTP server (no framework) + JSON API + static UI. Routes: `/api/health`, `/api/state`, `/api/proof`, `/api/evidence`, `/api/policy`, `/api/price/tick`, `/api/run`, `/api/try-account`, `/api/soroban` |
| `src/try-account.js` | "Try an account": pastes any Stellar testnet address, reads balances read-only from Horizon testnet, simulates a capped harvest. Nothing sent, no keys; cost basis is user-supplied since it isn't stored on-chain |
| `src/evidence.js` | The recorded testnet run, kept separate from the live proof log |
| `src/soroban.js` | Optional read of the on-chain caps mirror over Soroban RPC, behind `REAP_SOROBAN_CONTRACT_ID`; never throws — falls back to off-chain caps and says so |
| `public/` | Multi-page dark fintech UI: Home, Position, Every run, Try an account, Verify (recomputes the hash chain in the browser), Set up |
| `scripts/` | `testnet-setup.js` (Friendbot accounts, demo asset, market-maker offers, writes `.env`), `harvest.js` (one real offer-based run), `fund-testnet.js` |
| `contracts/caps/` | Soroban capped-permission contract (Rust) — see below |
| `api/index.mjs` | Vercel entrypoint: forces simulated mode, strips secrets, proof log in `/tmp` |

## The recorded testnet run

One real run is published as evidence (in `src/evidence.js`): 1,000 units at
$0.20 cost basis, simulated price $0.12 (−40% vs the 15% threshold). The
agent harvested 100 units — the cap, not the whole position — booked
**$8.00**, and bought back. Sell: ledger 6391374 (`e7d1ca2b…b76b8`, 100
units @ 0.09 XLM). Buy-back: ledger 6391375 (`a99003fb…b077`, 10.1 XLM).
Both hashes re-verified on Stellar Expert. The demo position in the app
uses the same numbers so screen and explorer tell one story. (The live
deployment currently also displays a second recorded run from 24 Dec that
isn't in this branch's `evidence.js` yet — the deploy is ahead of this
checkout.)

## The Soroban contract

`contracts/caps` mirrors the owner's caps on-chain in stroops and basis
points, so limits can be verified on the ledger, not just trusted from app
code:

- `init(owner, agent, threshold_bps, max_units, max_proceeds,
  cooldown_secs)` — first call only, then sealed.
- `set_caps(...)` — owner-only via `require_auth`; same ranges as
  `POLICY_LIMITS`.
- `authorize_harvest(units, proceeds, drawdown_bps)` — agent-only.
  Refuses with a named error when disabled, below threshold, over max
  units, over max proceeds, or in cooldown. On success it stamps the
  ledger time and emits a `harvest` event.
- `get_caps()` / `last_harvest()` — read-only views.

Honest framing: the Node server **still enforces caps off-chain** in
`src/policy.js` before every harvest — that's what the demo actually runs
on. The contract is the on-chain mirror and authorization gate; the server
only *reads* it back via `GET /api/soroban` when configured. It does not
yet gate harvests on the contract's answer.

## Deployment

- **Vercel** — `https://reap-iota.vercel.app/` (live, simulated only,
  submits nothing).
- **Render** — `render.yaml`, simulated by default.
- **Docker / Fly.io** — `Dockerfile` + `fly.toml`, `npm ci` / `npm start`,
  health check `/api/health`.

## Tests

- **61 Node tests** (`node --test`, no extra dependencies): policy ranges,
  proof-chain tamper detection, simulated + offer-based execution,
  server/API behaviour, UI contract checks, Soroban parsing/fallback.
- **10 Rust tests** for the contract: happy path, every rejection
  (disabled, below threshold, over units, over proceeds, cooldown
  boundary), `set_caps` range validation, second-init rejection,
  non-owner `set_caps` panic.

## Safety constraints (enforced, not just documented)

- Testnet only — the code refuses non-testnet Horizon hosts and network
  passphrases.
- No secrets in the repo: `.env` is gitignored; only `.env.example`
  placeholders are committed.
- No invented users, revenue, or metrics: every number on screen comes
  from the live API or the proof log.
- Honest labelling everywhere: testnet, simulated price feed, simulated
  execution, not tax advice.
