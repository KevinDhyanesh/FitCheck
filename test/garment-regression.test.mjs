// One model, many garments: every chart below goes through the same analyseChart → scoreSizes path,
// with no rule written for any one garment. Charts are typical of real stores (values in cm).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseChart, doubleFlat, effectiveFit, scoreSizes } from '../fit.mjs';

const rows = (field, sizes, values, extra = {}) => sizes.map((size, i) => ({ size, [field]: String(values[i]), ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v[i])])) }));
const cases = [
  { name: 'dress shirt (neck sizes, garment chest)', chart: rows('chest', ['15', '15.5', '16', '16.5', '17'], [104, 109, 114, 119, 124]), profile: { chest: 100 }, basis: 'garment', expect: '16' },
  { name: 'regular tee', chart: rows('chest', ['S', 'M', 'L', 'XL'], [102, 108, 114, 120], { length: [69, 71, 73, 75] }), profile: { chest: 97, length: 71 }, basis: 'garment', expect: 'M' },
  { name: 'slim shirt, regular fit wanted', title: 'Slim Fit Oxford Shirt', chart: rows('chest', ['S', 'M', 'L', 'XL'], [100, 106, 112, 118]), profile: { chest: 100 }, basis: 'garment', expect: 'L' },
  { name: 'slim shirt, close fit wanted', title: 'Slim Fit Oxford Shirt', chart: rows('chest', ['S', 'M', 'L', 'XL'], [100, 106, 112, 118]), profile: { chest: 100 }, preference: 'close', basis: 'garment', expect: 'M' },
  { name: 'jeans (waist-inch sizes)', category: 'bottoms', chart: rows('waist', ['28', '30', '32', '34', '36'], [73, 78, 83, 88, 93], { hip: [94, 99, 104, 109, 114] }), profile: { waist: 82, hip: 100 }, basis: 'garment', expect: '32' },
  { name: 'jacket', chart: rows('chest', ['S', 'M', 'L', 'XL'], [108, 114, 120, 126], { shoulder: [44, 46, 48, 50] }), profile: { chest: 100, shoulder: 45 }, basis: 'garment', expect: 'M' },
  { name: 'tee measured pit to pit, header not saying so', chart: rows('chest', ['S', 'M', 'L', 'XL'], [51, 54, 57, 60]), profile: { chest: 97 }, basis: 'garment', flat: true, expect: 'M' },
  { name: "women's body chart (one number per size)", gender: 'women', text: 'Body measurements (cm)', chart: rows('chest', ['XS', 'S', 'M', 'L', 'XL'], [81, 86, 91, 99, 107]), profile: { chest: 90 }, basis: 'body', expect: 'M' },
  { name: 'hoodie body chart in ranges', chart: rows('chest', ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'], ['81.3-86.4', '86.4-91.4', '91.4-96.5', '96.5-101.6', '101.6-106.7', '106.7-111.8', '111.8-116.8']), profile: { chest: 108 }, basis: 'body', expect: 'XXL' },
  { name: 'oversized sweatshirt, close fit wanted', title: 'Brown Oversized Y2K Graphic Sweatshirt', chart: rows('chest', ['S', 'M', 'L', 'XL', 'XXL'], [132, 137, 142, 147, 152]), profile: { chest: 108, waist: 100, hip: 97, shoulder: 42 }, preference: 'close', basis: 'garment', expect: 'S' },
  { name: 'oversized sweatshirt without "oversized" in its name', title: 'Graphic Sweatshirt', chart: rows('chest', ['S', 'M', 'L', 'XL', 'XXL'], [132, 137, 142, 147, 152]), profile: { chest: 108 }, basis: 'garment', expect: 'S' },
  { name: 'chart labelled "to fit" whose numbers are clearly garments', text: 'To fit chest', chart: rows('chest', ['S', 'M', 'L', 'XL', 'XXL'], [132, 137, 142, 147, 152]), profile: { chest: 108 }, basis: 'garment', expect: 'S' }
];

for (const c of cases) test(c.name, () => {
  const category = c.category || 'tops', preference = c.preference || 'regular';
  const info = analyseChart(c.chart, { category, gender: c.gender || 'men', profile: c.profile, title: c.title || '', text: c.text || '' });
  assert.equal(info.basis, c.basis, info.reason);
  assert.equal(info.flat, !!c.flat);
  const chart = info.flat ? doubleFlat(c.chart) : c.chart;
  const results = scoreSizes(c.profile, chart, { category, basis: info.basis, preference: effectiveFit(preference, info.cut) });
  assert.equal(results[0].size, c.expect, JSON.stringify(results.map(r => [r.size, r.score])));
  assert.ok(results[0].score >= 75, `${results[0].size} scored only ${results[0].score}`);
});

// The shopper picked the wrong chart type: the numbers win, and the app says why.
const wrongPick = [
  { name: 'oversized sweatshirt marked as body sizes', chosen: 'body', chart: cases[9].chart, profile: { chest: 108 }, basis: 'garment', expect: 'S' },
  { name: 'regular tee marked as body sizes', chosen: 'body', chart: cases[1].chart, profile: { chest: 97 }, basis: 'garment', expect: 'M' },
  { name: 'hoodie body ranges marked as garment', chosen: 'garment', chart: cases[8].chart, profile: { chest: 108 }, basis: 'body', expect: 'XXL' },
  { name: "women's body chart marked as garment", chosen: 'garment', gender: 'women', text: cases[7].text, chart: cases[7].chart, profile: { chest: 90 }, basis: 'body', expect: 'M' }
];
for (const c of wrongPick) test(`wrong chart type: ${c.name}`, () => {
  const info = analyseChart(c.chart, { gender: c.gender || 'men', profile: c.profile, chosen: c.chosen, text: c.text || '' });
  assert.equal(info.basis, c.basis); assert.equal(info.overrode, true);
  assert.equal(scoreSizes(c.profile, c.chart, { basis: info.basis, preference: effectiveFit('regular', info.cut) })[0].size, c.expect);
});
test('with no evidence either way, the shopper\'s choice is used', () => {
  const chart = rows('chest', ['15', '16', '17'], [104, 109, 114]);
  const info = analyseChart(chart, { profile: { chest: 100 }, chosen: 'body' });
  assert.equal(info.basis, 'body'); assert.equal(info.overrode, false);
});
test('every fit choice gives a sensible garment answer: looser choices never pick a smaller size', () => {
  const chart = rows('chest', ['S', 'M', 'L', 'XL'], [102, 108, 114, 120]);
  const picks = ['close', 'regular', 'relaxed', 'oversized'].map(p => scoreSizes({ chest: 97 }, chart, { basis: 'garment', preference: p })[0]);
  assert.deepEqual(picks.map(r => r.size), ['S', 'M', 'L', 'XL']);
  for (const r of picks) assert.ok(r.score >= 75, `${r.size} ${r.score}`);
});

// Real-world logic review (Dec 2026): Curve Black Regular Fit T-shirt, chest-only garment chart.
const curveTee = rows('chest', ['M', 'L', 'XL', 'XXL', 'XXXL'], [104, 110, 114, 120, 126]);
test('a tee read from its chest alone is still checked against the waist: a 140 cm waist fits no size', () => {
  const profile = { height: 190, chest: 110, waist: 140, hip: 97, shoulder: 42 };
  const info = analyseChart(curveTee, { profile, title: 'Curve Black Regular Fit T-shirt' });
  assert.equal(info.basis, 'garment');
  const [best] = scoreSizes(profile, curveTee, { basis: info.basis, preference: 'relaxed' });
  assert.ok(best.score < 30, `${best.size} scored ${best.score}`);
  assert.equal(best.details.find(d => d.field === 'waist').note, 'Tight at the stomach');
});
test('with an ordinary waist the same tee fits as expected for each fit', () => {
  const pick = preference => scoreSizes({ chest: 110, waist: 95 }, curveTee, { basis: 'garment', preference })[0];
  assert.equal(pick('regular').size, 'XXL'); assert.equal(pick('relaxed').size, 'XXXL');
});
test('one compared measurement never scores "excellent", and nothing reaches 100', () => {
  const [best] = scoreSizes({ chest: 110 }, curveTee, { basis: 'garment', preference: 'regular' });
  assert.equal(best.score, 85); assert.equal(best.label, 'Good fit');
  const full = scoreSizes({ chest: 100, shoulder: 45, length: 71 }, [{ size: 'M', chest: '112', shoulder: '46', length: '71' }], { basis: 'garment' })[0];
  assert.ok(full.score <= 95);
});
test('a few cm less room than wanted is snug, not poor; no room at all says so', () => {
  const r = scoreSizes({ chest: 110 }, curveTee, { basis: 'garment', preference: 'relaxed' });
  const xl = r.find(x => x.size === 'XL'), l = r.find(x => x.size === 'L');
  assert.equal(xl.details[0].note, 'Snug'); assert.ok(xl.score >= 55, `XL ${xl.score}`);
  assert.equal(l.details[0].note, 'No room to move');
});
