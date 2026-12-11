const decode = s => s.replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&#x27;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const clean = s => decode(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
// Letter sizes (XS, 2XL, 1X), combined sizes (S/M), tall sizes (XLT), numeric and regional sizes (32R, UK 10).
export const SIZE_TOKEN = /^(?:X{0,4}[SL]|M|[1-6]X[SL]?|X{0,4}[SML]\s?\/\s?X{0,4}[SML]|X{0,3}L-?T|OS|ONE SIZE|\d{1,3}(?:\/\d{1,3})?(?:\s?[RSLPT])?|[A-Z]{1,3}\s?\d{1,3})$/i;
const header = s => {
  s = s.toLowerCase().replace(/_/g, ' ');
  // Measurements Fitcheck does not compare; "under bust" must not be read as the bust.
  if (/sleeve|\barm(?!pit)|under\s*-?\s*bust|\bthigh|\brise\b|\bcup\b/.test(s)) return null;
  if (/\bsize|label/.test(s)) return 'size';
  if (/inseam|inside leg|inner leg/.test(s)) return 'inseam';
  // "Length (shoulder to hem)" and "HPS" describe garment length, not shoulder width.
  if (/length|to hem|\bhps\b/.test(s)) return 'length';
  if (/shoulder/.test(s)) return 'shoulder';
  if (/chest|bust|pit to pit|armpit|p2p/.test(s)) return 'chest';
  if (/waist/.test(s)) return 'waist';
  if (/\bhips?\b|seat/.test(s)) return 'hip';
  return null;
};
// A header can carry its own unit, e.g. "Chest (cm)" next to "Chest (in)".
const headerUnit = s => {
  const cm = /\bcm\b|centimet/i.test(s), inches = /\binch(?:es)?\b|\(\s*in\s*\)|\bin\.|[″"]/i.test(s);
  return cm && inches ? 'both' : cm ? 'cm' : inches ? 'in' : null;
};
// Flat / half measurements must be doubled to get a circumference.
const halfWidth = s => /half|flat|pit to pit|armpit|p2p|1\/2|width/i.test(s);
const fractions = { '½': .5, '¼': .25, '¾': .75, '⅛': .125, '⅜': .375, '⅝': .625, '⅞': .875 };
export function numbersIn(value) {
  const v = String(value)
    .replace(/(\d+)\s*([½¼¾⅛⅜⅝⅞])/g, (_, n, f) => String(+n + fractions[f]))
    .replace(/(\d+)\s+(\d)\/(\d{1,2})\b/g, (_, n, a, b) => String(+n + a / b))
    .replace(/(\d),(\d)/g, '$1.$2');
  return v.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
}
function toRows(text) {
  if (/<tr[\s>]/i.test(text)) return [...text.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r => [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => clean(c[1])));
  // Keep a leading tab: it is an empty first header cell (charts often leave the size header blank).
  return text.split(/\r?\n/).filter(r => r.trim()).map(r => r.replace(/^ +| +$/g, '').split(/\t|\s*\|\s*|\s*,\s*|\s*;\s*|\s{2,}/).map(clean));
}
function metricCopy(body, cols, units) {
  const median = j => { const v = body.map(r => numbersIn(r[j] || '')[0]).filter(n => n > 0).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  const m = cols.map(median);
  for (const a in cols) for (const b in cols) {
    if (m[a] && m[b] && m[a] / m[b] > 2.3 && m[a] / m[b] < 2.8) { units[cols[a]] = 'cm'; return cols[a]; }
  }
  return undefined;
}
export function parseChart(text, unit = 'cm') {
  let rows = toRows(text);
  // Some brand charts put sizes across the top and measurement names down the side.
  const sizeRow = rows.findIndex(r => (/^(sizes?|measurements?)$/i.test(r[0] || '') || !r[0]) && r.slice(1).filter(c => SIZE_TOKEN.test(c)).length >= 2);
  if (sizeRow >= 0 && rows.slice(sizeRow + 1).some(r => header(r[0] || '') && header(r[0]) !== 'size')) {
    const source = rows.slice(sizeRow);
    if (!source[0].some(c => header(c) && header(c) !== 'size')) { source[0][0] = 'Size'; rows = source[0].map((_, col) => source.map(r => r[col] || '')); }
  }
  let i = rows.findIndex(r => r.some(c => header(c) === 'size') && r.some(c => header(c) && header(c) !== 'size'));
  // Charts often leave the size column header blank or label it "US" / "UK".
  if (i < 0) {
    i = rows.findIndex((r, n) => r.slice(1).some(c => header(c) && header(c) !== 'size') && rows.slice(n + 1).filter(x => SIZE_TOKEN.test(x[0] || '')).length >= 2);
    if (i < 0) return [];
    rows[i] = ['Size', ...rows[i].slice(1)];
  }
  const head = rows[i];
  const keys = head.map(header);
  // Keep only the first size column; prefer a column in the requested unit when a field is repeated.
  const firstSize = keys.indexOf('size');
  keys.forEach((k, j) => { if (k === 'size' && j !== firstSize) keys[j] = null; });
  const units = head.map(h => headerUnit(h) || unit);
  for (const field of new Set(keys.filter(k => k && k !== 'size'))) {
    const cols = keys.map((k, j) => k === field ? j : -1).filter(j => j >= 0 && units[j] !== 'both');
    keys.forEach((k, j) => { if (k === field && units[j] === 'both') keys[j] = null; });
    if (cols.length > 1) {
      // With no readable unit on either copy, values about 2.54 times larger are the centimetre copy.
      const keep = cols.find(j => units[j] === 'cm' && headerUnit(head[j])) ?? metricCopy(rows.slice(i + 1), cols, units) ?? cols.find(j => units[j] === 'cm') ?? cols[0];
      cols.forEach(j => { if (j !== keep) keys[j] = null; });
    }
  }
  return rows.slice(i + 1).map(cells => {
    const row = {};
    cells.forEach((v, j) => {
      if (!keys[j]) return;
      if (keys[j] === 'size') { row.size = v; return; }
      const nums = numbersIn(v);
      if (!nums.length || nums.length > 2) return;
      const factor = (units[j] === 'in' ? 2.54 : 1) * (['chest', 'waist', 'hip'].includes(keys[j]) && halfWidth(head[j]) ? 2 : 1);
      row[keys[j]] = nums.map(n => +(n * factor).toFixed(1)).join('-');
    });
    return row;
  }).filter(r => r.size && Object.keys(r).length > 1).slice(0, 30);
}
function jsonLdProduct(html) {
  for (const block of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data; try { data = JSON.parse(block[1].trim()); } catch { continue; }
    const queue = [data];
    while (queue.length) {
      const item = queue.shift();
      if (!item || typeof item !== 'object') continue;
      if (Array.isArray(item)) { queue.push(...item); continue; }
      if (item['@graph']) queue.push(item['@graph']);
      const type = [].concat(item['@type'] || []);
      if (type.includes('Product') || type.includes('ProductGroup')) return item;
    }
  }
  return null;
}
const first = v => Array.isArray(v) ? v[0] : v;
function productDetails(ld) {
  if (!ld) return {};
  const offers = [].concat(ld.offers?.offers || ld.offers || []);
  const variants = [].concat(ld.hasVariant || []);
  const price = first(offers)?.price ?? first(offers)?.lowPrice ?? first([].concat(first(variants)?.offers || []))?.price;
  const currency = first(offers)?.priceCurrency ?? first([].concat(first(variants)?.offers || []))?.priceCurrency;
  const sizes = [...new Set([...variants.map(v => v.size), ...offers.map(o => o.itemOffered?.size), ...[].concat(ld.size || [])].map(s => typeof s === 'object' ? s?.name : s).filter(s => typeof s === 'string' && s.length < 20))];
  const image = first(ld.image);
  return {
    title: typeof ld.name === 'string' ? decode(ld.name) : undefined,
    brand: typeof ld.brand === 'string' ? ld.brand : ld.brand?.name,
    description: typeof ld.description === 'string' ? clean(ld.description).slice(0, 400) : undefined,
    image: typeof image === 'string' ? image : image?.url,
    price: price != null ? `${currency ? currency + ' ' : ''}${price}` : undefined,
    sizes,
    material: typeof ld.material === 'string' ? ld.material : undefined,
  };
}
// Shopify, Next.js and similar stores ship the description (and its size table) as escaped JSON strings.
function unescapeEmbeddedHtml(html) {
  return html.replace(/\\u003c/gi, '<').replace(/\\u003e/gi, '>').replace(/\\u0026/gi, '&').replace(/\\"/g, '"').replace(/\\\//g, '/').replace(/\\n|\\r|\\t/g, ' ');
}
function statedUnit(text) {
  const inches = /\binch(?:es)?\b|\(\s*in\s*\)|\bin\.\s|[″]/i.test(text), cm = /\bcm\b|centimet/i.test(text);
  return inches === cm ? null : inches ? 'in' : 'cm';
}
// The table's own text decides first; otherwise a note just above it, e.g. "All measurements in inches".
function tableUnit(text, before = '') {
  return statedUnit(text) || statedUnit(before) || 'cm';
}
// Pages often hold several charts (women / men, tops / bottoms). Prefer the one matching the shopper's filters.
function chartScore(chart, context, { gender, category } = {}) {
  if (!chart.length) return -Infinity;
  let score = chart.length;
  const women = /\b(?:women|womens|ladies|female)\b/i.test(context), men = /\b(?:men|mens|male)\b/i.test(context);
  if (gender && women !== men) score += (women ? 'women' : 'men') === gender ? 50 : -50;
  const has = f => chart.some(r => r[f] != null);
  if (category === 'tops') score += has('chest') ? 30 : -30;
  if (category === 'bottoms') score += has('inseam') || (has('waist') && !has('chest')) ? 30 : -30;
  return score;
}
function charts(source, hints) {
  return [...source.matchAll(/<table\b[\s\S]*?<\/table>/gi)].map(m => {
    const before = clean(source.slice(Math.max(0, m.index - 800), m.index).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')).slice(-300);
    const table = clean(m[0]);
    const chart = parseChart(m[0], tableUnit(table, before));
    return { chart, score: chartScore(chart, `${before} ${table}`, hints), basis: chartBasis(`${before} ${table}`) };
  });
}
// What the chart measures, only when its own words say so: "to fit" / "body measurements" or "garment" / "laid flat".
export function chartBasis(text) {
  if (/\bbody\s*(?:size|measure)|\bto\s*fit\b|\bfits?\s+(?:chest|bust|waist)/i.test(text)) return 'body';
  if (/\bgarment\b|\bproduct\s*measure|\blaid\s*flat\b|\bflat\b|\bpit[ -]?to[ -]?pit\b|\bhalf[ -](?:chest|waist|hip)\b|\bwidth\b/i.test(text)) return 'garment';
  return null;
}
// Pages may hold size charts as pictures only; keep likely candidates for the image reader.
function chartImages(html, base) {
  const found = [];
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const attrs = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(m => [m[1].toLowerCase(), decode(m[2])]));
    const src = attrs.src || attrs['data-src'] || attrs['data-original'] || (attrs.srcset || '').split(/\s+/)[0];
    if (!src) continue;
    if (/size[\s_-]*(?:chart|guide|table|spec)|measurement|sizechart|sizeguide/i.test(`${attrs.alt || ''} ${attrs.title || ''} ${src}`)) {
      try { const url = new URL(src, base); if (url.protocol === 'https:' && !found.includes(url.href)) found.push(url.href); } catch {}
    }
  }
  return found.slice(0, 3);
}
// Links to a separate size-guide page on the same store, e.g. <a href="/pages/size-guide">Size guide</a>.
export function sizeGuideLinks(html, base) {
  const site = host => host.split('.').slice(-2).join('.');
  const origin = new URL(base);
  const found = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href || !/size[\s_-]*(?:guide|chart|table)|sizing|measurements|fit[\s_-]*guide/i.test(`${clean(m[2])} ${decode(href)}`)) continue;
    try {
      const url = new URL(decode(href), base); url.hash = '';
      if (url.protocol === 'https:' && site(url.hostname) === site(origin.hostname) && url.href !== origin.href && !found.includes(url.href)) found.push(url.href);
    } catch {}
  }
  return found.slice(0, 2);
}
export function extractProduct(html, url, hints = {}) {
  const meta = (key) => {
    for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
      const attrs = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(m => [m[1].toLowerCase(), decode(m[2])]));
      if (attrs.property === key || attrs.name === key) return attrs.content || '';
    }
    return '';
  };
  const details = productDetails(jsonLdProduct(html));
  const found = [...charts(html, hints), ...charts(unescapeEmbeddedHtml(html), hints)].sort((a, b) => b.score - a.score);
  const host = new URL(url).hostname;
  return {
    title: details.title || meta('og:title') || clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '') || host,
    brand: details.brand || meta('og:site_name') || host,
    description: details.description || meta('og:description') || meta('description'),
    image: details.image || meta('og:image') || undefined,
    price: details.price || (meta('product:price:amount') ? `${meta('product:price:currency')} ${meta('product:price:amount')}`.trim() : undefined),
    sizes: details.sizes || [],
    material: details.material,
    chart: found[0]?.chart || [],
    basis: found[0]?.chart.length ? found[0].basis : null,
    chartImages: chartImages(`${html} ${unescapeEmbeddedHtml(html)}`, url),
    url, source: 'Product page', needsReview: true
  };
}
