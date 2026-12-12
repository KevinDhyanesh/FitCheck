// On-device text recognition with PaddleOCR (PP-OCRv4) models run by ONNX Runtime in the browser.
// Everything is served by DripCheck itself: no account, no key, nothing leaves this computer.
let engine = null;

// The page and the server must come from the same install: an older DripCheck window still running
// after an update, or an update without `npm install`, would otherwise fail with a bare "Failed to fetch".
async function checkServer() {
  // On the web the visitor cannot restart anything: keep the advice to what they can do.
  const local = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  let health;
  try { health = await (await fetch('/api/health', { cache: 'no-store' })).json(); }
  catch { throw new Error(local ? 'DripCheck cannot reach its server. Start it with Start Fitcheck.cmd and reload this page.' : 'DripCheck could not be reached. Check your connection and reload this page.'); }
  if (health.reader === undefined) throw new Error(local ? 'An older DripCheck is still running. Close every DripCheck window (the black command windows), start it again with Start Fitcheck.cmd, then reload this page.' : 'DripCheck was just updated. Reload this page.');
  if (!health.reader) throw new Error(local ? 'The chart reader is not installed yet. Close DripCheck, start it with Start Fitcheck.cmd (it installs the reader), then reload this page.' : 'The chart reader is unavailable right now. Try again later, or paste a product link.');
}
async function create(onStatus) {
  onStatus?.('Loading the on-device chart reader (first time only)…');
  await checkServer();
  const ort = await import('/vendor/ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = '/vendor/ort/';
  ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const ocr = await import('/vendor/esearch-ocr.js');
  const dictionary = await (await fetch('/models/ocr-keys.txt')).text();
  return ocr.init({
    det: { input: '/models/ocr-det.onnx' },
    rec: { input: '/models/ocr-rec.onnx', decodeDic: dictionary, optimize: { space: true } },
    ort
  });
}
export function loadEngine(onStatus) {
  engine ||= create(onStatus).catch(error => { engine = null; throw /DripCheck|chart reader/.test(error.message) ? error : new Error(`The chart reader could not start (${error.message}). ${/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname) ? 'Close DripCheck, start it again with Start Fitcheck.cmd and reload this page.' : 'Reload this page and try again.'}`); });
  return engine;
}

// Small screenshots are enlarged so text reaches the size the model was trained on; huge photos are reduced.
export function scaleFor(width, height) {
  const longest = Math.max(width, height);
  if (longest < 1400) return Math.min(5, 1400 / longest);
  if (longest > 2600) return 2600 / longest;
  return 1;
}
export const UNREADABLE_IMAGE = 'This file is not a picture DripCheck can open. Take a PNG or JPG screenshot of the size chart and try again.';
export async function imageData(source) {
  const bitmap = await createImageBitmap(source).catch(() => { throw new Error(UNREADABLE_IMAGE); });
  try {
    const scale = scaleFor(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally { bitmap.close(); }
}

// A lone "S" or "L" makes a crop only a few pixels wide, which the recogniser often reads as nothing.
// Those boxes are read again with a margin of background around them.
function paddedCrop(source, box) {
  const xs = box.map(p => p[0]), ys = box.map(p => p[1]);
  const height = Math.max(...ys) - Math.min(...ys);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - height * 0.6)), x1 = Math.min(source.width, Math.ceil(Math.max(...xs) + height * 0.6));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - height * 0.2)), y1 = Math.min(source.height, Math.ceil(Math.max(...ys) + height * 0.2));
  const canvas = new OffscreenCanvas(source.width, source.height);
  canvas.getContext('2d').putImageData(source, 0, 0);
  return canvas.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0);
}

const span = box => { const xs = box.map(p => p[0]), ys = box.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
const rectBox = ({ x0, x1, y0, y1 }) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// On noisy or tightly spaced charts the detector sometimes joins a column's cells from two or three rows
// into one tall box. Such a box is cut at the text lines found elsewhere in the picture and each part read.
function splitTallBoxes(found) {
  const heights = found.map(f => span(f.box)).map(r => r.y1 - r.y0).sort((a, b) => a - b);
  const line = heights[Math.floor(heights.length / 2)] || 0;
  if (!line) return found;
  const centres = found.map(f => span(f.box)).filter(r => r.y1 - r.y0 <= line * 1.4).map(r => (r.y0 + r.y1) / 2).sort((a, b) => a - b);
  const lines = [];
  for (const c of centres) { const last = lines.at(-1); if (last && c - last.c < line * 0.5) { last.n++; last.c += (c - last.c) / last.n; } else lines.push({ c, n: 1 }); }
  const out = [];
  for (const f of found) {
    const r = span(f.box);
    const inside = lines.filter(l => l.n >= 2 && l.c > r.y0 && l.c < r.y1);
    // A box that covers one text line but bleeds into the next (JPEG noise, row rules) is cut back to that line.
    if (r.y1 - r.y0 > line * 1.7 && inside.length >= 1) {
      for (const l of inside) out.push({ box: rectBox({ x0: r.x0, x1: r.x1, y0: Math.max(r.y0, l.c - line * 0.6), y1: Math.min(r.y1, l.c + line * 0.6) }), split: true });
    } else out.push(f);
  }
  return out;
}

async function readBoxes(reader, data) {
  const found = splitTallBoxes(await reader.det(data));
  const whole = found.filter(f => !f.split);
  const read = await reader.rec(whole);
  const byBox = new Map(read.map(r => [r.box, r]));
  const results = [];
  for (const item of found) {
    let result = byBox.get(item.box);
    if (item.split || !result || result.text.length <= 1) {
      const [retry] = await reader.rec([{ ...item, img: paddedCrop(data, item.box), style: item.style || { bg: [255, 255, 255], text: [0, 0, 0] } }]);
      if (retry?.text && (!result || retry.mean >= result.mean || !result.text)) result = retry;
    }
    if (result?.text) results.push({ text: result.text.normalize('NFKC'), mean: result.mean, box: item.box });
  }
  return results;
}
// Returns the recognised text boxes: [{text, mean, box: [[x,y] x4]}].
export async function recognise(source, onStatus) {
  const reader = await loadEngine(onStatus);
  onStatus?.('Reading the chart on this device…');
  return readBoxes(reader, await imageData(source));
}
const ALLOWED = { size: /^[A-Za-z0-9 ]$/, number: /^[0-9.,\-]$/ };
// Read one cell again, keeping only characters that can appear there (letters for sizes, digits for values).
async function readCell(reader, data, gap) {
  const img = regionCrop(data, gap);
  if (!img) return '';
  const [raw] = await reader.recRaw([{ box: gap.box, img, style: { bg: [255, 255, 255], text: [0, 0, 0] } }], { topK: 8, threshold: 1e-4 });
  const allowed = ALLOWED[gap.kind];
  const text = (raw?.text || []).map(options => options.find(o => o.t && allowed.test(o.t) && o.mean > 0.05)?.t || '').join('').trim();
  return text;
}
// Reads a chart: text boxes, then the table they form. Cells the detector skipped (often a lone "L")
// or misread ("1l6") are read again from their place in the grid.
export async function readChartImage(source, onStatus) {
  const { tableFromBoxes, fillGaps, chartInfo } = await import('/chart-ocr.mjs');
  const reader = await loadEngine(onStatus);
  onStatus?.('Reading the chart on this device…');
  const data = await imageData(source);
  const boxes = await readBoxes(reader, data);
  let table = tableFromBoxes(boxes);
  const readings = [];
  if (table.gaps.length) {
    onStatus?.('Checking unclear cells…');
    for (const gap of table.gaps.slice(0, 40)) readings.push({ gap, text: await readCell(reader, data, gap) });
    table = fillGaps(table, readings);
  }
  return { boxes, readings, ...table, info: chartInfo(table) };
}
function regionCrop(source, { x0, x1, y0, y1 }) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(source.width, Math.ceil(x1)); y1 = Math.min(source.height, Math.ceil(y1));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  const canvas = new OffscreenCanvas(source.width, source.height);
  canvas.getContext('2d').putImageData(source, 0, 0);
  return canvas.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0);
}
