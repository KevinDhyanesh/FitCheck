import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleRequest, rateLimited } from '../server.mjs';

async function request(url, body, headers = {}) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  Object.assign(req, { url, method: body === undefined ? 'GET' : 'POST', headers: { host: 'localhost:3000', ...headers }, socket: { remoteAddress: '203.0.113.9' } });
  let status, sent, payload;
  await handleRequest(req, { writeHead(code, h) { status = code; sent = h; }, end(data) { payload = String(data); } });
  return { status, headers: sent, payload };
}

test('every response carries security headers, including a content security policy', async () => {
  const r = await request('/');
  assert.equal(r.status, 200);
  assert.match(r.headers['Content-Security-Policy'], /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(r.headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.equal(r.headers['X-Frame-Options'], 'DENY');
  assert.equal(r.headers['X-Content-Type-Options'], 'nosniff');
});

test('unknown host names are refused when no public host is configured', async () => {
  assert.equal((await request('/', undefined, { host: 'fitcheck.example.com' })).status, 403);
});

test('a same-site request over HTTPS (behind a hosting proxy) is accepted', async () => {
  const r = await request('/api/parse', { text: 'Size,Chest\nM,100' }, { origin: 'https://localhost:3000' });
  assert.equal(r.status, 200);
});

test('product imports are rate limited per visitor, per minute', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 5);
  for (let i = 0; i < 10; i++) assert.equal(rateLimited('/api/import', '198.51.100.1', now), false);
  assert.equal(rateLimited('/api/import', '198.51.100.1', now), true);
  assert.equal(rateLimited('/api/import', '198.51.100.2', now), false, 'another visitor has their own budget');
  assert.equal(rateLimited('/api/import', '198.51.100.1', now + 60_000), false, 'the budget refills the next minute');
});

test('a rate-limited request gets a 429 with a plain explanation', async () => {
  let r;
  for (let i = 0; i < 125; i++) r = await request('/api/parse', { text: '' });
  assert.equal(r.status, 429);
  assert.match(r.payload, /Too many requests/);
});

test('hosted with PUBLIC_HOSTS, the public domain is served with HSTS and other domains are refused', async () => {
  const { execFileSync } = await import('node:child_process');
  const script = `
    import { Readable } from 'node:stream';
    import { handleRequest } from ${JSON.stringify(new URL('../server.mjs', import.meta.url).href)};
    const out = [];
    for (const host of ['fitcheck.example.com', 'evil.example']) {
      const req = Object.assign(Readable.from([]), { url: '/', method: 'GET', headers: { host } });
      await handleRequest(req, { writeHead(code, h) { out.push([code, h['Strict-Transport-Security'] || '']); }, end() {} });
    }
    console.log(JSON.stringify(out));`;
  const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, PUBLIC_HOSTS: 'fitcheck.example.com' } }).toString());
  assert.deepEqual(out, [[200, 'max-age=31536000'], [403, 'max-age=31536000']]);
});

test('the self-hosted interface fonts are served as woff2', async () => {
  for (const font of ['/fonts/archivo.woff2', '/fonts/permanent-marker.woff2', '/fonts/rubik-wet-paint.woff2']) {
    const r = await request(font);
    assert.equal(r.status, 200, font);
    assert.equal(r.headers['Content-Type'], 'font/woff2');
  }
});
