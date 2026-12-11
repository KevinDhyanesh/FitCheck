// Reads every chart picture in test/fixtures with the real on-device reader in a headless browser
// and compares the result with the known answer. Needs Playwright: npx playwright install chromium.
//   node scripts/chart-benchmark.mjs            report accuracy
//   node scripts/chart-benchmark.mjs --record   also save the reader's raw output for the unit tests
import http from 'node:http';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { handleRequest } from '../server.mjs';
import { parseChart } from '../extract.mjs';

const { chromium } = await import('playwright').catch(() => { console.error('Install Playwright first: npm install --no-save playwright && npx playwright install chromium'); process.exit(1); });
const root = new URL('../test/fixtures/', import.meta.url);
const record = process.argv.includes('--record');
const server = http.createServer(handleRequest).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
const recorded = {};
let pass = 0, total = 0;
for (const set of readdirSync(root).filter(d => d.startsWith('charts'))) {
  const truth = JSON.parse(readFileSync(new URL(`${set}/truth.json`, root)));
  for (const [name, want] of Object.entries(truth)) {
    total++;
    const started = Date.now();
    const read = await page.evaluate(async ({ b64, type }) => {
      const { readChartImage } = await import('/ocr-engine.mjs');
      const blob = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type });
      const r = await readChartImage(blob);
      return { boxes: r.boxes, readings: r.readings.map(({ gap, text }) => ({ row: gap.row, col: gap.col, text })), text: r.text, info: r.info };
    }, { b64: readFileSync(new URL(`${set}/${name}`, root)).toString('base64'), type: name.endsWith('.jpg') ? 'image/jpeg' : 'image/png' });
    const chart = parseChart(read.text, read.info.unit || 'cm');
    const ok = JSON.stringify(chart) === JSON.stringify(want.chart) && (read.info.unit || 'cm') === want.unit;
    if (ok) pass++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${set}/${name} (${Date.now() - started} ms)`);
    if (!ok) console.log(`  read: ${JSON.stringify(chart)}\n  want: ${JSON.stringify(want.chart)}`);
    recorded[`${set}/${name}`] = { boxes: read.boxes.map(b => ({ text: b.text, box: b.box.map(p => p.map(Math.round)) })), readings: read.readings };
  }
}
console.log(`${pass}/${total} charts read exactly`);
if (record) writeFileSync(new URL('ocr-output.json', root), JSON.stringify(recorded));
await browser.close(); server.close();
process.exitCode = pass === total ? 0 : 1;
