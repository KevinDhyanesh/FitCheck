// Reads size charts and product pages with Claude when an Anthropic credential is configured.
// Without one, Fitcheck keeps working with HTML parsing and in-browser OCR.
import { parseChart, numbersIn } from './extract.mjs';

export const MODEL = process.env.FITCHECK_MODEL || 'claude-opus-5-5';
const FIELDS = ['chest', 'waist', 'hip', 'shoulder', 'length', 'inseam'];

const chartSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['found', 'unit', 'basis', 'flat', 'gender', 'category', 'rows', 'notes'],
  properties: {
    found: { type: 'boolean', description: 'True only if a size chart with numeric measurements is present.' },
    unit: { type: 'string', enum: ['cm', 'in', 'unknown'] },
    basis: { type: 'string', enum: ['body', 'garment', 'unknown'], description: 'body = the body a size is made to fit; garment = measurements of the finished clothing.' },
    flat: { type: 'boolean', description: 'True if chest/waist/hip values are laid-flat or half widths rather than full circumferences.' },
    gender: { type: 'string', enum: ['women', 'men', 'unisex', 'unknown'] },
    category: { type: 'string', enum: ['tops', 'bottoms', 'unknown'] },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['size', ...FIELDS],
        properties: {
          size: { type: 'string' },
          ...Object.fromEntries(FIELDS.map(f => [f, { type: 'string', description: 'Number or range such as "81-86", copied in the chart\'s own unit. Empty string if absent.' }]))
        }
      }
    },
    notes: { type: 'string', description: 'Short note about anything ambiguous, e.g. several charts or unreadable cells.' }
  }
};
const productSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'brand', 'price', 'material', 'fit', 'sizes', 'chart'],
  properties: {
    title: { type: 'string' }, brand: { type: 'string' }, price: { type: 'string' },
    material: { type: 'string', description: 'Fabric composition, including stretch content if stated.' },
    fit: { type: 'string', description: 'Fit notes such as slim, oversized, runs small, model wears size M.' },
    sizes: { type: 'array', items: { type: 'string' } },
    chart: chartSchema
  }
};

const INSTRUCTIONS = `You extract clothing size charts for a fit-comparison tool.
Copy numbers exactly as printed; never invent, convert or estimate values. Leave a cell as "" if it is missing or unreadable.
Map columns: chest/bust/pit-to-pit -> chest; waist -> waist; hip/hips/seat -> hip; shoulder/across shoulder -> shoulder; body/front/back/garment length -> length; inseam/inside leg -> inseam. Ignore sleeve, thigh, rise, cup and other columns.
If the chart lists both cm and inches, use the cm values and set unit to "cm".
Set unit from headers, footnotes or the magnitude of values; use "unknown" only if it truly cannot be told.
If there are several charts (for example women and men, or tops and bottoms), extract the one that matches the requested gender and category.
Keep size labels as printed (e.g. "XS", "2XL", "28", "UK 10").`;

let clientPromise = null;
export function visionConfigured() {
  // FITCHECK_VISION=on also enables it for credentials the SDK finds itself, such as an `ant auth login` profile.
  if (process.env.FITCHECK_VISION === 'off') return false;
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.FITCHECK_VISION === 'on');
}
async function getClient() {
  if (!clientPromise) clientPromise = import('@anthropic-ai/sdk')
    .then(({ default: Anthropic }) => new Anthropic({ maxRetries: 2, timeout: 90_000 }))
    .catch(() => { clientPromise = null; throw new Error('The image reader needs its package. Run npm install in the Fitcheck folder, then restart.'); });
  return clientPromise;
}

async function extract(content, schema, client) {
  client ||= await getClient();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
    system: INSTRUCTIONS,
    messages: [{ role: 'user', content }]
  });
  if (response.stop_reason === 'refusal') throw new Error('The image reader declined this image. Try a cropped screenshot of just the chart.');
  if (response.stop_reason === 'max_tokens') throw new Error('The chart was too large to read in one go. Crop it to one table and try again.');
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  try { return JSON.parse(text); } catch { throw new Error('The image reader returned an unreadable answer. Try again.'); }
}

// Unit is usually printed; when it is not, chest/waist/hip magnitudes tell inches from centimetres.
export function guessUnit(rows, flat) {
  const values = rows.flatMap(r => ['chest', 'waist', 'hip'].flatMap(f => numbersIn(r[f] || ''))).sort((a, b) => a - b);
  if (!values.length) return null;
  const median = values[Math.floor(values.length / 2)] * (flat ? 2 : 1);
  return median < 70 ? 'in' : 'cm';
}

// Turn the model's rows into Fitcheck's chart format, reusing the tested parser for unit conversion.
export function toChart(result) {
  const rows = (result?.rows || []).filter(r => r.size && FIELDS.some(f => String(r[f] || '').trim()));
  if (!result?.found || !rows.length) return { chart: [], text: '', unit: null, basis: 'garment', flat: false, gender: result?.gender, category: result?.category, notes: result?.notes || '' };
  const keys = ['size', ...FIELDS.filter(f => rows.some(r => String(r[f] || '').trim()))];
  const text = [keys.map(k => k[0].toUpperCase() + k.slice(1)).join('\t'), ...rows.map(r => keys.map(k => String(r[k] || '').replace(/\s+/g, ' ').trim()).join('\t'))].join('\n');
  const stated = result.unit === 'unknown' ? null : result.unit;
  const unit = stated || guessUnit(rows, result.flat);
  const basis = result.basis === 'body' ? 'body' : 'garment';
  // Double laid-flat widths before unit conversion so rounding happens once. `text` stays as printed.
  const flatField = k => result.flat && basis === 'garment' && ['chest', 'waist', 'hip'].includes(k);
  const doubled = [text.split('\n')[0], ...rows.map(r => keys.map(k => flatField(k) && r[k] ? numbersIn(r[k]).map(n => n * 2).join('-') : String(r[k] || '').replace(/\s+/g, ' ').trim()).join('\t'))].join('\n');
  const chart = parseChart(doubled, unit || 'cm');
  return { chart, text, unit: stated, unitGuess: stated ? null : unit, basis, flat: !!result.flat, gender: result.gender, category: result.category, notes: result.notes || '' };
}

const hintText = ({ gender, category } = {}) => `The shopper selected: ${gender || 'any'} / ${category || 'any'} clothing.`;

export async function readChartImage({ data, mediaType }, hints = {}, client) {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mediaType)) throw new Error('Choose a PNG, JPG or WebP image.');
  const result = await extract([
    { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
    { type: 'text', text: `Read the size chart in this image. ${hintText(hints)}` }
  ], chartSchema, client);
  return toChart(result);
}

export async function readProductText(text, url, hints = {}, client) {
  const result = await extract([{ type: 'text', text: `Product page ${url}\n${hintText(hints)}\nExtract the product details and its size chart, if the page text contains one.\n<page>\n${text}\n</page>` }], productSchema, client);
  return { title: result.title, brand: result.brand, price: result.price, material: result.material, fit: result.fit, sizes: result.sizes, ...toChart(result.chart) };
}
