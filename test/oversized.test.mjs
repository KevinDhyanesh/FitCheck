import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreSizes, analyseChart, effectiveFit, garmentEase, cutNote } from '../fit.mjs';

// Underrated Club, Brown Oversized Y2K Graphic Sweatshirt: chest measured all round on the garment.
const sweatshirt = [{ size: 'S', chest: '132' }, { size: 'M', chest: '137' }, { size: 'L', chest: '142' }, { size: 'XL', chest: '147' }, { size: 'XXL', chest: '152' }];
const shopper = { height: 176, chest: 108, waist: 100, hip: 97, shoulder: 42 };

test('a chart where every size is 15 cm+ bigger than the body is read as garment measurements, and as an oversized cut', () => {
  const info = analyseChart(sweatshirt, { profile: shopper, title: 'Brown Oversized Y2K Graphic Sweatshirt' });
  assert.equal(info.basis, 'garment'); assert.equal(info.cut, 'oversized');
  assert.equal(effectiveFit('close', info.cut), 'oversized');
  assert.equal(effectiveFit('relaxed', 'close'), 'relaxed');
});

test('read as a garment with an oversized fit, the sweatshirt recommends S as a good fit', () => {
  const [best] = scoreSizes(shopper, sweatshirt, { basis: 'garment', preference: 'oversized' });
  assert.equal(best.size, 'S');
  assert.ok(best.score >= 75, `S scored ${best.score}`);
});

test('a close fit preference on an oversized cut says every size is roomy rather than misreading the chart', () => {
  const results = scoreSizes(shopper, sweatshirt, { basis: 'garment', preference: 'close' });
  assert.equal(results[0].size, 'S');
  assert.equal(cutNote(results), 'oversized');
});

test('room over the body grows with the chosen fit', () => {
  assert.deepEqual(['close', 'regular', 'relaxed', 'oversized'].map(p => garmentEase('chest', 'tops', p)), [[5, 10], [10, 15], [15, 25], [20, 30]]);
  assert.deepEqual(garmentEase('length', 'tops', 'oversized'), [-2, 2]);
  assert.deepEqual(garmentEase('chest', 'tops', 'unknown'), [10, 15]);
});
