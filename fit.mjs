export const fields = ['chest', 'waist', 'hip', 'shoulder', 'length', 'inseam'];

// Chart ranges describe bodies; garment values describe the finished clothing.
export function scoreSizes(profile, chart, { category = 'tops', basis = 'garment', preference = 'regular' } = {}) {
  const required = category === 'bottoms' ? ['waist', 'hip'] : ['chest', 'shoulder'];
  const ease = { chest: [4, 10], waist: category === 'bottoms' ? [0, 3] : [2, 10], hip: [2, 8], shoulder: [0, 3], length: [-2, 2], inseam: [-2, 2] };
  const shift = preference === 'relaxed' ? 4 : preference === 'close' ? -2 : 0;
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
        let [a, b] = ease[field];
        if (['chest', 'waist', 'hip'].includes(field) && !(category === 'bottoms' && field === 'waist')) { a += shift; b += shift; }
        lo = raw[0] - b; hi = raw[0] - a;
      }
      const distance = body < lo ? lo - body : body > hi ? body - hi : 0;
      const penalty = distance * (body > hi ? 11 : 6);
      details.push({ field, body, chart: String(row[field]), score: Math.max(0, Math.round(100 - penalty)), note: distance === 0 ? 'Within target range' : body > hi ? (['length','inseam'].includes(field) ? 'May be too short' : 'May feel tight') : (['length','inseam'].includes(field) ? 'May be too long' : 'May feel loose') });
    }
    if (!details.length) return { size: row.size, score: null, label: 'Not enough data', details, confidence: 'Low' };
    const primary = details.filter(d => required.includes(d.field));
    const average = details.reduce((sum, d) => sum + d.score, 0) / details.length;
    const weakest = Math.min(...(primary.length ? primary : details).map(d => d.score));
    const score = Math.round(Math.min(average, weakest + 12));
    const complete = required.every(f => details.some(d => d.field === f));
    return { size: row.size, score, label: score >= 90 ? 'Excellent fit' : score >= 75 ? 'Good fit' : score >= 55 ? 'Fair fit' : score >= 30 ? 'Poor fit' : 'Not a good fit', details, confidence: complete && details.length >= 3 ? 'Moderate' : 'Low' };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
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
  if (widths.every(d => d.note === 'May feel loose')) return 'oversized';
  if (widths.every(d => d.note === 'May feel tight')) return 'undersized';
  return null;
}
// Measurements the chart lists but the shopper has not entered yet.
export function missingMeasurements(profile, chart) {
  return fields.filter(f => !(Number(profile[f]) > 0) && chart.some(r => r[f] != null && r[f] !== ''));
}
