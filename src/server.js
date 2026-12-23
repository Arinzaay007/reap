import { createApp } from "./app.js";

// Real testnet demo harvests only with explicit opt-in AND local keys.
// Public deployment sets neither -> simulated, labelled, no secrets.
let testnetHarvest = null;
if (process.env.REAP_ENABLE_TESTNET_HARVEST === "1") {
  ({ testnetHarvest } = await import("./harvest.js"));
}
const app = createApp({ testnetHarvest });
const port = Number(process.env.PORT || 8788);
app.listen(port, "0.0.0.0", () =>
  console.log(`REAP http://localhost:${port} (demo harvest: ${testnetHarvest ? "Stellar testnet" : "simulated"})`));
