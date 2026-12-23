import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
export function loadEnv() {
  const path = join(import.meta.dirname, "../.env");
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m) { out[m[1]] = m[2]; process.env[m[1]] ??= m[2]; }
  }
  return out;
}
export function requireEnv(env, names) {
  for (const n of names) if (!env[n]) throw new Error(`Missing ${n} in .env — run npm run testnet:setup first.`);
}
