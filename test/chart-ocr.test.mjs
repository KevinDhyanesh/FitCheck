import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableFromBoxes, fillGaps, chartInfo, sizeLabel } from '../public/chart-ocr.mjs';
import { parseChart } from '../extract.mjs';

// Raw text boxes the on-device model produced for each fixture picture (scripts/chart-benchmark.mjs --record).
// Replaying them checks the table rebuilding without running the model.
const recorded = JSON.parse(readFileSync(new URL('./fixtures/ocr-output.json', import.meta.url)));
const truth = Object.fromEntries(['charts', 'charts-hard', 'charts-real'].flatMap(set =>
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
  const t = tableFromBoxes([box('Size', 0, 0), box('Chest', 100, 0), box('Length', 200, 0), box('S', 10, 40, 15), box('100', 100, 40), box('68', 200, 40), box('106', 100, 80), box('70', 200, 80), box('XL', 5, 120, 25), box('118', 100, 120), box('72', 200, 120)]);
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
test('letter sizes misread as digits are repaired, and a lone unreadable one is inferred from its neighbours', () => {
  const rows = ['X5', '5', 'M', 'U', 'XL', 'XXL'].map((size, i) => [box(size, 0, 40 + i * 40, 30), box(String(117 + 5 * i), 100, 40 + i * 40), box(String(63 + 3 * i), 200, 40 + i * 40)]);
  const t = tableFromBoxes([box('Size', 0, 0), box('Chest', 100, 0), box('Length', 200, 0), ...rows.flat()]);
  assert.deepEqual(t.rows.slice(1).map(r => r[0]), ['XS', 'S', 'M', 'L', 'XL', 'XXL']);
});
test('a dual-unit chart with "in inches" and "in cm" group titles keeps the centimetre block', () => {
  const t = tableFromBoxes([box('MEASUREMENTS IN INCHES', 90, -40, 200), box('MEASUREMENTS IN CM', 390, -40, 200),
    box('Size', 0, 0), box('Chest', 100, 0), box('Length', 200, 0), box('Chest', 400, 0), box('Length', 500, 0),
    box('XS', 0, 40), box('46', 100, 40), box('25', 200, 40), box('117', 400, 40), box('63', 500, 40),
    box('S', 5, 80, 15), box('48', 100, 80), box('26', 200, 80), box('122', 400, 80), box('66', 500, 80)]);
  assert.deepEqual(parseChart(t.text, chartInfo(t).unit || 'cm'), [{ size: 'XS', chest: '117', length: '63' }, { size: 'S', chest: '122', length: '66' }]);
});
test('when both copies of a chart lose their unit to the reader, the copy about 2.54 times larger is taken as cm', () => {
  const text = 'Size\tIN ON CHEST\tIN ON LENGTH\tIN INCHIES CHEST\tIN INCHIES LENGTH\nS\t48\t26\t122\t66\nM\t50\t27\t127\t69';
  assert.deepEqual(parseChart(text, 'cm'), [{ size: 'S', chest: '122', length: '66' }, { size: 'M', chest: '127', length: '69' }]);
});
