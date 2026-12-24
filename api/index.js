// Vercel entry. The public deployment is a simulated demo: execution mode
// is forced to simulated and any secret in the environment is dropped, so
// this function can never submit a Stellar transaction. Proof log lives
// in /tmp (ephemeral per instance). Real testnet runs stay local.
//
// The server module is loaded with a dynamic import inside the handler:
// a static import that fails at module load surfaces on Vercel only as an
// opaque FUNCTION_INVOCATION_FAILED, while this way any load error is
// returned as JSON we can actually read and fix.
let handlerPromise = null;

async function loadHandler() {
  const { createHandler, createState } = await import('../src/server.js');
  const env = {
    ...process.env,
    REAP_EXECUTION_MODE: 'simulated',
    STELLAR_SECRET_KEY: '',
    REAP_AGENT_SECRET: '',
  };
  return createHandler(createState(env, { proofFile: '/tmp/reap-proof-log.json' }));
}

export default async function reap(req, res) {
  try {
    handlerPromise ??= loadHandler();
    const handler = await handlerPromise;
    return await handler(req, res);
  } catch (err) {
    handlerPromise = null;
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ ok: false, error: `REAP failed to start: ${err.message}` }));
  }
}
