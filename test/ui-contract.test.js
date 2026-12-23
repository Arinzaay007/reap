import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Contract guards for the honesty / safety promises the UI and code make.
// These read the shipped files so a label or guard cannot silently disappear.

const html = readFileSync('public/index.html', 'utf8');
const appJs = readFileSync('public/app.js', 'utf8');
const css = readFileSync('public/styles.css', 'utf8');

test('UI carries the honesty labels: testnet, simulated feed, not tax advice', () => {
  assert.match(html, /Stellar testnet only/);
  assert.match(html, /Simulated price feed/);
  assert.match(html, /Not tax advice/);
  assert.match(html, /SIMULATED FEED/);
});

test('every DOM id app.js touches exists in the HTML', () => {
  const defined = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const used = [...appJs.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(used.length > 20, 'expected app.js to render many fields');
  for (const id of used) assert.ok(defined.has(id), `missing #${id} in index.html`);
});

test('trigger price is rendered from server state, never hard-coded', () => {
  assert.match(html, /id="triggerPrice"/);
  assert.match(appJs, /state\.position\.triggerPrice/);
});

test('mobile nav is wrapped, not hidden', () => {
  assert.doesNotMatch(css, /\.site-header nav\s*\{\s*display:\s*none/);
  assert.match(css, /@media \(max-width: 900px\)/);
});

test('no non-testnet Horizon host anywhere in shipped code or UI', () => {
  const scan = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? scan(p) : [p];
  });
  for (const file of [...scan('src'), ...scan('public')]) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /horizon\.stellar\.org/, `${file} references the mainnet Horizon host`);
    assert.doesNotMatch(text, /Networks\.MAINNET/, `${file} references MAINNET`);
  }
});
