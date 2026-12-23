// Vercel entry. The public deployment is a simulated demo: execution mode
// is forced to simulated and any secret in the environment is dropped, so
// this function can never submit a Stellar transaction. Proof log lives
// in /tmp (ephemeral per instance). Real testnet runs stay local/Render.
import { createHandler, createState } from '../src/server.js';

const env = {
  ...process.env,
  REAP_EXECUTION_MODE: 'simulated',
  STELLAR_SECRET_KEY: '',
  REAP_AGENT_SECRET: '',
};

let handler = null;
export default function reap(req, res) {
  handler ??= createHandler(createState(env, { proofFile: '/tmp/reap-proof-log.json' }));
  return handler(req, res);
}
