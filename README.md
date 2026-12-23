# REAP — book the loss, keep the asset

**REAP** (Realize losses, Exit and re-Accumulate with Proof) is a
capped-permission tax-loss harvesting agent on Stellar.

An owner funds a capped agent vault and sets hard limits: drawdown
threshold, max quantity per run, max proceeds, cooldown. The agent
monitors a position against its cost basis. When value falls past the
owner's threshold, it sells on the Stellar DEX and buys the same
quantity straight back — booking the loss while keeping the asset —
and logs every run with transaction hashes as proof.

> Honest tax wording: REAP books the loss and records proof. Whether
> that loss reduces your tax depends on your jurisdiction (capital-loss
> offset and wash-sale rules vary). REAP does not guarantee tax savings
> and is not tax advice.

## Who it is for
Crypto holders on Stellar who want losses harvested automatically
under limits they control, without handing an agent unlimited keys:
the agent can only trade the capped vault it was funded with, inside
owner-set caps enforced before every run.

## What runs today (Stellar testnet)
- Owner policy + decision engine (`src/policy.js`, unit-tested)
- Demo asset issued on testnet, agent position seeded, market-maker
  offers placed on the testnet DEX (`npm run testnet:setup`)
- Harvest run: **real testnet sell + buy-back transactions**
  (`npm run harvest`), asset quantity restored, proof log in
  `data/runs.json`
- Dashboard (`npm start`, http://localhost:8788): position, threshold,
  caps, decision, proof log with explorer links

### Evidence (testnet, 22 Dec 2026)
Agent: `GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI`
Position: 1,000 REAP, cost basis $0.20, simulated current price $0.12
(−40%, threshold 15%) → harvested 100 REAP (cap), booked $8.00 loss.
- Sell 100 REAP → XLM: https://stellar.expert/explorer/testnet/tx/e7d1ca2b975e65827cdcc372994834998f6c955390f680383db526118e8b76b8
- Buy back 100 REAP: https://stellar.expert/explorer/testnet/tx/a99003fb978787fc501cd841ae0b13608d1dc3f91251dfba1716bcf7c05db077
- Balance after: 1,000 REAP restored; cost was 0.20 XLM spread/fees.

## Run it
```bash
npm ci
npm test          # decision/cap logic
npm run demo      # simulated scenarios, no chain
npm run testnet:setup   # friendbot accounts, asset, DEX offers -> .env
npm run harvest   # real testnet sell + buy-back, prints tx hashes
npm start         # dashboard on http://localhost:8788
```
Testnet only. Secrets are generated into git-ignored `.env`; never
commit it, never use these keys on mainnet.

## Honest limits
- **Price feed is simulated** in this demo (labelled everywhere). A
  production version reads a real price/PnL feed and the owner's
  actual cost basis from trade history.
- Caps are enforced in agent code over a capped vault, not yet by a
  Soroban smart-account permission. That is the next step.
- Demo liquidity is our own market-maker offers on testnet; real
  assets need real DEX depth and slippage guards.
- One asset, one position, threshold trigger only. No tax filing,
  no jurisdiction engine, no guaranteed savings.

## Product app (v0.2)
Landing + app in one page (`npm start`, port 8788 / $PORT): hero,
how-it-works, position vs cost basis with a simulated-price slider,
owner-permission caps, proof log (recorded real testnet run seeded
from `src/evidence.js`, Stellar Expert links), limits & safety.
Demo harvest button: simulated + labelled on the public deployment
(no fake hashes, cooldown enforced); real testnet only locally with
`REAP_ENABLE_TESTNET_HARVEST=1` and `.env` keys. Deployable on Render
via `render.yaml` (free plan, no env vars, no secrets; free tier may
sleep ~30-60s on first load, demo state ephemeral).
