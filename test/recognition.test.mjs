import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChart, extractProduct, sizeGuideLinks } from '../extract.mjs';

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
test('size-guide links on the same store are followed, other sites are not', () => {
  const html = `<a href="/pages/size-guide">Size guide</a><a href="https://other.example/size-chart">Size chart</a><a href="/pages/sizing#top">Sizing</a><a href="/cart">Cart</a>`;
  assert.deepEqual(sizeGuideLinks(html, 'https://www.shop.example/products/tee'), ['https://www.shop.example/pages/size-guide', 'https://www.shop.example/pages/sizing']);
});
test('a pasted chart with a blank size header keeps every column in place', () => {
  assert.deepEqual(parseChart('\tBust\tWaist\nUK 8\t82\t64\nUK 10\t87\t69'), [{ size: 'UK 8', chest: '82', waist: '64' }, { size: 'UK 10', chest: '87', waist: '69' }]);
});
