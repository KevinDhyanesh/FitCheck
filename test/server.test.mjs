import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleRequest } from '../server.mjs';
import { readFileSync } from 'node:fs';

async function request(url, body, extraHeaders = {}) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  Object.assign(req,{url,method:body === undefined ? 'GET' : 'POST', headers:{host:'localhost:3000',...extraHeaders}});
  let status, payload;
  await handleRequest(req,{writeHead(code){status=code;},end(data){payload=String(data);}});
  return {status,payload};
}
test('homepage serves the application', async () => {
  const r=await request('/'); assert.equal(r.status,200); assert.match(r.payload,/Your measurements/);
});
test('chart parsing and fit comparison work through request handlers', async () => {
  const parsed=await request('/api/parse',{text:'Size,Chest,Shoulder,Length\nM,106,46,71',unit:'cm'});
  const {chart}=JSON.parse(parsed.payload);
  const r=await request('/api/check',{profile:{chest:100,shoulder:44,length:71},chart,category:'tops',basis:'garment',preference:'regular'});
  assert.equal(r.status,200); assert.equal(JSON.parse(r.payload).results[0].label,'Excellent fit');
});
test('rejects private product URLs before making an outbound request', async () => {
  const r=await request('/api/import',{url:'https://127.0.0.1'});
  assert.equal(r.status,400); assert.match(r.payload,/cannot be imported/);
});
test('rejects requests from a different origin', async () => {
  const r=await request('/api/parse',{text:''},{origin:'https://unrelated.example'});
  assert.equal(r.status,403);
});
test('rejects non-HTTPS product links', async () => {
  const r=await request('/api/import',{url:'http://example.com/product'});
  assert.equal(r.status,400); assert.match(r.payload,/HTTPS/);
});
test('the on-device chart reader and its models are served locally', async () => {
  for (const path of ['/ocr-engine.mjs','/chart-ocr.mjs','/vendor/esearch-ocr.js','/vendor/ort/ort.wasm.min.mjs','/models/ocr-keys.txt']) assert.equal((await request(path)).status, 200, path);
});
test('size-chart pictures can only be fetched from public HTTPS addresses', async () => {
  const r=await request('/api/chart-image',{url:'https://127.0.0.1/chart.png'});
  assert.equal(r.status,400); assert.match(r.payload,/cannot be imported/);
});
test('requests for another host name are refused (DNS rebinding)', async () => {
  const r=await request('/api/health',undefined,{host:'evil.example:3000'});
  assert.equal(r.status,403);
  assert.equal((await request('/api/health',undefined,{host:'127.0.0.1:3000'})).status,200);
});
test('unreadable request bodies get a friendly error', async () => {
  const req = Readable.from(['{not json']);
  Object.assign(req,{url:'/api/parse',method:'POST',headers:{host:'localhost:3000'}});
  let status, payload; await handleRequest(req,{writeHead(c){status=c;},end(d){payload=String(d);}});
  assert.equal(status,400); assert.match(payload,/not readable/);
});
test('the photo reader module is served to the browser', async () => {
  const r=await request('/photo-table.mjs'); assert.equal(r.status,200); assert.match(r.payload,/export function validPhotoRows/);
});
test('a product without a chart follows its size-guide page and collects chart pictures', async () => {
  const { productPage } = await import('../server.mjs');
  const pages = {
    'https://shop.example/products/tee': '<title>Tee</title><a href="/pages/size-guide">Size guide</a>',
    'https://shop.example/pages/size-guide': '<img src="/files/tee-size-chart.png" alt="Size chart">'
  };
  const get = async url => { if (!pages[url]) throw new Error('missing ' + url); return { url, body: Buffer.from(pages[url]) }; };
  const p = await productPage('https://shop.example/products/tee', {}, get);
  assert.deepEqual(p.chart, []);
  assert.deepEqual(p.chartImages, ['https://shop.example/files/tee-size-chart.png']);
});
test('a size table on the size-guide page is used directly', async () => {
  const { productPage } = await import('../server.mjs');
  const pages = {
    'https://shop.example/products/tee': '<a href="https://shop.example/pages/sizing">Sizing</a>',
    'https://shop.example/pages/sizing': '<table><tr><th>Size</th><th>Chest (cm)</th></tr><tr><td>S</td><td>100</td></tr><tr><td>M</td><td>106</td></tr></table>'
  };
  const p = await productPage('https://shop.example/products/tee', {}, async url => ({ url, body: Buffer.from(pages[url]) }));
  assert.deepEqual(p.chart, [{ size: 'S', chest: '100' }, { size: 'M', chest: '106' }]);
  assert.equal(p.chartSource, 'https://shop.example/pages/sizing');
});
test('health reports the version and whether the chart reader is installed', async () => {
  const health = JSON.parse((await request('/api/health')).payload);
  assert.equal(health.version, JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
  assert.equal(health.reader, true);
});
