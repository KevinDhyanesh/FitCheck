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
  return chart.map(row => {
    const details = [];
    for (const field of fields) {
      const body = Number(profile[field]);
      if (!(body > 0) || row[field] == null || row[field] === '') continue;
      const raw = String(row[field]).match(/\d+(?:\.\d+)?/g)?.map(Number);
      if (!raw?.length || raw[0] <= 0) continue;
      let lo, hi;
      if (basis === 'body') [lo, hi] = raw.length > 1 ? [raw[0], raw[1]] : bodyWindow(field, raw[0]);
      else {
        const [a, b] = garmentEase(field, category, preference);
        lo = raw[0] - b; hi = raw[0] - a;
      }
      const distance = body < lo ? lo - body : body > hi ? body - hi : 0;
      const over = body > hi; // the shopper is bigger than the size (or wants it longer)
      // Smooth drop-off: a near miss loses a little, a size far off loses almost everything, and the order stays meaningful.
      const score = Math.round(100 * Math.exp(-distance / (over ? 6 : 14)));
      details.push({ field, body, chart: String(row[field]), score, distance: +distance.toFixed(1), fit: distance === 0 ? 'ok' : over ? 'tight' : 'loose', note: severity(field, distance, over) });
    }
    if (!details.length) return { size: row.size, score: null, label: 'Not enough data', details, confidence: 'Low' };
    const primary = details.filter(d => required.includes(d.field));
    // The measurements that decide whether it goes on count double.
    const weight = d => required.includes(d.field) ? 2 : 1;
    const average = details.reduce((sum, d) => sum + d.score * weight(d), 0) / details.reduce((sum, d) => sum + weight(d), 0);
    const weakest = Math.min(...(primary.length ? primary : details).map(d => d.score));
    const score = Math.round(Math.min(average, weakest + 12));
    // Confidence follows what was compared: the main width plus one more measurement is a full read for a top or bottom.
    const main = details.some(d => d.field === (category === 'bottoms' ? 'waist' : 'chest'));
    const confidence = main && details.length >= 2 ? 'High' : main ? 'Moderate' : 'Low';
    return { size: row.size, score, label: fitLabel(score), details, confidence, gap: (primary.length ? primary : details).reduce((sum, d) => sum + d.distance, 0) };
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
// A chart read with the wrong basis (body sizes taken as garment sizes, or the reverse) still produces scores,
// just confidently wrong ones. If the other reading fits clearly better, offer to switch.
export function basisCheck(profile, chart, options = {}) {
  const basis = options.basis === 'body' ? 'body' : 'garment', other = basis === 'body' ? 'garment' : 'body';
  const best = b => scoreSizes(profile, chart, { ...options, basis: b }).find(r => r.score !== null);
  const now = best(basis), alt = best(other);
  if (!now || !alt || now.score >= 70 || alt.score < 75 || alt.score - now.score < 15) return null;
  return { basis: other, size: alt.size, score: alt.score };
}
// Width ranges such as "86-91" are how body ("to fit") charts are printed; finished-garment charts give one number.
export function looksLikeBodyChart(chart) {
  const widths = chart.flatMap(r => ['chest', 'waist', 'hip'].map(f => r[f])).filter(v => v != null && v !== '');
  return widths.length > 0 && widths.filter(v => /\d\s*[-–]\s*\d/.test(String(v))).length >= widths.length / 2;
}
// No body has a chest (or waist) 15 cm bigger than the shopper's in every size of a chart: such a chart lists
// the garment itself, whatever it was labelled. Returns 'garment' then, otherwise null.
export function garmentByShape(profile, chart, category = 'tops') {
  const field = category === 'bottoms' ? 'waist' : 'chest', body = Number(profile[field]);
  const lows = chart.map(r => Number(String(r[field] ?? '').match(/\d+(?:\.\d+)?/)?.[0])).filter(v => v > 0);
  return body > 0 && lows.length >= 2 && lows.every(v => v >= body + 15) ? 'garment' : null;
}
