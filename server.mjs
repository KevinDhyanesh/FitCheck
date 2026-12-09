import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { get as httpsGet } from 'node:https';
import { gunzipSync, inflateSync, brotliDecompressSync } from 'node:zlib';
import { extractProduct, parseChart, pageText } from './extract.mjs';
import { visionConfigured, readChartImage, readProductText } from './vision.mjs';
import { scoreSizes } from './fit.mjs';

const root = fileURLToPath(new URL('./public/', import.meta.url));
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
        res.on('end', () => { try { resolve({ body: decompress(Buffer.concat(chunks), res.headers['content-encoding']), contentType: res.headers['content-type'] }); } catch { reject(new Error('The store sent a page Fitcheck could not decode.')); } });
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
async function shopifyProduct(url, html, hints) {
  if (!/cdn\.shopify\.com|Shopify\.theme|shopify-section/i.test(html)) return null;
  const u = new URL(url); const m = u.pathname.match(/^(.*\/products\/[^/?#]+)/);
  if (!m) return null;
  try {
    const { body } = await safeGet(`${u.origin}${m[1]}.json`, { accept: 'application/json', type: /json/i });
    const product = JSON.parse(body.toString('utf8')).product;
    return product?.body_html ? extractProduct(`<html>${product.body_html}</html>`, url, hints) : null;
  } catch { return null; }
}
async function productPage(raw, hints = {}) {
  const page = await safeGet(raw);
  const html = page.body.toString('utf8');
  const product = extractProduct(html, page.url, hints);
  if (!product.chart.length) {
    const shopify = await shopifyProduct(page.url, html, hints);
    if (shopify?.chart.length) product.chart = shopify.chart;
  }
  product.reader = 'table';
  if (product.chart.length || !visionConfigured()) return product;
  // No HTML table: let the model read size charts written as text, then size-chart pictures.
  try {
    const read = await readProductText(pageText(html), page.url, hints);
    for (const key of ['price', 'material', 'fit']) if (read[key] && !product[key]) product[key] = read[key];
    if (!product.sizes?.length && read.sizes?.length) product.sizes = read.sizes;
    if (read.chart.length) return { ...product, chart: read.chart, basis: read.basis, unitGuess: read.unitGuess, reader: 'ai-text' };
  } catch (e) { product.readerError = e.message; }
  for (const src of product.chartImages) {
    try {
      const image = await safeGet(src, { accept: 'image/*', type: /^image\/(png|jpe?g|webp|gif)/i, maxBytes: 5_000_000, wrongType: 'Not an image.' });
      const read = await readChartImage({ data: image.body.toString('base64'), mediaType: image.contentType.split(';')[0].replace('image/jpg', 'image/jpeg') }, hints);
      if (read.chart.length) return { ...product, chart: read.chart, basis: read.basis, unitGuess: read.unitGuess, reader: 'ai-image', chartImage: src };
    } catch (e) { product.readerError = e.message; }
  }
  return product;
}
export async function handleRequest(req, res) {
  const json = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    // Fitcheck only listens on this computer. Refusing other Host names stops a web page from
    // pointing its own domain at 127.0.0.1 (DNS rebinding) to use this server.
    const hostname = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) return json(403, { error: 'Open Fitcheck at http://127.0.0.1 on this computer.' });
    if (req.method === 'GET' && req.url === '/api/health') return json(200, { ok: true, vision: visionConfigured() });
    if (req.method === 'POST' && ['/api/import','/api/check','/api/parse','/api/read-chart'].includes(req.url)) {
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(403, { error: 'Cross-origin request rejected.' });
      let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > (req.url === '/api/read-chart' ? 14_000_000 : 60000)) return json(413, { error: 'Input is too large.' }); }
      let body;
      try { body = JSON.parse(raw); } catch { return json(400, { error: 'The request was not readable. Reload Fitcheck and try again.' }); }
      if (!body || typeof body !== 'object') return json(400, { error: 'The request was not readable. Reload Fitcheck and try again.' });
      const hints = { gender: ['women','men'].includes(body.gender) ? body.gender : undefined, category: ['tops','bottoms'].includes(body.category) ? body.category : undefined };
      if (req.url === '/api/import') return json(200, await productPage(body.url, hints));
      if (req.url === '/api/read-chart') {
        if (!visionConfigured()) return json(503, { error: 'The AI chart reader is not set up. Add ANTHROPIC_API_KEY and restart Fitcheck.' });
        const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(body.image || '');
        if (!m) return json(400, { error: 'Choose a PNG, JPG or WebP image.' });
        return json(200, await readChartImage({ mediaType: m[1], data: m[2] }, hints));
      }
      if (req.url === '/api/parse') return json(200, { chart: parseChart(body.text || '', body.unit) });
      if (!Array.isArray(body.chart) || body.chart.length > 30 || !body.profile || !['tops','bottoms'].includes(body.category) || !['garment','body'].includes(body.basis) || !['close','regular','relaxed'].includes(body.preference)) return json(400, { error: 'Check your measurements and chart settings.' });
      return json(200, { results: scoreSizes(body.profile, body.chart, body) });
    }
    if (req.method !== 'GET') return json(405, { error: 'Method not allowed' });
    const files = { '/api-client.mjs': ['api-client.mjs','text/javascript'], '/photo-table.mjs': ['photo-table.mjs','text/javascript'], '/fit.mjs': ['../fit.mjs','text/javascript'], '/extract.mjs': ['../extract.mjs','text/javascript'], '/brand-mark.svg': ['brand-mark.svg','image/svg+xml'], '/': ['index.html','text/html'], '/app.js': ['app.js','text/javascript'], '/style.css': ['style.css','text/css'] };
    const file = files[req.url?.split('?')[0]];
    if (!file) return json(404, { error: 'Not found' });
    res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': `${file[1]}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' }); res.end(await readFile(root + file[0]));
  } catch (e) { if (e?.status) return json(502, { error: e.status === 401 ? 'The AI chart reader key was rejected. Check ANTHROPIC_API_KEY.' : e.status === 429 ? 'The AI chart reader is busy. Wait a moment and try again.' : 'The AI chart reader is unavailable right now. Try again shortly.' }); json(400, { error: /proxy|tunnel|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|fetch failed/i.test(e.message || '') ? 'Could not connect to the store. Check the server internet connection, or upload a size-chart photo. Your existing chart is kept.' : e.message || 'Something went wrong.' }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  http.createServer(handleRequest).listen(Number(process.env.PORT) || 3000, '127.0.0.1', () => console.log(`Fitcheck is ready at http://127.0.0.1:${Number(process.env.PORT) || 3000}`));
}
