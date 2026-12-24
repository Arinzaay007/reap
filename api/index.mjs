// Vercel entry. The public deployment is a simulated demo: execution mode
// is forced to simulated and any secret in the environment is dropped, so
// this function can never submit a Stellar transaction. Proof log lives
// in /tmp (ephemeral per instance). Real testnet runs stay local.
//
// The server module is loaded with a dynamic import inside the handler:
// a static import that fails at module load surfaces on Vercel only as an
// opaque FUNCTION_INVOCATION_FAILED, while this way any load error is
// returned as JSON we can actually read and fix.
//
// The handler speaks both invocation styles: classic Node (req, res) and
// the Web standard (Request) -> Response, adapting the latter onto the
// Node-style handler in src/server.js.
import { EventEmitter } from 'node:events';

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

async function getHandler() {
  handlerPromise ??= loadHandler();
  try {
    return await handlerPromise;
  } catch (err) {
    handlerPromise = null;
    throw err;
  }
}

async function handleWebRequest(request) {
  const handler = await getHandler();
  const url = new URL(request.url);
  const req = new EventEmitter();
  req.url = url.pathname + url.search;
  req.method = request.method;
  req.headers = Object.fromEntries(request.headers.entries());
  if (!req.headers.host) req.headers.host = url.host;

  let status = 200;
  let headers = {};
  const chunks = [];
  const res = {
    headersSent: false,
    writeHead(code, hdrs) { status = code; headers = { ...headers, ...hdrs }; this.headersSent = true; return this; },
    setHeader(name, value) { headers[name] = value; },
    write(chunk) { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); return true; },
    end(chunk) { if (chunk) this.write(chunk); this.headersSent = true; },
  };

  const done = Promise.resolve(handler(req, res));
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const body = await request.text();
    if (body) req.emit('data', body);
  }
  req.emit('end');
  await done;
  return new Response(Buffer.concat(chunks), { status, headers });
}

export default async function reap(req, res) {
  // Web standard invocation: a Request and no Node response object.
  if (res === undefined && req && typeof req.headers?.get === 'function') {
    try {
      return await handleWebRequest(req);
    } catch (err) {
      return Response.json({ ok: false, error: `REAP failed to start: ${err.message}` }, { status: 500 });
    }
  }
  try {
    const handler = await getHandler();
    return await handler(req, res);
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ ok: false, error: `REAP failed to start: ${err.message}` }));
  }
}
