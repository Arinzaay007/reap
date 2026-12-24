# REAP — Book the loss. Keep the asset.

A tax-loss harvesting agent on **Stellar testnet**. REAP watches a position
against its cost basis. The owner sets hard caps once — a drawdown threshold,
a maximum units per run, a maximum proceeds amount, and a cooldown. When the
position falls past the threshold, the agent sells and buys back inside those
caps, so the loss is booked while the asset is kept. Every evaluation —
harvest, no-trigger, or blocked — is written to an append-only, hash-chained
proof log.

> **Testnet only. Not tax advice.**
> This demo moves no real money. Prices come from a live CoinGecko feed when
> a key is configured, and from a clearly labelled simulation otherwise
> (see Price feed below). Tax-loss harvesting rules vary by jurisdiction —
> consult a qualified tax professional.

## 4 clicks for judges

1. **The recorded sell** — 100 units sold on Stellar testnet, successful:
   https://stellar.expert/explorer/testnet/tx/e7d1ca2b975e65827cdcc372994834998f6c955390f680383db526118e8b76b8
2. **The recorded buy-back** — the same 100 units bought straight back, so
   the position ends where it started:
   https://stellar.expert/explorer/testnet/tx/a99003fb978787fc501cd841ae0b13608d1dc3f91251dfba1716bcf7c05db077
3. **The agent account** that signed both:
   https://stellar.expert/explorer/testnet/account/GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI
4. **Run it yourself, no keys** — `npm ci && npm start`, open
   <http://localhost:3000>, press **Check now**, then read the proof log at
   <http://localhost:3000/api/proof>. Full steps under
   [Check it yourself](#check-it-yourself-no-keys-needed).

Hosted demo (simulated mode, submits nothing):
https://reap-iota.vercel.app — or run it locally as above. Nothing in
the default mode touches the chain, and no keys or configuration are
needed.

## Pages

Each nav item is its own page: **Home** (`/`) hero, stats and recorded
evidence; **Position** (`/position`) position vs cost basis with Check now;
**Every run** (`/runs`) the full proof log; **Try an account** (`/try`)
paste any Stellar testnet address for a read-only, simulated capped
harvest — no money, no keys, nothing sent, and cost basis is supplied by
you because it is not stored on-chain; **Verify** (`/verify`) recomputes
the proof-log hash chain in your browser; **Set up** (`/setup`) the hard
caps every page obeys.

## Proof: two recorded testnet runs

These runs really happened on Stellar testnet. Run 1 is linked above; run 2 is below. The price that triggered it was simulated and the asset is a
demo asset with no market — that part is labelled, not hidden.

| | |
| --- | --- |
| Position | 1,000 units, cost basis $0.20 per unit |
| Price at evaluation | $0.12 (simulated) — 40% below cost |
| Owner caps | 15% drawdown threshold, max 100 units per run, max 50 XLM proceeds, 60-minute cooldown |
| What the agent did | Harvested 100 units (the cap, not the whole position): sold, then bought the same 100 back |
| Loss booked | $8.00 — 100 × ($0.20 − $0.12) |
| Position afterwards | 1,000 units again. The loss is on the record; the asset was kept |
| Sell | 100 units @ 0.09 XLM, ledger 6391374, successful |
| Buy-back | 100 units for 10.1 XLM, ledger 6391375, successful |
| Agent | `GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI` |

### Second recorded run — 24 Dec 2026

A fresh issuer/agent/market setup (the first agent's secret was not
available, so run 2 uses new Friendbot-funded testnet accounts and a new
demo asset issuer) repeated the same capped harvest: 1,000 units at $0.20
cost, $0.12 simulated price, 100 units harvested, $8.00 loss booked,
balance restored to 1,000 units (verified on Horizon testnet).

| | |
| --- | --- |
| Sell | 100 units @ 0.09 XLM (9 XLM proceeds), ledger 6419310, successful — https://stellar.expert/explorer/testnet/tx/895ca32a94c7cf25a59ce324c6e0ff082ee5b9c839ca18481bf17019da5b1f45 |
| Buy-back | 100 units for 10.1 XLM, ledger 6419311, successful — https://stellar.expert/explorer/testnet/tx/f5341723609d48b97c6f5d3ab617076a64ac56656359fcd4776e5501b5508ba5 |
| Agent | `GAJLTV35W5K6LXHN4NSGFHZ2KBYLPVB3IUTZYDNY6MJIVDNRPAVZZDL2` |
| Balances | Before REAP 1,000 / XLM 9,999.9999900 → after REAP 1,000 / XLM 9,999.7999700 |

Honest boundary: the deployed caps contract authorizes the run-1 agent
(`GAHNMG7Q…4WKI`), not this fresh run-2 agent, so `authorize_harvest` was
not called for run 2 — its caps were enforced by `src/policy.js`, same
numbers. The contract gate and this harvest are separate pieces of proof
until the owner re-points the contract agent.

The demo position in the app uses these same numbers, so what you see on
screen and what the explorer shows are one story, not two.

## Check it yourself (no keys needed)

```bash
git clone https://github.com/Arinzaay007/reap.git
cd reap
npm ci
npm test        # 62 tests, node:test, no extra dependencies
npm start       # then open http://localhost:3000
```

The default execution mode is `simulated`: the UI shows the position, caps
panel, drawdown, and proof log, and **Check now** runs an evaluation that is
logged whether or not it triggers. Simulated runs carry a local SHA-256 log
hash and no chain hash — the API says so (`stellarSellHash: null`), and the
recorded evidence above is shown separately from the live log.

Useful endpoints while it runs:

- `GET /api/state` — position, caps, and which price feed is active
- `GET /api/proof` — the hash-chained proof log, with chain verification
- `GET /api/evidence` — the recorded testnet run
- `GET /api/health` — network and execution mode
- `POST /api/try-account` — read-only testnet balance lookup + capped simulation (nothing sent)

## How it works

1. **Set hard caps** — threshold %, max units per run, max proceeds (XLM),
   cooldown. Caps are validated in `src/policy.js` and checked on every run
   before anything is sold.
2. **Watch** — the agent compares the current price with the recorded cost
   basis (see Price feed for where the price comes from).
3. **Sell + buy back** — past the threshold, and only inside the caps and
   cooldown, the agent sells up to the allowed size and buys the same units
   back. The cost basis resets to the buy-back price; the units are kept.
   A failed sell or buy-back is logged as `blocked`, never as a harvest.
4. **Proof** — every run goes into the hash-chained proof log
   (`src/proof.js`, persisted to `data/proof-log.json`). Each entry covers
   the hash of the one before it, so edits break the chain. Stellar
   transaction hashes appear only after a real testnet submit and link to
   Stellar Expert (testnet).

## Price feed

With `COINGECKO_API_KEY` set in the server environment, REAP reads a live
USD price from CoinGecko's Demo API (asset id configurable via
`COINGECKO_ASSET_ID`, default `stellar`; cached 60 seconds, 5-second
timeout). Without a key, on a rate limit, or on any API error, it falls
back to a seeded, deterministic simulated feed. Either way the UI and
`/api/state` say which source is active — `LIVE FEED · CoinGecko` with a
timestamp, or `SIMULATED FEED` with the fallback reason. The key lives in
the server environment only and is never committed to this repo.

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
| `src/soroban.js` | Optional on-chain caps mirror (Soroban RPC read, `REAP_SOROBAN_CONTRACT_ID`) |
| `contracts/caps/` | Soroban capped-permission contract (Rust) — see below |
| `src/try-account.js` | Read-only Horizon testnet lookup + capped Try-an-account simulation |
| `public/` | Multi-page dark fintech UI: Home, Position, Every run, Try an account, Verify, Set up |

Deploy: `render.yaml` and a `Dockerfile`/`fly.toml` are included
(build `npm ci`, start `npm start`, health check `/api/health`). A public
hosted instance, when one is up, runs in simulated mode only and submits
no transactions.

## Soroban capped-permission contract

`contracts/caps` is a small Rust Soroban contract that mirrors the owner's
caps from `src/policy.js` on chain, so the limits can be checked where
they matter — on the ledger, not just in app code:

- `init(owner, agent, threshold_bps, max_units, max_proceeds, cooldown_secs)`
  — sets the owner, the agent, and the opening caps. First call only.
- `set_caps(...)` — owner-only (`require_auth`), same ranges as
  `POLICY_LIMITS`: threshold 1–50%, cooldown at most 7 days.
- `authorize_harvest(units, proceeds, drawdown_bps)` — agent-only
  (`require_auth`). It refuses (with a named error) when the contract is
  disabled, the drawdown is below threshold, units or proceeds exceed
  the caps, or the cooldown since the last authorized harvest has not
  elapsed. On success it stamps the ledger time and emits a `harvest`
  event with the run's numbers.
- `get_caps()` / `last_harvest()` — read-only views.

Units and proceeds are stroops (10,000,000 per unit / XLM), percentages
are basis points (15% = 1500 bps).

### Build and test

```bash
cd contracts/caps
cargo test            # unit tests: happy path + every rejection
stellar contract build   # wasm32v1-none release build
```

### Deploy to testnet

```bash
stellar network add --global-friendbot testnet \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase "Test SDF Network ; September 2015"

stellar keys generate --network testnet deployer   # testnet key only
stellar contract deploy \
  --source deployer --network testnet \
  --wasm target/wasm32v1-none/release/reap_caps.wasm

stellar contract invoke --id <CONTRACT_ID> --source deployer --network testnet \
  -- init --owner <OWNER_G...> --agent <AGENT_G...> \
  --threshold_bps 1500 --max_units 1000000000 --max_proceeds 500000000 \
  --cooldown_secs 3600
```

Then point the server at it (optional — see below) and verify the caps
landed where you expect:

```bash
stellar contract invoke --id <CONTRACT_ID> --source deployer --network testnet -- get_caps
```

### Deployed on testnet

The caps contract is live on Stellar testnet:

- Contract: [`CD7FTTVSFM33CXET44NG23TPJOHDQ7A7YDACUCQA7UDC2UFRREDOMUPM`](https://stellar.expert/explorer/testnet/contract/CD7FTTVSFM33CXET44NG23TPJOHDQ7A7YDACUCQA7UDC2UFRREDOMUPM)
- Owner: `GCSVMGLB3FUAGNKKC44LUKPGUWUOS74YD5VFFHVTV2T334FE36O5EASY`
- Agent: `GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI`
- Caps on chain, read back with `get_caps`: threshold 1500 bps (15%),
  max 1,000,000,000 stroops (100 units), max proceeds 500,000,000
  stroops (50 XLM), cooldown 3600s, enabled.
- Transactions: [upload](https://stellar.expert/explorer/testnet/tx/8c4760bf530743372d6062e85c200dc7650a536fd8242345447bab5c196d7fbf),
  [create](https://stellar.expert/explorer/testnet/tx/22929b862a5b332ae56c8d775389425391451d5c69a9f2925c2d15abb3569bf9),
  [init](https://stellar.expert/explorer/testnet/tx/7c55907899a3514fe26641c9dc6f597b628c49baef77563f0d5dd7e2d66529fb).
- Checked by simulation against the live contract: an in-cap
  `authorize_harvest` (100 units) passes and asks for the agent's
  signature; an over-cap call (101 units) is refused with contract
  error #5 (`ExceedsMaxUnits`).

Point the server at it with `REAP_SOROBAN_CONTRACT_ID=CD7FTTVSFM33CXET44NG23TPJOHDQ7A7YDACUCQA7UDC2UFRREDOMUPM`
and `GET /api/soroban` reads the caps from chain.

### Honest note on what this does and doesn't do

The Node server **still enforces caps off-chain** in `src/policy.js`
before every harvest — that behaviour is unchanged, and it is what the
demo actually runs on. The contract is the on-chain mirror and the
authorization gate: it records the same limits in chain state and refuses
over-cap authorizations, so a judge can verify the caps independently of
this codebase. Wiring the server to *read* the contract is optional and
behind `REAP_SOROBAN_CONTRACT_ID` (`GET /api/soroban`); if the contract
is unconfigured or unreachable, the server falls back to the off-chain
caps and says so. Nothing here touches mainnet.

## Limits, honestly

- **Caps are enforced off-chain, mirrored on chain.** The policy checks in
  `src/policy.js` run before every harvest, and `contracts/caps` stores
  the same limits on Soroban testnet and refuses over-cap authorizations.
  The server does not yet gate harvests on the contract's answer — it only
  reads it back via `GET /api/soroban` when `REAP_SOROBAN_CONTRACT_ID` is
  set. The chain mirror is the verification layer, not the control layer,
  until the agent is wired to call `authorize_harvest` first.
- **Testnet, demo asset.** The recorded run used a demo asset with no
  real market and a simulated trigger price. No mainnet, no real money.
- **Proof log starts empty.** On a fresh clone or deployment the live log
  has no entries; the recorded run is presented separately as evidence.
  Entries appear as you run evaluations, and only real testnet submits
  carry chain hashes.
- **Hosted mode is simulated.** Any public deployment is read-and-simulate
  only; it holds no keys and submits nothing.
- **Simplified basis accounting** — a harvest resets the whole position's
  cost basis to the buy-back price; real lot-level accounting is out of
  scope.
- **Buy-back price** — in the simulated demo it is modelled at the same
  tick's price. The real testnet executor fills at fixed offer prices
  (0.09 sell / ≤0.11 buy-back by default), which is what the recorded
  run used; real assets need real DEX depth and slippage guards.
- **Not tax advice** — wash-sale rules, holding periods, and reporting
  treatment vary by jurisdiction. This is a testnet proof of concept.

## Safety constraints

- Testnet only — enforced in code, not just documentation.
- No secrets in the repo: `.env` is gitignored; only `.env.example`
  (placeholders) is committed.
- No invented users, revenue, or metrics: every number in the UI comes
  from the live API or the proof log.
