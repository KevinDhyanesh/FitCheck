import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseChart, extractProduct, pageText } from '../extract.mjs';
import { readChartImage, toChart, guessUnit } from '../vision.mjs';

test('dual-unit tables keep the centimetre columns instead of discarding the chart', () => {
  const p = extractProduct('<table><tr><th>Size</th><th>Chest (in)</th><th>Chest (cm)</th><th>Waist (in)</th><th>Waist (cm)</th></tr><tr><td>M</td><td>38-40</td><td>97-102</td><td>32</td><td>81</td></tr></table>', 'https://example.com/p');
  assert.deepEqual(p.chart, [{ size: 'M', chest: '97-102', waist: '81' }]);
});
test('the word "in" in a sentence does not make a centimetre table ambiguous', () => {
  const p = extractProduct('<table><caption>All measurements in cm</caption><tr><th>Size</th><th>Bust</th></tr><tr><td>S</td><td>86</td></tr><tr><td>M</td><td>90</td></tr></table>', 'https://example.com/p');
  assert.equal(p.chart.length, 2); assert.equal(p.chart[0].chest, '86');
});
test('inch headers convert, fractions are read and flat widths are doubled', () => {
  assert.deepEqual(parseChart('Size,Chest width (in),Length (in)\nM,20 1/2,28½'), [{ size: 'M', chest: '104.1', length: '72.4' }]);
});
test('a blank or regional size header still finds the size column', () => {
  assert.deepEqual(parseChart('US,Waist,Hip\n28,71,94\n30,76,99'), [{ size: '28', waist: '71', hip: '94' }, { size: '30', waist: '76', hip: '99' }]);
});
test('only the first size column is used', () => {
  assert.deepEqual(parseChart('Size,EU size,Chest\nM,48,100'), [{ size: 'M', chest: '100' }]);
});
test('product details come from structured data and embedded description tables', () => {
  const html = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Linen Shirt","brand":{"@type":"Brand","name":"Acme"},"image":["https://cdn.example.com/shirt.jpg"],"offers":{"@type":"Offer","price":"49.00","priceCurrency":"USD"},"hasVariant":[{"size":"S"},{"size":"M"}]}</script>
  <script>var product = {"description":"\\u003ctable\\u003e\\u003ctr\\u003e\\u003cth\\u003eSize\\u003c/th\\u003e\\u003cth\\u003eChest cm\\u003c/th\\u003e\\u003c/tr\\u003e\\u003ctr\\u003e\\u003ctd\\u003eS\\u003c/td\\u003e\\u003ctd\\u003e100\\u003c/td\\u003e\\u003c/tr\\u003e\\u003c/table\\u003e"};</script>
  <img src="/files/size-chart.png" alt="Size guide">`;
  const p = extractProduct(html, 'https://shop.example.com/products/linen');
  assert.equal(p.title, 'Linen Shirt'); assert.equal(p.brand, 'Acme'); assert.equal(p.price, 'USD 49.00');
  assert.deepEqual(p.sizes, ['S', 'M']); assert.equal(p.image, 'https://cdn.example.com/shirt.jpg');
  assert.deepEqual(p.chart, [{ size: 'S', chest: '100' }]);
  assert.deepEqual(p.chartImages, ['https://shop.example.com/files/size-chart.png']);
});
test('page text drops scripts and keeps size passages', () => {
  const t = pageText('<script>secret()</script><p>Size guide</p><p>Chest 100</p>');
  assert.doesNotMatch(t, /secret/); assert.match(t, /Chest 100/);
});

const row = (size, o = {}) => ({ size, chest: '', waist: '', hip: '', shoulder: '', length: '', inseam: '', ...o });
test('model output is converted with the tested parser, including inches and flat widths', () => {
  const r = toChart({ found: true, unit: 'in', basis: 'garment', flat: true, gender: 'men', category: 'tops', notes: '', rows: [row('M', { chest: '21', length: '29' })] });
  assert.deepEqual(r.chart, [{ size: 'M', chest: '106.7', length: '73.7' }]);
  assert.equal(r.unit, 'in');
});
test('an unstated unit is guessed from the values but left for the shopper to confirm', () => {
  assert.equal(guessUnit([row('M', { chest: '38-40' })]), 'in');
  assert.equal(guessUnit([row('M', { chest: '97-102' })]), 'cm');
  const r = toChart({ found: true, unit: 'unknown', basis: 'body', flat: false, gender: 'women', category: 'tops', notes: '', rows: [row('S', { chest: '34' })] });
  assert.equal(r.unit, null); assert.equal(r.unitGuess, 'in'); assert.match(r.text, /Size\tChest/);
});
test('the image reader sends the photo with a JSON schema and reads the structured answer', async () => {
  let sent;
  const client = { beta: { messages: { create: async params => { sent = params; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ found: true, unit: 'cm', basis: 'body', flat: false, gender: 'women', category: 'bottoms', notes: '', rows: [row('S', { waist: '66-70', hip: '90-94' }), row('M', { waist: '71-75', hip: '95-99' })] }) }] }; } } } };
  const r = await readChartImage({ data: 'AAAA', mediaType: 'image/png' }, { gender: 'women', category: 'bottoms' }, client);
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.equal(sent.messages[0].content[0].type, 'image');
  assert.deepEqual(r.chart, [{ size: 'S', waist: '66-70', hip: '90-94' }, { size: 'M', waist: '71-75', hip: '95-99' }]);
  assert.equal(r.basis, 'body');
});
test('a refusal is reported instead of producing an empty chart', async () => {
  const client = { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } };
  await assert.rejects(readChartImage({ data: 'AAAA', mediaType: 'image/png' }, {}, client), /declined/);
});

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const context = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('function detectPhotoChart'), source.indexOf('async function rereadSizeColumn')), context);
const word = (text, x, y) => ({ text, bbox: { x0: x, y0: y, x1: x + 70, y1: y + 50 } });
test('OCR fallback keeps range cells and numeric sizes', () => {
  const words = [word('SIZE', 0, 0), word('WAIST', 500, 0), word('HIP', 900, 0)];
  [['28', '71', '-', '74', '94'], ['30', '76', '-', '79', '99']].forEach(([s, a, d, b, h], i) => words.push(word(s, 0, 100 + i * 100), word(a, 440, 100 + i * 100), word(d, 500, 100 + i * 100), word(b, 560, 100 + i * 100), word(h, 900, 100 + i * 100)));
  assert.deepEqual(parseChart(context.photoTableFromWords(words)), [{ size: '28', waist: '71-74', hip: '94' }, { size: '30', waist: '76-79', hip: '99' }]);
});
test('OCR fallback accepts unisex charts and pages that mention other categories', () => {
  assert.doesNotThrow(() => context.detectPhotoChart('Unisex size chart for men and women. Tops tees pants', 'women', 'tops'));
  assert.throws(() => context.detectPhotoChart("Men's shirts size chart", 'women', 'tops'), /gender/);
});
