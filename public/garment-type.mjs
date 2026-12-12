// Which of the studio's five 3D pieces an imported product is: tee, hoodie, shirt, sweatshirt or trousers.
// Presentation only: the answer picks the model on screen and never touches the size check.

// Checked in this order inside one piece of text, because the names overlap:
// "hooded sweatshirt" is a hoodie, "sweatpants" are trousers, "t-shirt" and "sweatshirt" are not shirts.
const RULES = [
  ['hoodie', /\bhood(?:ie|y|ed)?s?\b|\bzip[\s-]?up\b/],
  ['trousers', /\b(?:sweat|track|cargo|jogger|wide[\s-]?leg)?\s?pants?\b|\btrousers?\b|\bjeans?\b|\bchinos?\b|\bjoggers?\b|\bshorts\b|\bleggings?\b|\bslacks\b|\bcargos\b|\bculottes?\b|\bbottoms\b|\bdenim\s+(?:jeans?|pants?)\b/],
  ['sweatshirt', /\bsweat[\s-]?shirts?\b|\bsweaters?\b|\bjumpers?\b|\bcrew[\s-]?necks?\b|\bpullovers?\b|\bfleeces?\b|\bcardigans?\b|\bknitwear\b/],
  ['tee', /\bt[\s-]?shirts?\b|\btshirts?\b|\btees?\b|\btank(?:\s?tops?)?\b|\bcamisoles?\b|\bringer\b/],
  ['shirt', /\bshirts?\b|\bbutton[\s-]?(?:down|up)s?\b|\boxfords?\b|\bovershirts?\b|\bflannels?\b|\bpolos?\b|\bblouses?\b|\bshackets?\b/],
];

const words = text => String(text || '').toLowerCase().replace(/%20|[_+]/g, ' ');

export function typeFromText(text) {
  const t = words(text);
  for (const [type, rule] of RULES) if (rule.test(t)) return type;
  return null;
}

// The product link's own words: the last parts of its path, e.g. /products/heavyweight-zip-hoodie.
export function slugText(url) {
  try { return new URL(url).pathname.split('/').filter(Boolean).slice(-2).join(' ').replace(/[-_.]+/g, ' ').replace(/\b(?:html?|php|aspx?)\b/g, ''); }
  catch { return ''; }
}

// The title says it best; then the link's slug; the description last, since it often names other pieces ("wear it with jeans").
export function garmentType(product = {}, url = '') {
  return typeFromText(product.title) || typeFromText(slugText(product.url || url)) || typeFromText(product.description?.slice(0, 160)) || null;
}

export const isBottom = type => type === 'trousers';
