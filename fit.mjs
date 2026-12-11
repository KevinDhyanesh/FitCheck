export const fields = ['chest', 'waist', 'hip', 'shoulder', 'length', 'inseam'];
export const fitLabel = score => score >= 90 ? 'Excellent fit' : score >= 75 ? 'Good fit' : score >= 55 ? 'Fair fit' : score >= 30 ? 'Poor fit' : 'Not a good fit';
// How far off a measurement is, in words: Too small → Snug → In range → Roomy → Too big (lengths: too short → too long).
export function severity(field, distance, over) {
  if (distance === 0) return 'In range';
  if (['length', 'inseam'].includes(field)) return over ? (distance <= 3 ? 'A little short' : 'Too short') : (distance <= 3 ? 'A little long' : 'Too long');
  return over ? (distance <= 3 ? 'Snug' : 'Too small') : (distance <= 6 ? 'Roomy' : 'Too big');
}

// Chart ranges describe bodies; garment values describe the finished clothing.
// Room a finished garment has over the body (cm) for each fit, from close-fitting to oversized.
export const PREFERENCES = ['close', 'regular', 'relaxed', 'oversized'];
// Oversized starts at 20 cm so a brand's oversized cut in the shopper's usual size counts (about 24 cm is typical).
const WIDTH_EASE = { close: [5, 10], regular: [10, 15], relaxed: [15, 25], oversized: [20, 30] };
const EASE = {
  tops: { chest: WIDTH_EASE, waist: WIDTH_EASE, hip: WIDTH_EASE, shoulder: { close: [0, 2], regular: [0, 3], relaxed: [1, 6], oversized: [4, 14] } },
  // Trousers sit on the waist whatever the fit; looser cuts add room at the hips.
  bottoms: { waist: { close: [0, 3], regular: [0, 3], relaxed: [0, 4], oversized: [0, 5] }, hip: { close: [2, 5], regular: [4, 8], relaxed: [6, 12], oversized: [10, 20] } }
};
export function garmentEase(field, category = 'tops', preference = 'regular') {
  if (field === 'length' || field === 'inseam') return [-2, 2];
  const table = EASE[category === 'bottoms' ? 'bottoms' : 'tops'][field] || WIDTH_EASE;
  return table[PREFERENCES.includes(preference) ? preference : 'regular'];
}

// Chart ranges describe bodies; garment values describe the finished clothing.
export function scoreSizes(profile, chart, { category = 'tops', basis = 'garment', preference = 'regular' } = {}) {
  const required = category === 'bottoms' ? ['waist', 'hip'] : ['chest', 'shoulder'];
  const numbers = value => String(value ?? '').match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
  // Body charts often print one number per size ("Chest 86"): that size fits halfway to each neighbour.
  const column = Object.fromEntries(fields.map(f => [f, [...new Set(chart.map(r => numbers(r[f])).filter(v => v.length === 1).map(v => v[0]))].sort((a, b) => a - b)]));
  const bodyWindow = (field, value) => {
    const values = column[field], i = values.indexOf(value);
    const below = i > 0 ? (value - values[i - 1]) / 2 : null, above = i >= 0 && i < values.length - 1 ? (values[i + 1] - value) / 2 : null;
    const half = gap => Math.min(4, Math.max(1, gap ?? below ?? above ?? 2));
    return [value - half(below), value + half(above)];
  };
  // Score one measurement. Garment widths are judged by the room they leave (garment − body): less room than the
  // chosen fit is snug, only steeply penalised once the garment is smaller than the body.
  const judge = (field, body, raw, garmentField = field) => {
    if (basis === 'garment' && !['length', 'inseam'].includes(field)) {
      const room = raw[0] - body;
      const [a, b] = field === garmentField ? garmentEase(field, category, preference) : [2, Infinity];
      const short = room < a ? a - Math.max(room, 0) : 0, negative = Math.max(0, Math.min(a, 2) - room), extra = room > b ? room - b : 0;
      const score = Math.round(100 * Math.exp(-short / 30 - negative / 3 - extra / 14));
      const note = room < 0 ? 'Too small' : room < Math.min(a, 2) ? 'No room to move' : room < a ? 'Snug' : room > b ? (extra > 8 ? 'Too big' : 'Roomy') : 'In range';
      return { score, distance: +(short + extra).toFixed(1), fit: room < a ? 'tight' : room > b ? 'loose' : 'ok', note };
    }
    let lo, hi;
    if (basis === 'body') [lo, hi] = raw.length > 1 ? [raw[0], raw[1]] : bodyWindow(field, raw[0]);
    else { const [a, b] = garmentEase(field, category, preference); lo = raw[0] - b; hi = raw[0] - a; }
    const distance = body < lo ? lo - body : body > hi ? body - hi : 0;
    const over = body > hi; // the shopper is bigger than the size (or wants it longer)
    return { score: Math.round(100 * Math.exp(-distance / (over ? 6 : 14))), distance: +distance.toFixed(1), fit: distance === 0 ? 'ok' : over ? 'tight' : 'loose', note: severity(field, distance, over) };
  };
  return chart.map(row => {
    const details = [], checks = [];
    for (const field of fields) {
      const body = Number(profile[field]);
      if (!(body > 0) || row[field] == null || row[field] === '') continue;
      const raw = numbers(row[field]);
      if (!raw.length || raw[0] <= 0) continue;
      details.push({ field, body, chart: String(row[field]), ...judge(field, body, raw) });
    }
    // A top's chest width is the garment's width all the way down. When the chart lists no waist or hips, the
    // shopper's waist and hips still have to fit inside it: a 140 cm waist cannot go into a 120 cm tee.
    const chest = numbers(row.chest);
    if (category === 'tops' && basis === 'garment' && chest.length) for (const field of ['waist', 'hip']) {
      const body = Number(profile[field]);
      if (body > 0 && (row[field] == null || row[field] === '')) {
        const check = { field, body, chart: String(row.chest), via: 'chest', ...judge(field, body, chest, 'chest') };
        if (check.fit === 'tight') { check.note = field === 'waist' ? 'Tight at the stomach' : 'Tight at the hips'; checks.push(check); }
      }
    }
    if (!details.length) return { size: row.size, score: null, label: 'Not enough data', details, confidence: 'Low' };
    const primary = details.filter(d => required.includes(d.field));
    // The measurements that decide whether it goes on count double.
    const weight = d => required.includes(d.field) ? 2 : 1;
    const average = details.reduce((sum, d) => sum + d.score * weight(d), 0) / details.reduce((sum, d) => sum + weight(d), 0);
    const weakest = Math.min(...[...(primary.length ? primary : details), ...checks].map(d => d.score));
    // No estimate is perfect, and one compared measurement can't support "excellent": the scale tops out at 85 for one,
    // 90 for two and 95 for three or more. Scaling (not clamping) keeps near misses ranked below the best size.
    const ceiling = Math.min(95, 80 + 5 * details.length);
    const score = Math.round(Math.min(average, weakest + 12) * ceiling / 100);
    // Confidence follows what was compared: the main width plus one more measurement is a full read for a top or bottom.
    const main = details.some(d => d.field === (category === 'bottoms' ? 'waist' : 'chest'));
    const confidence = main && details.length >= 2 ? 'High' : main ? 'Moderate' : 'Low';
    return { size: row.size, score, label: fitLabel(score), details: [...details, ...checks], confidence, gap: [...(primary.length ? primary : details), ...checks].reduce((sum, d) => sum + d.distance, 0) };
  // Equal scores far from the shopper still rank by how far off they are.
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.gap ?? 0) - (b.gap ?? 0));
}

// When the two best sizes score almost the same, the shopper is between sizes.
// Returns them ordered smaller → larger by their position in the chart, or null.
export function betweenSizes(results, chart, margin = 8) {
  const [a, b] = results.filter(r => r.score !== null);
  if (!a || !b || a.score < 55 || b.score < 55 || a.score - b.score > margin) return null;
  const order = size => chart.findIndex(r => r.size === size);
  return order(a.size) < order(b.size) ? { smaller: a.size, larger: b.size } : { smaller: b.size, larger: a.size };
}
// When every size is roomier (or tighter) than the shopper at the chest or waist, the low score comes from
// the cut itself, not a misread: say so, and name the size to pick anyway.
export function cutNote(results, category = 'tops') {
  const field = category === 'bottoms' ? 'waist' : 'chest';
  const widths = results.filter(r => r.score !== null).map(r => r.details.find(d => d.field === field));
  if (widths.length < 2 || widths.some(d => !d)) return null;
  if (widths.every(d => d.fit === 'loose')) return 'oversized';
  if (widths.every(d => d.fit === 'tight')) return 'undersized';
  return null;
}
// Measurements the chart lists but the shopper has not entered yet.
export function missingMeasurements(profile, chart) {
  return fields.filter(f => !(Number(profile[f]) > 0) && chart.some(r => r[f] != null && r[f] !== ''));
}

// ---- One model for every garment -------------------------------------------------------------
// Typical body measurements (cm) for each size label. Used only to judge what a chart's numbers are,
// never to pick the shopper's size: that always comes from the shopper's own measurements.
const LETTER = { XXS: 0, XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6, XXXL: 7, XXXXL: 8 };
const BODY = {
  men: { chest: [81, 86, 91, 97, 104, 112, 119, 127, 135], waist: [66, 71, 76, 81, 89, 97, 107, 117, 127], hip: [81, 86, 91, 97, 104, 112, 119, 127, 135] },
  women: { chest: [76, 81, 86, 91, 99, 107, 117, 127, 137], waist: [58, 61, 66, 71, 79, 86, 97, 107, 117], hip: [84, 86, 91, 97, 104, 112, 122, 132, 142] }
};
export function standardBody(label, field, gender) {
  const v = String(label || '').toUpperCase().replace(/\s+/g, '').replace(/^([2-5])XL$/, (_, n) => 'X'.repeat(+n) + 'L');
  // Trouser sizes such as 30, 32, 34 are the waist in inches.
  if (/^\d{2}$/.test(v) && field === 'waist' && +v >= 24 && +v <= 48) return +v * 2.54;
  const i = LETTER[v];
  return i === undefined ? null : BODY[gender === 'women' ? 'women' : 'men'][field]?.[i] ?? null;
}
const firstNumber = value => Number(String(value ?? '').match(/\d+(?:\.\d+)?/)?.[0]) || null;
const median = values => { const v = [...values].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const isRange = value => /\d\s*[-–]\s*\d/.test(String(value ?? ''));
// Words that say what a chart measures, or how a piece is cut.
const BODY_WORDS = /\bbody\s*(?:size|measure)|\bto\s*fit\b|\bfits?\s+(?:chest|bust|waist)/i;
const GARMENT_WORDS = /\bgarment\b|\bproduct\s*measure|\blaid\s*flat\b|\bpit[ -]?to[ -]?pit\b/i;
export function cutFromWords(text) {
  if (/oversi[sz]ed|\bboxy\b|drop[- ]?shoulder/i.test(text)) return 'oversized';
  if (/\brelaxed\b|\bloose\b|\bbaggy\b/i.test(text)) return 'relaxed';
  if (/\bslim\b|\bskinny\b|\bfitted\b|\bmuscle\b/i.test(text)) return 'close';
  if (/\bregular\b|\bclassic\b|\bstraight\b/i.test(text)) return 'regular';
  return null;
}

// Decide what a chart's numbers are: garment (the default) or body sizes, whether widths are laid flat
// (half the way round), and how the piece is cut. The same rules apply to any shirt, tee, hoodie, jacket or trousers.
export function analyseChart(chart, { category = 'tops', gender = null, profile = {}, text = '', title = '', chosen = null } = {}) {
  const main = category === 'bottoms' ? 'waist' : 'chest';
  const body = Number(profile[main]) > 0 ? Number(profile[main]) : null;
  const lows = chart.map(r => firstNumber(r[main])).filter(Boolean);
  // How far each size sits above a typical body of that size.
  const mapped = chart.map(r => [firstNumber(r[main]), standardBody(r.size, main, gender)]).filter(([v, s]) => v && s);
  const ratio = mapped.length >= 2 ? median(mapped.map(([v, s]) => v / s)) : null;
  const flat = (ratio !== null && ratio < 0.7) || (ratio === null && body !== null && lows.length >= 2 && lows.every(v => v <= body * 0.65));
  const width = v => flat ? v * 2 : v;
  const ease = mapped.length >= 2 ? median(mapped.map(([v, s]) => width(v) - s)) : null;
  const ranges = chart.filter(r => isRange(r[main])).length >= Math.max(1, lows.length / 2);
  // Evidence, strongest first. Without any, a chart is taken as garment measurements.
  let basis = 'garment', reason = 'size charts usually measure the garment itself', evidence = false;
  const found = (b, why) => { basis = b; reason = why; evidence = true; };
  if (flat) found('garment', 'the widths are about half a body, so they are measured laid flat (doubled here)');
  else if (ease !== null && ease >= 8) found('garment', 'every size is bigger than a typical body of that size');
  else if (body !== null && lows.length >= 2 && lows.every(v => v >= body + 15)) found('garment', 'every size is at least 15 cm bigger than your body');
  else if (BODY_WORDS.test(text) && !GARMENT_WORDS.test(text)) found('body', 'the chart says it lists body sizes');
  else if (ranges) found('body', 'its sizes are ranges, which is how body sizes are given');
  // Numbers close to typical bodies prove nothing: many tees are cut only a few cm over the body in larger sizes.
  else if (GARMENT_WORDS.test(text)) found('garment', 'the chart says it measures the garment');
  // The shopper's own choice wins unless the numbers contradict it: a 132 cm chest on a size S is never a body.
  let overrode = false;
  if (chosen === 'body' || chosen === 'garment') {
    if (evidence && chosen !== basis) overrode = true;
    else if (!evidence) { basis = chosen; reason = 'you chose it'; }
  }
  let cut = cutFromWords(title), cutReason = cut ? 'from the product name' : '';
  if (!cut && basis === 'garment' && category === 'tops' && ease !== null && ease >= 22) { cut = 'oversized'; cutReason = 'from its measurements'; }
  return { basis, reason, evidence, overrode, flat, cut, cutReason, ease };
}
// Widths measured laid flat are half the way round.
export function doubleFlat(chart) {
  return chart.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, ['chest', 'waist', 'hip'].includes(k) && v != null && v !== '' ? String(v).split(/\s*[-–]\s*/).map(n => +(Number(n) * 2).toFixed(1)).join('-') : v])));
}
// A piece cut looser than the shopper's choice is scored for its own cut: an oversized sweatshirt cannot be
// worn close-fitting, so every size failing a close fit says nothing useful.
export function effectiveFit(preference, cut) {
  return cut && PREFERENCES.indexOf(cut) > PREFERENCES.indexOf(preference) ? cut : preference;
}
