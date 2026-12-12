import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { get as httpsGet } from 'node:https';
import { gunzipSync, gzipSync, inflateSync, brotliDecompressSync } from 'node:zlib';
import { extractProduct, parseChart, sizeGuideLinks } from './extract.mjs';
import { scoreSizes } from './fit.mjs';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const modules = fileURLToPath(new URL('./node_modules/', import.meta.url));
// The on-device chart reader: ONNX Runtime (WebAssembly), the esearch-ocr pipeline and PaddleOCR models.
const ASSETS = {
  '/vendor/ort/ort.wasm.min.mjs': [modules + 'onnxruntime-web/dist/ort.wasm.min.mjs', 'text/javascript'],
  '/vendor/ort/ort-wasm-simd-threaded.mjs': [modules + 'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'text/javascript'],
  '/vendor/ort/ort-wasm-simd-threaded.wasm': [modules + 'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'application/wasm'],
  '/vendor/esearch-ocr.js': [modules + 'esearch-ocr/dist/esearch-ocr.js', 'text/javascript'],
  '/models/ocr-det.onnx': [modules + 'paddle-ocr-onnx-models/models/ch_PP-OCRv4_det_infer.onnx', 'application/octet-stream'],
  '/models/ocr-rec.onnx': [modules + 'paddle-ocr-onnx-models/models/en_PP-OCRv4_rec.onnx', 'application/octet-stream'],
  '/models/ocr-keys.txt': [root + 'models/en_dict.txt', 'text/plain; charset=utf-8']
};
// Hosting. Run locally, DripCheck answers only on this computer. Hosted, PUBLIC_HOSTS (comma-separated) names
// the domains it may be reached at; Render's own address is added automatically.
const PUBLIC_HOSTS = [...(process.env.PUBLIC_HOSTS || '').split(','), process.env.RENDER_EXTERNAL_HOSTNAME || '']
  .map(h => h.trim().toLowerCase()).filter(Boolean);
export const hosted = () => PUBLIC_HOSTS.length > 0;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
// Behind a hosting proxy the visitor's address is in X-Forwarded-For; locally it is never trusted.
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || !!process.env.RENDER;
function clientAddress(req) {
  const forwarded = TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  return forwarded || req.socket?.remoteAddress || 'unknown';
}
// Requests per visitor per minute. Store fetches cost the most, so they get the smallest budget.
const LIMITS = { '/api/import': 10, '/api/chart-image': 20, '/api/parse': 120, '/api/check': 120 };
const buckets = new Map();
export function rateLimited(route, client, now = Date.now()) {
  const key = `${route} ${client}`, minute = Math.floor(now / 60000);
  const bucket = buckets.get(key);
  if (!bucket || bucket.minute !== minute) { buckets.set(key, { minute, count: 1 }); if (buckets.size > 50000) buckets.clear(); return false; }
  return ++bucket.count > (LIMITS[route] ?? 60);
}
// At most this many store fetches run at once, whoever asks.
let outbound = 0;
const MAX_OUTBOUND = Number(process.env.MAX_OUTBOUND) || 20;
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  // Scripts only from DripCheck itself; WebAssembly for the chart reader; store product images over HTTPS.
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};
export const VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
// The reader's files come from `npm install`; a fresh download or an update without it has none.
// The 3D fitting stage: three.js from `npm install`. Kept apart from ASSETS so a missing copy never blocks the chart reader.
const VENDOR = {
  '/vendor/three/three.module.js': modules + 'three/build/three.module.js',
  '/vendor/three/three.core.js': modules + 'three/build/three.core.js'
};
const gzipped = new Map();
export const readerInstalled = () => Object.values(ASSETS).every(([file]) => existsSync(file));
export const READER_MISSING = hosted() ? 'The chart reader is unavailable right now. Try again later, or paste a product link.' : 'The chart reader is not installed. Close DripCheck, then start it with Start Fitcheck.cmd (or run npm install in the FitCheck folder) and reload this page.';
function publicAddress(address) {
  if (address.includes(':')) return false; // IPv4-only fetch validation, including mapped-address protection.
  const p = address.split('.').map(Number);
  return !(p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || (p[0] === 198 && [18,19].includes(p[1])));
}
const BROWSER_HEADERS = {
  // Many stores reject unknown bots outright; ask like a regular browser would.
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br'
};
function decompress(buffer, encoding = '') {
  if (/\bbr\b/i.test(encoding)) return brotliDecompressSync(buffer, { maxOutputLength: 20_000_000 });
  if (/gzip/i.test(encoding)) return gunzipSync(buffer, { maxOutputLength: 20_000_000 });
  if (/deflate/i.test(encoding)) return inflateSync(buffer, { maxOutputLength: 20_000_000 });
  return buffer;
}
// Fetch a public HTTPS resource with DNS pinning, size limits and a redirect cap.
export async function safeGet(raw, { accept = 'text/html', type = /text\/html/i, maxBytes = 3_000_000, notFound = 'The store blocked access or the page is unavailable. Upload a photo of its size chart instead.', wrongType = 'This link does not point to a product webpage.' } = {}) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('Enter a complete product URL, starting with https://.'); }
  for (let redirects = 0; redirects < 5; redirects++) {
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Use a public HTTPS product link.');
    const addresses = await lookup(url.hostname, { all: true, family: 4 });
    if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw new Error('This address cannot be imported.');
    // Pin the approved DNS answer so a second lookup cannot target a private address.
    const result = await new Promise((resolve, reject) => {
      const req = httpsGet(url, { headers: { ...BROWSER_HEADERS, Accept: accept }, lookup: (_host, opts, cb) => opts.all ? cb(null, addresses) : cb(null, addresses[0].address, 4) }, res => {
        if ([301,302,303,307,308].includes(res.statusCode)) { res.resume(); resolve({ redirect: res.headers.location }); return; }
        if (res.statusCode !== 200) { res.resume(); reject(new Error(notFound)); return; }
        if (!type.test(res.headers['content-type'] || '')) { res.resume(); reject(new Error(wrongType)); return; }
        let bytes = 0; const chunks = [];
        res.on('data', c => { bytes += c.length; if (bytes > maxBytes) req.destroy(new Error('This page is too large. Upload a photo of the size chart instead.')); else chunks.push(c); });
        res.on('end', () => { try { resolve({ body: decompress(Buffer.concat(chunks), res.headers['content-encoding']), contentType: res.headers['content-type'] }); } catch { reject(new Error('The store sent a page DripCheck could not decode.')); } });
        res.on('error', reject);
      });
      const timer = setTimeout(() => req.destroy(new Error('The store took too long. Upload a photo of the size chart instead.')), 15000);
      req.on('close', () => clearTimeout(timer)); req.on('error', reject);
    });
    if (result.redirect) { url = new URL(result.redirect, url); continue; }
    return { ...result, url: url.href };
  }
  throw new Error('Too many redirects. Use the final product link.');
}
// Shopify stores expose the product, including its description tables, as JSON.
async function shopifyProduct(url, html, hints, get = safeGet) {
  if (!/cdn\.shopify\.com|Shopify\.theme|shopify-section/i.test(html)) return null;
  const u = new URL(url); const m = u.pathname.match(/^(.*\/products\/[^/?#]+)/);
  if (!m) return null;
  try {
    const { body } = await get(`${u.origin}${m[1]}.json`, { accept: 'application/json', type: /json/i });
    const product = JSON.parse(body.toString('utf8')).product;
    return product?.body_html ? extractProduct(`<html>${product.body_html}</html>`, url, hints) : null;
  } catch { return null; }
}
export async function productPage(raw, hints = {}, get = safeGet) {
  const page = await get(raw);
  const html = page.body.toString('utf8');
  const product = extractProduct(html, page.url, hints);
  if (!product.chart.length) {
    const shopify = await shopifyProduct(page.url, html, hints, get);
    if (shopify?.chart.length) { product.chart = shopify.chart; product.basis = shopify.basis ?? null; }
  }
  // Many stores keep the size chart on a separate "size guide" page linked from the product.
  for (const link of product.chart.length ? [] : sizeGuideLinks(html, page.url)) {
    try {
      const guide = await get(link);
      const found = extractProduct(guide.body.toString('utf8'), guide.url, hints);
      if (found.chart.length) { product.chart = found.chart; product.basis = found.basis; product.chartSource = guide.url; break; }
      for (const src of found.chartImages) if (!product.chartImages.includes(src)) product.chartImages.push(src);
    } catch {}
  }
  product.chartImages = product.chartImages.slice(0, 4);
  return product;
}
// Size-chart pictures from a store are fetched here (the browser cannot read other sites' images)
// and read by the on-device reader in the browser.
async function chartImage(raw) {
  const image = await safeGet(raw, { accept: 'image/*', type: /^image\/(png|jpe?g|webp|gif)/i, maxBytes: 8_000_000, notFound: 'The size-chart picture is unavailable.', wrongType: 'This link is not a picture.' });
  return { type: image.contentType.split(';')[0].replace('image/jpg', 'image/jpeg'), body: image.body };
}
export async function handleRequest(req, res) {
  const secure = hosted() ? { ...SECURITY_HEADERS, 'Strict-Transport-Security': 'max-age=31536000' } : SECURITY_HEADERS;
  const head = (code, headers) => res.writeHead(code, { ...secure, ...headers });
  const json = (code, data) => { head(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    // Refusing unknown Host names stops a web page from pointing its own domain at this server (DNS rebinding).
    const hostname = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
    if (!LOCAL_HOSTS.includes(hostname) && !PUBLIC_HOSTS.includes(hostname)) return json(403, { error: hosted() ? 'Unknown address.' : 'Open DripCheck at http://127.0.0.1 on this computer.' });
    if (req.method === 'GET' && req.url === '/api/health') return json(200, { ok: true, version: VERSION, reader: readerInstalled() });
    if (req.method === 'POST' && ['/api/import','/api/check','/api/parse','/api/chart-image'].includes(req.url)) {
      if (req.headers.origin && ![`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin)) return json(403, { error: 'Cross-origin request rejected.' });
      if (rateLimited(req.url, clientAddress(req))) return json(429, { error: 'Too many requests. Wait a minute and try again.' });
      let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 60000) return json(413, { error: 'Input is too large.' }); }
      let body;
      try { body = JSON.parse(raw); } catch { return json(400, { error: 'The request was not readable. Reload DripCheck and try again.' }); }
      if (!body || typeof body !== 'object') return json(400, { error: 'The request was not readable. Reload DripCheck and try again.' });
      const hints = { gender: ['women','men'].includes(body.gender) ? body.gender : undefined, category: ['tops','bottoms'].includes(body.category) ? body.category : undefined };
      if (req.url === '/api/import' || req.url === '/api/chart-image') {
        if (outbound >= MAX_OUTBOUND) return json(503, { error: 'DripCheck is busy. Try again in a moment, or upload a photo of the size chart.' });
        outbound++;
        try {
          if (req.url === '/api/import') return json(200, await productPage(body.url, hints));
          const image = await chartImage(body.url);
          head(200, { 'Content-Type': image.type, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'" });
          return res.end(image.body);
        } finally { outbound--; }
      }
      if (req.url === '/api/parse') return json(200, { chart: parseChart(body.text || '', body.unit) });
      if (!Array.isArray(body.chart) || body.chart.length > 30 || !body.profile || !['tops','bottoms'].includes(body.category) || !['garment','body'].includes(body.basis) || !['close','regular','relaxed','oversized'].includes(body.preference)) return json(400, { error: 'Check your measurements and chart settings.' });
      return json(200, { results: scoreSizes(body.profile, body.chart, body) });
    }
    if (req.method !== 'GET') return json(405, { error: 'Method not allowed' });
    const files = { '/api-client.mjs': ['api-client.mjs','text/javascript'], '/photo-table.mjs': ['photo-table.mjs','text/javascript'], '/chart-ocr.mjs': ['chart-ocr.mjs','text/javascript'], '/ocr-engine.mjs': ['ocr-engine.mjs','text/javascript'], '/fit.mjs': ['../fit.mjs','text/javascript'], '/extract.mjs': ['../extract.mjs','text/javascript'], '/brand-mark.svg': ['brand-mark.svg','image/svg+xml'], '/': ['index.html','text/html'], '/app.js': ['app.js','text/javascript'], '/style.css': ['style.css','text/css'], '/studio.js': ['studio.js','text/javascript'], '/studio-3d.js': ['studio-3d.js','text/javascript'], '/garment-type.mjs': ['garment-type.mjs','text/javascript'] };
    const path = req.url?.split('?')[0];
    const asset = ASSETS[path];
    if (asset) {
      if (!existsSync(asset[0])) return json(503, { error: READER_MISSING });
      // The on-device reader's runtime and models are large and never change for an installed version.
      head(200, { 'Cache-Control': 'public, max-age=604800', 'Content-Type': asset[1] });
      return res.end(await readFile(asset[0]));
    }
    if (VENDOR[path]) {
      if (!existsSync(VENDOR[path])) return json(404, { error: 'Not found' });
      // About 2 MB as shipped: compress once and keep it, since it never changes for an installed version.
      const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      if (gzip && !gzipped.has(path)) gzipped.set(path, gzipSync(await readFile(VENDOR[path])));
      head(200, { 'Cache-Control': 'public, max-age=604800', 'Content-Type': 'text/javascript; charset=utf-8', 'Vary': 'Accept-Encoding', ...(gzip ? { 'Content-Encoding': 'gzip' } : {}) });
      return res.end(gzip ? gzipped.get(path) : await readFile(VENDOR[path]));
    }
    // Self-hosted typefaces: any .woff2 dropped into public/fonts, by a plain file name only.
    if (/^\/fonts\/[a-z0-9-]+\.woff2$/.test(path || '') && existsSync(root + path.slice(1))) {
      head(200, { 'Cache-Control': 'public, max-age=604800', 'Content-Type': 'font/woff2' });
      return res.end(await readFile(root + path.slice(1)));
    }
    const file = files[path];
    if (!file) return json(404, { error: 'Not found' });
    // Hosted, pages may be cached briefly; locally they always reload so an update shows at once.
    head(200, { 'Cache-Control': hosted() ? 'public, max-age=300' : 'no-store', 'Content-Type': `${file[1]}; charset=utf-8` }); res.end(await readFile(root + file[0]));
  } catch (e) { json(400, { error: /proxy|tunnel|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|fetch failed/i.test(e.message || '') ? (hosted() ? 'Could not connect to the store. Upload a photo of its size chart instead. Your existing chart is kept.' : 'Could not connect to the store. Check the server internet connection, or upload a size-chart photo. Your existing chart is kept.') : e.message || 'Something went wrong.' }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!readerInstalled()) console.warn(READER_MISSING);
  // Hosted, listen on every interface so the host's proxy can reach the server; locally, only this computer.
  const bind = process.env.HOST || (hosted() ? '0.0.0.0' : '127.0.0.1'), port = Number(process.env.PORT) || 3000;
  const server = http.createServer(handleRequest);
  server.requestTimeout = 90_000; server.headersTimeout = 20_000;
  server.listen(port, bind, () => console.log(hosted() ? `DripCheck is serving ${PUBLIC_HOSTS.join(', ')} on ${bind}:${port}` : `DripCheck is ready at http://127.0.0.1:${port}`));
}
