import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreSizes, basisCheck, looksLikeBodyChart, severity, cutNote } from '../fit.mjs';
import { extractProduct, chartBasis } from '../extract.mjs';
import { chartContext } from '../public/chart-ocr.mjs';

// A body ("to fit") hoodie chart in inches, converted: XS 32–34 in … XXXL 44–46 in.
const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
const hoodie = sizes.map((size, i) => ({ size, chest: `${((32 + 2 * i) * 2.54).toFixed(1)}-${((34 + 2 * i) * 2.54).toFixed(1)}` }));

test('a body-size chart read as body sizes recommends the size whose range holds the chest', () => {
  const [best] = scoreSizes({ chest: 108 }, hoodie, { basis: 'body' });
  assert.equal(best.size, 'XXL');
  assert.ok(best.score >= 90);
});

test('sizes far off no longer share one flat score: the ranking follows how far off they are', () => {
  const results = scoreSizes({ chest: 108 }, hoodie, { basis: 'body' });
  const bySize = Object.fromEntries(results.map(r => [r.size, r.score]));
  assert.ok(bySize.XL > bySize.L && bySize.L > bySize.M && bySize.M > bySize.S && bySize.S >= bySize.XS);
  assert.ok(bySize.L - bySize.XS >= 20, 'a near miss and a size 27 cm too small must look different');
  assert.deepEqual(results.map(r => r.size).slice(-3), ['M', 'S', 'XS']);
});

test('fit notes say how far off a measurement is', () => {
  assert.equal(severity('chest', 0, false), 'In range');
  assert.equal(severity('chest', 2, true), 'Snug');
  assert.equal(severity('chest', 12, true), 'Too small');
  assert.equal(severity('chest', 4, false), 'Roomy');
  assert.equal(severity('chest', 15, false), 'Too big');
  assert.equal(severity('length', 2, true), 'A little short');
  assert.equal(severity('length', 8, false), 'Too long');
  const xs = scoreSizes({ chest: 108 }, hoodie, { basis: 'body' }).find(r => r.size === 'XS');
  assert.equal(xs.details[0].note, 'Too small');
});

test('chest and length for a top is a complete read, not low confidence', () => {
  const [best] = scoreSizes({ chest: 100, length: 71 }, [{ size: 'M', chest: 106, length: 71 }]);
  assert.equal(best.confidence, 'High');
  assert.equal(scoreSizes({ chest: 100 }, [{ size: 'M', chest: 106 }])[0].confidence, 'Moderate');
  assert.equal(scoreSizes({ length: 71 }, [{ size: 'M', chest: 106, length: 71 }])[0].confidence, 'Low');
});

test('cut notes still work from the new fit directions', () => {
  const chart = [{ size: 'XS', chest: '117' }, { size: 'S', chest: '122' }];
  assert.equal(cutNote(scoreSizes({ chest: 98 }, chart)), 'oversized');
});

test('a body chart taken as a garment chart prompts a switch, and a good reading does not', () => {
  const single = sizes.map((size, i) => ({ size, chest: String(81 + 5 * i) }));
  assert.deepEqual(basisCheck({ chest: 113 }, single, { basis: 'garment' }), { basis: 'body', size: 'XXXL', score: 100 });
  assert.equal(basisCheck({ chest: 113 }, single, { basis: 'body' }), null);
  assert.equal(basisCheck({ chest: 100 }, [{ size: 'M', chest: 106 }, { size: 'L', chest: 112 }], { basis: 'garment' }), null);
});

test('width ranges suggest a body chart; single numbers do not', () => {
  assert.equal(looksLikeBodyChart(hoodie), true);
  assert.equal(looksLikeBodyChart([{ size: 'M', chest: '106' }, { size: 'L', chest: '112' }]), false);
});

test('a chart only states its basis when its words say so', () => {
  assert.equal(chartBasis('Size guide — to fit chest'), 'body');
  assert.equal(chartBasis('Body measurements in cm'), 'body');
  assert.equal(chartBasis('Garment measurements, laid flat'), 'garment');
  assert.equal(chartBasis('Size chart (cm)'), null);
  assert.equal(chartContext('Size chart cm').basis, null);
  assert.equal(chartContext('To fit chest (cm)').basis, 'body');
  assert.equal(chartContext('Pit to pit, measured flat').basis, 'garment');
  const page = '<p>Body measurements</p><table><tr><th>Size</th><th>Chest (cm)</th></tr><tr><td>M</td><td>96-101</td></tr></table>';
  assert.equal(extractProduct(page, 'https://example.com/item').basis, 'body');
  assert.equal(extractProduct('<table><tr><th>Size</th><th>Chest (cm)</th></tr><tr><td>M</td><td>106</td></tr></table>', 'https://example.com/item').basis, null);
});
