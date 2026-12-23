// Recorded real testnet run (22 Dec 2026), from main's v0.2 harvest CLI.
// Both hashes were re-verified on Stellar Expert on 2026-12-23:
// sell = ledger 6391374, sell offer 100 REAP @ 0.09 XLM (Successful);
// buy-back = ledger 6391375, 10.1 XLM -> 100 REAP (Successful).
// This is imported evidence, not a run made by this branch's code — the
// UI labels it as recorded, and the live proof log stays separate.
export const RECORDED_RUNS = [
  {
    at: "2026-12-22T23:02:12.880Z",
    network: "Stellar testnet",
    priceFeed: "simulated",
    simulated: false,
    recorded: true,
    quantity: 1000,
    costBasisUsd: 0.2,
    currentPriceUsd: 0.12,
    drawdownPct: 40,
    harvestQuantity: 100,
    bookedLossUsd: 8,
    sellTx: "e7d1ca2b975e65827cdcc372994834998f6c955390f680383db526118e8b76b8",
    sellLedger: 6391374,
    buyTx: "a99003fb978787fc501cd841ae0b13608d1dc3f91251dfba1716bcf7c05db077",
    buyLedger: 6391375,
    verifiedOnStellarExpert: "2026-12-23",
    sellUrl: "https://stellar.expert/explorer/testnet/tx/e7d1ca2b975e65827cdcc372994834998f6c955390f680383db526118e8b76b8",
    buyUrl: "https://stellar.expert/explorer/testnet/tx/a99003fb978787fc501cd841ae0b13608d1dc3f91251dfba1716bcf7c05db077",
    agent: "GAHNMG7Q3UWP4QZGDSGN5W6DDVTDOJOPYCDXRXYYRZOBWL7MIC4C4WKI",
  },
];
