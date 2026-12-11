// Turns the text boxes found by the on-device OCR model into a size table.
// Pure functions, so they run in the browser and in tests alike.

const NUMERIC = /^[\d.,½¼¾\s]+$/;
const CONNECTOR = /^[-–—~]$/;
const SIZE_LABEL = /^(?:X{0,4}[SML]|[1-6]X[SL]?|\d{1,3}|[A-Z]{1,3}\s?\d{1,3})$/i;

// esearch-ocr / PaddleOCR boxes are four corner points; keep an axis-aligned rectangle.
export function toRects(items) {
  return (items || []).map(item => {
    const xs = item.box.map(p => p[0]), ys = item.box.map(p => p[1]);
    return { text: String(item.text || '').normalize('NFKC').trim(), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), score: item.mean ?? 1 };
  }).filter(r => r.text && r.x1 > r.x0 && r.y1 > r.y0);
}
const cy = r => (r.y0 + r.y1) / 2;
const cx = r => (r.x0 + r.x1) / 2;
const h = r => r.y1 - r.y0;

// Group boxes into lines: a box joins a line when most of its height overlaps that line.
export function groupRows(rects) {
  const rows = [];
  for (const r of [...rects].sort((a, b) => cy(a) - cy(b))) {
    const row = rows.find(row => {
      const overlap = Math.min(row.y1, r.y1) - Math.max(row.y0, r.y0);
      return overlap > 0.5 * Math.min(h(r), row.y1 - row.y0);
    });
    if (row) { row.cells.push(r); row.y0 = Math.min(row.y0, r.y0); row.y1 = Math.max(row.y1, r.y1); }
    else rows.push({ y0: r.y0, y1: r.y1, cells: [r] });
  }
  for (const row of rows) row.cells.sort((a, b) => a.x0 - b.x0);
  return rows.sort((a, b) => a.y0 - b.y0);
}

// Join pieces of one cell ("81", "-", "86" or "Chest", "(cm)"), but never two numbers sitting side by side,
// because in tight tables those are neighbouring columns.
function mergeCells(cells) {
  const out = [];
  for (const c of cells) {
    const prev = out.at(-1);
    const gap = prev ? c.x0 - prev.x1 : Infinity;
    const close = prev && gap < 0.8 * Math.max(h(prev), h(c));
    const joinable = prev && (CONNECTOR.test(c.text) || CONNECTOR.test(prev.text) || /[-–—~]$/.test(prev.text) || /^[-–—~]/.test(c.text)
      || (!NUMERIC.test(prev.text) && !NUMERIC.test(c.text) && !SIZE_LABEL.test(prev.text) && !SIZE_LABEL.test(c.text)));
    if (close && joinable) Object.assign(prev, { text: `${prev.text} ${c.text}`, x1: Math.max(prev.x1, c.x1), y0: Math.min(prev.y0, c.y0), y1: Math.max(prev.y1, c.y1) });
    else out.push({ ...c });
  }
  return out;
}

// Column bands come from the widest table rows; every other cell goes to the band it overlaps most.
function columnBands(rows) {
  const counts = rows.map(r => r.cells.length);
  const most = Math.max(...counts);
  const wide = rows.filter(r => r.cells.length >= Math.max(2, most - 1));
  const bands = [];
  for (const cell of wide.flatMap(r => r.cells).sort((a, b) => a.x0 - b.x0)) {
    const band = bands.find(b => Math.min(b.x1, cell.x1) - Math.max(b.x0, cell.x0) > 0 || Math.abs(b.cx - cx(cell)) < h(cell));
    if (band) { band.x0 = Math.min(band.x0, cell.x0); band.x1 = Math.max(band.x1, cell.x1); band.n++; band.cx += (cx(cell) - band.cx) / band.n; }
    else bands.push({ x0: cell.x0, x1: cell.x1, cx: cx(cell), n: 1 });
  }
  return bands.sort((a, b) => a.cx - b.cx);
}
function bandIndex(bands, cell) {
  let best = 0, bestScore = -Infinity;
  bands.forEach((b, i) => {
    const overlap = Math.min(b.x1, cell.x1) - Math.max(b.x0, cell.x0);
    const score = overlap > 0 ? overlap : -Math.abs(b.cx - cx(cell));
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
}

const isData = r => r.cells.length >= 2 && r.cells.slice(1).some(c => /\d/.test(c.text));
const VALID_VALUE = /^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?$/;

// Find the table on the image: the longest run of rows holding numbers, plus up to two header lines above it.
// Navigation, descriptions and notes around a chart on a screenshot stay out of the grid.
function tableBlock(rows) {
  let best = null;
  for (let i = 0; i < rows.length; i++) {
    if (!isData(rows[i])) continue;
    let j = i;
    while (j + 1 < rows.length && (isData(rows[j + 1]) || (j + 2 < rows.length && rows[j + 1].cells.length === 1 && isData(rows[j + 2])))) j++;
    if (!best || j - i > best[1] - best[0]) best = [i, j];
    i = j;
  }
  if (!best) return null;
  let [start, end] = best;
  for (let k = 0; k < 2 && start > 0 && rows[start - 1].cells.length >= 2 && !isData(rows[start - 1]); k++) start--;
  return [start, end];
}

// Rebuild the grid. Lines above and below the table (titles, notes) are returned separately as context.
// `gaps` lists data cells that are empty or not a number, with the image region where their text should be.
export function tableFromBoxes(items) {
  const rows = groupRows(toRects(items)).map(r => ({ ...r, cells: mergeCells(r.cells) }));
  const lines = list => list.map(r => r.cells.map(c => c.text).join(' ')).join('\n');
  const block = tableBlock(rows);
  if (!block) return { rows: [], text: lines(rows), context: lines(rows), near: '', gaps: [] };
  const [first, last] = block;
  let body = rows.slice(first, last + 1).filter(r => r.cells.length >= 2 || (r.cells.some(c => /\d/.test(c.text)) && r !== rows[first]));
  const bands = columnBands(body);
  let rects = body.map(r => {
    const cells = bands.map(() => []);
    for (const c of r.cells) cells[bandIndex(bands, c)].push(c);
    return cells;
  });
  let grid = rects.map(r => r.map(parts => parts.map(c => c.text).join(' ').replace(/\s*([-–—~])\s*/g, '-').replace(/(\d),(\d)/g, '$1.$2').trim()));
  // Headers split over two lines ("Chest width" / "(cm)") arrive as two text-only rows: fold them together.
  const firstData = grid.findIndex(r => r.slice(1).some(c => /\d/.test(c)));
  if (firstData > 1) {
    const head = grid.slice(0, firstData).reduce((acc, r) => acc.map((c, i) => `${c} ${r[i]}`.trim()));
    grid = [head, ...grid.slice(firstData)];
    body = [body[firstData - 1], ...body.slice(firstData)];
    rects = [rects[firstData - 1], ...rects.slice(firstData)];
  }
  if (grid[0] && !grid[0][0]) grid[0][0] = 'Size';
  grid = grid.map((r, i) => i ? [sizeLabel(r[0]), ...r.slice(1)] : r.map(sizeLabel));
  const gaps = [];
  grid.forEach((r, i) => {
    if (!i || !r.slice(1).some(c => /\d/.test(c))) return;
    const row = body[i], rh = row.y1 - row.y0;
    r.forEach((c, j) => {
      const b = bands[j];
      if (!c) {
        const x0 = j ? (bands[j - 1].x1 + b.x0) / 2 : b.x0 - (b.x1 - b.x0), x1 = j < bands.length - 1 ? (b.x1 + bands[j + 1].x0) / 2 : b.x1 + (b.x1 - b.x0);
        gaps.push({ row: i, col: j, kind: j ? 'number' : 'size', x0, x1, y0: row.y0 - rh * 0.35, y1: row.y1 + rh * 0.35, box: [[b.x0, row.y0], [b.x1, row.y0], [b.x1, row.y1], [b.x0, row.y1]] });
      } else if (j && /\d/.test(c) && !VALID_VALUE.test(c)) {
        // A digit misread as a letter ("1l6"): read just this cell again, as a number.
        const parts = rects[i][j], x0 = Math.min(...parts.map(p => p.x0)), x1 = Math.max(...parts.map(p => p.x1)), y0 = Math.min(...parts.map(p => p.y0)), y1 = Math.max(...parts.map(p => p.y1)), m = (y1 - y0) * 0.15;
        gaps.push({ row: i, col: j, kind: 'number', replace: true, x0: x0 - m, x1: x1 + m, y0: y0 - m, y1: y1 + m, box: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
      }
    });
  });
  // Lines closest to the table first: the one just above, the one just below, then the next ones out.
  const near = [rows[first - 1], rows[last + 1], rows[first - 2], rows[last + 2]].filter(Boolean).map(r => r.cells.map(c => c.text).join(' ')).join('\n');
  const context = lines([...rows.slice(0, first), ...rows.slice(last + 1)]);
  return { rows: grid, text: grid.map(r => r.join('\t')).join('\n'), context, near, gaps };
}

// Put cells read in a second pass into the grid.
export function fillGaps(table, readings) {
  const rows = table.rows.map(r => [...r]);
  readings.forEach(({ gap, text }) => { if (text) rows[gap.row][gap.col] = gap.kind === 'size' ? sizeLabel(text) : text.replace(/(\d),(\d)/g, '$1.$2').replace(/\s*([-–—~])\s*/g, '-'); });
  return { ...table, rows, text: rows.map(r => r.join('\t')).join('\n') };
}

// Unit, gender and basis come from the table's own headers first, then the lines just around it,
// then anything else on the image (a product description mentioning "185cm" must not decide the unit).
export function chartInfo(table) {
  const all = chartContext([table.rows[0]?.join(' ') || '', table.near, table.context].join(' \n'));
  // A line that states the unit ("All measurements in inches", "Size chart (cm)") beats a passing mention ("model is 185cm").
  const nearLines = (table.near || '').split('\n');
  const stated = nearLines.filter(l => /measure|unit|chart|guide|^\W*(?:cm|inch(?:es)?|in)\W*$/i.test(l));
  const unit = [table.rows[0]?.join(' ') || '', ...stated, ...nearLines, table.context || ''].map(t => chartContext(t).unit).find(Boolean) || null;
  // Headers such as "Chest width" or "Pit to pit" are doubled by the chart parser already;
  // a note like "measured laid flat" only matters when the headers do not say so themselves.
  const header = table.rows[0]?.join(' ') || '';
  const flat = /\bflat\b|pit[ -]?to[ -]?pit|\bhalf\b/i.test(`${table.near} ${table.context}`) && !/width|pit|half|flat|p2p|armpit/i.test(header);
  return { ...all, unit, flat };
}
// Recognisers mix case on lone letters ("s", "xS") and drop the space in "UK10".
export function sizeLabel(value) {
  const v = String(value || '').trim().replace(/[.,:;]+$/, '');
  if (/^(?:x{0,4}[sml]|[1-6]x[sl]?)$/i.test(v)) return v.toUpperCase();
  return v.replace(/^([A-Z]{2,3})(\d)/i, '$1 $2');
}

// The words around a chart decide unit, gender and what it measures.
export function chartContext(text) {
  // The recogniser sometimes drops spaces ("Allmeasurementsincm"), so these do not insist on word breaks.
  const cm = /cm\b|centimet(?:er|re)s?/i.test(text);
  const inches = /inch(?:es)?\b|\(\s*in\s*\)|\bin\s*\)/i.test(text);
  const women = /\bwomen(?:['’]?s)?\b|\bladies\b|\bfemale\b/i.test(text);
  const men = /(?<!wo)\bmen(?:['’]?s)?\b|\bmale\b/i.test(text);
  const tops = /\b(tops?|shirts?|hoodies?|tees?|t-shirts?|jackets?)\b/i.test(text);
  const bottoms = /\b(bottoms?|pants?|jeans?|trousers?|shorts?)\b/i.test(text);
  return {
    unit: cm === inches ? null : cm ? 'cm' : 'in',
    basis: /\bbody\s+(?:size|measurements?)|\bto\s+fit\b/i.test(text) ? 'body' : 'garment',
    flat: /\bflat\b|\bpit[ -]to[ -]pit\b|\bhalf[ -](?:chest|waist|hip)\b|\bwidth\b/i.test(text),
    gender: women === men ? null : women ? 'women' : 'men',
    category: tops === bottoms ? null : tops ? 'tops' : 'bottoms'
  };
}
