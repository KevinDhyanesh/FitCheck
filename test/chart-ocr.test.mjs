import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableFromBoxes, fillGaps, chartInfo, sizeLabel } from '../public/chart-ocr.mjs';
import { parseChart } from '../extract.mjs';

// Raw text boxes the on-device model produced for each fixture picture (scripts/chart-benchmark.mjs --record).
// Replaying them checks the table rebuilding without running the model.
const recorded = JSON.parse(readFileSync(new URL('./fixtures/ocr-output.json', import.meta.url)));
const truth = Object.fromEntries(['charts', 'charts-hard'].flatMap(set =>
  Object.entries(JSON.parse(readFileSync(new URL(`./fixtures/${set}/truth.json`, import.meta.url)))).map(([name, t]) => [`${set}/${name}`, t])));

for (const [name, { boxes, readings }] of Object.entries(recorded)) {
  test(`picture chart is rebuilt exactly: ${name}`, () => {
    let table = tableFromBoxes(boxes);
    // Every second-pass reading must answer a cell the first pass flagged.
    for (const r of readings) assert.ok(table.gaps.some(g => g.row === r.row && g.col === r.col), `unflagged reading ${r.row},${r.col}`);
    table = fillGaps(table, readings.map(r => ({ gap: table.gaps.find(g => g.row === r.row && g.col === r.col), text: r.text })));
    const info = chartInfo(table);
    assert.equal(info.unit || 'cm', truth[name].unit);
    assert.deepEqual(parseChart(table.text, info.unit || 'cm'), truth[name].chart);
  });
}

const box = (text, x, y, w = 40, h = 20) => ({ text, box: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
test('a size label the detector missed is reported as a gap in the size column', () => {
  const t = tableFromBoxes([box('Size', 0, 0), box('Chest', 100, 0), box('S', 10, 40, 15), box('100', 100, 40), box('106', 100, 80), box('XL', 5, 120, 25), box('118', 100, 120)]);
  assert.deepEqual(t.gaps.map(g => [g.row, g.col, g.kind]), [[2, 0, 'size']]);
});
test('a misread number is flagged for a second, digits-only reading', () => {
  const t = tableFromBoxes([box('Size', 0, 0), box('Length', 100, 0), box('S', 10, 40, 15), box('1l6', 100, 40), box('M', 10, 80, 15), box('70', 100, 80)]);
  assert.deepEqual(t.gaps.map(g => [g.row, g.col, g.replace]), [[1, 1, true]]);
});
test('navigation and descriptions around a chart stay out of the table', () => {
  const t = tableFromBoxes([box('New in', 0, 0), box('Sale', 200, 0), box('Model is 185cm', 0, 40, 200), box('Size', 0, 100), box('Chest', 100, 100), box('S', 10, 140, 15), box('50', 100, 140), box('M', 10, 180, 15), box('53', 100, 180), box('Measurements in inches', 0, 220, 200)]);
  assert.equal(t.text, 'Size\tChest\nS\t50\nM\t53');
  assert.equal(chartInfo(t).unit, 'in');
});
test('size labels are tidied the way shoppers write them', () => {
  assert.deepEqual(['s', 'xS', 'xl.', 'UK10', '2xl'].map(sizeLabel), ['S', 'XS', 'XL', 'UK 10', '2XL']);
});
