// Stellar TESTNET only. Refuses mainnet passphrase.
import { Asset, Horizon, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

export const TESTNET_PASSPHRASE = Networks.TESTNET;
export const HORIZON = "https://horizon-testnet.stellar.org";
export const server = new Horizon.Server(HORIZON);

export async function fund(publicKey) {
  const account = await fetch(`${HORIZON}/accounts/${publicKey}`);
  if (account.ok) return;
  const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`friendbot failed HTTP ${res.status}`);
}

export async function submit(keypair, operations, memo) {
  const account = await server.loadAccount(keypair.publicKey());
  let builder = new TransactionBuilder(account, { fee: "10000", networkPassphrase: TESTNET_PASSPHRASE });
  for (const op of operations) builder = builder.addOperation(op);
  const tx = builder.setTimeout(120).build();
  tx.sign(keypair);
  const result = await server.submitTransaction(tx);
  return result.hash;
}

export async function balances(publicKey) {
  const account = await server.loadAccount(publicKey);
  return account.balances;
}

export function assetFromEnv(env) {
  return new Asset(env.REAP_ASSET_CODE || "REAP", env.REAP_ISSUER_ACCOUNT);
}
