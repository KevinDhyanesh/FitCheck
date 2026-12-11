import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChart, extractProduct, SIZE_TOKEN } from '../extract.mjs';
import { scoreSizes } from '../fit.mjs';

test('length measured from the shoulder is read as length, not shoulder width', () => {
  assert.deepEqual(parseChart('Size,Chest,Length (shoulder to hem),Shoulder\nM,106,71,46'), [{ size: 'M', chest: '106', length: '71', shoulder: '46' }]);
  assert.deepEqual(parseChart('Size,Chest,HPS\nM,106,71'), [{ size: 'M', chest: '106', length: '71' }]);
});
test('under-bust, thigh and rise columns are ignored instead of replacing real measurements', () => {
  assert.deepEqual(parseChart('Size,Bust,Under bust,Waist\nS,86,70,66'), [{ size: 'S', chest: '86', waist: '66' }]);
  assert.deepEqual(parseChart('Size,Waist,Thigh,Front rise,Inseam\n30,76,58,25,81'), [{ size: '30', waist: '76', inseam: '81' }]);
});
test('armpit-to-armpit widths are read as the chest and doubled', () => {
  assert.deepEqual(parseChart('Size,Armpit to armpit,Length\nM,53,71'), [{ size: 'M', chest: '106', length: '71' }]);
});
test('combined, plus, tall and regional sizes are recognised', () => {
  for (const size of ['S/M', 'XS/S', 'M / L', '1X', '2XL', '3X', 'XLT', 'XL-T', '32R', '34L', 'UK 10', 'XXXXL', 'XXS']) assert.match(size, SIZE_TOKEN, size);
  for (const word of ['Chest', 'Fit', 'Model']) assert.doesNotMatch(word, SIZE_TOKEN, word);
  assert.deepEqual(parseChart('Sizes,S/M,L/XL\nChest,100,112').map(r => r.size), ['S/M', 'L/XL']);
});
test('a unit note just above the table is used when the table itself does not say', () => {
  const p = extractProduct('<p>All measurements are in inches.</p><table><tr><th>Size</th><th>Chest</th></tr><tr><td>M</td><td>40</td></tr></table>', 'https://example.com/p');
  assert.equal(p.chart[0].chest, '101.6');
});
const twoCharts = `<h3>Women's size chart</h3><table><tr><th>Size</th><th>Bust</th><th>Waist</th><th>Hip</th></tr><tr><td>S</td><td>86</td><td>66</td><td>92</td></tr><tr><td>M</td><td>90</td><td>70</td><td>96</td></tr><tr><td>L</td><td>96</td><td>76</td><td>102</td></tr></table>
  <h3>Men's size chart</h3><table><tr><th>Size</th><th>Chest</th><th>Waist</th></tr><tr><td>S</td><td>94</td><td>80</td></tr><tr><td>M</td><td>100</td><td>86</td></tr></table>`;
test('the chart matching the selected gender is chosen when a page has several', () => {
  assert.equal(extractProduct(twoCharts, 'https://example.com/p', { gender: 'men', category: 'tops' }).chart[0].chest, '94');
  assert.equal(extractProduct(twoCharts, 'https://example.com/p', { gender: 'women', category: 'tops' }).chart[0].chest, '86');
});
test('a bottoms chart is preferred for bottoms and a tops chart for tops', () => {
  const html = '<table><tr><th>Size</th><th>Chest</th><th>Length</th></tr><tr><td>S</td><td>100</td><td>68</td></tr><tr><td>M</td><td>106</td><td>71</td></tr><tr><td>L</td><td>112</td><td>74</td></tr></table><table><tr><th>Size</th><th>Waist</th><th>Inseam</th></tr><tr><td>30</td><td>76</td><td>81</td></tr><tr><td>32</td><td>81</td><td>81</td></tr></table>';
  assert.equal(extractProduct(html, 'https://example.com/p', { category: 'bottoms' }).chart[0].waist, '76');
  assert.equal(extractProduct(html, 'https://example.com/p', { category: 'tops' }).chart[0].chest, '100');
});
test('single-number body charts fit halfway to the neighbouring sizes', () => {
  const chart = [{ size: 'S', chest: 86 }, { size: 'M', chest: 91 }, { size: 'L', chest: 96 }];
  const results = scoreSizes({ chest: 89 }, chart, { basis: 'body' });
  assert.equal(results[0].size, 'M'); assert.equal(results[0].score, 85); // one measurement compared: capped at 85
  assert.ok(results.find(r => r.size === 'S').score < 85);
  assert.equal(scoreSizes({ chest: 97 }, chart, { basis: 'body' })[0].size, 'L');
});
