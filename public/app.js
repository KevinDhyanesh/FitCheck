import { parseChart } from '/extract.mjs';
import { scoreSizes, betweenSizes, missingMeasurements, cutNote, basisCheck, looksLikeBodyChart, garmentByShape } from '/fit.mjs';
import { requestApi } from '/api-client.mjs';
import { validPhotoRows, filterMismatch, guessUnit } from '/photo-table.mjs';
import { readChartImage, UNREADABLE_IMAGE } from '/ocr-engine.mjs';
const $ = s => document.querySelector(s);
// Chart columns are the garment's own measurements, not the shopper's inputs.
const chartNames = { chest: 'Chest', waist: 'Waist', hip: 'Hips', shoulder: 'Shoulders', length: 'Length', inseam: 'Inseam' };
const names = { height: 'Height', chest: 'Chest', waist: 'Waist', hip: 'Hips', shoulder: 'Shoulders', length: 'Desired top length', inseam: 'Desired inseam' };
let unit = 'cm', category = 'tops', chart = [], product = null;
let referenceCategory = null;
let gender = 'women';
let analyzedGender = null;
let analyzedCategory = null;
// Body ("to fit") and garment charts give different answers for the same numbers, so the shopper confirms which one this is.
let basisConfirmed = false;
let basisStated = false; // the chart's own words said what it measures
const basisHelp = 'Body: the body each size is made to fit (often “to fit”, or ranges like 86–91). Garment: the clothing itself, laid flat or measured all round.';
function setBasis(value, { confirmed = true, reason = '', stated = false } = {}) {
  basisConfirmed = confirmed && !!value; basisStated = stated;
  if (value) $('#basis').value = value;
  document.querySelectorAll('[data-basis]').forEach(button => {
    const on = basisConfirmed && button.dataset.basis === $('#basis').value;
    button.classList.toggle('active', on); button.setAttribute('aria-pressed', on);
  });
  $('#basis-choice').classList.toggle('needs-choice', !basisConfirmed);
  $('#basis-help').textContent = basisConfirmed ? `${reason || 'Change this if the chart says otherwise.'} ${basisHelp}` : `Pick one: it changes which size fits.${reason ? ' ' + reason : ''} ${basisHelp}`;
}
// No body chart starts its smallest size at a 115 cm chest or waist: that is a garment, whatever the chart's words say.
const smallestWidth = rows => Math.min(...rows.map(r => Number(String(r[category === 'bottoms' ? 'waist' : 'chest'] ?? '').match(/\d+(?:\.\d+)?/)?.[0])).filter(v => v > 0));
// A chart's own words decide when they can; otherwise suggest from its shape and ask.
function basisFromChart(cue, rows) {
  const shape = cue ? null : garmentByShape(readProfile(), rows, category);
  if (shape) setBasis(shape, { reason: 'Every size is at least 15 cm bigger than your body, so these are garment measurements.' });
  else if (cue) setBasis(cue, { stated: true, reason: cue === 'body' ? 'The chart says it lists body sizes.' : 'The chart says it measures the garment.' });
  else if (looksLikeBodyChart(rows)) setBasis(null, { confirmed: false, reason: 'Its sizes are ranges, which usually means body measurements.' });
  else setBasis(null, { confirmed: false });
}
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
$('#measurements').innerHTML = Object.entries(names).map(([key,label]) => `<label for="${key}">${label}<div class="input-wrap"><input id="${key}" name="${key}" type="number" min="1" max="300" step="0.1" placeholder="—"><span class="measurement-unit">cm</span></div></label>`).join('');
function readProfile() { return Object.fromEntries(Object.keys(names).map(key => [key, $(`#${key}`).value ? +(+$(`#${key}`).value * (unit === 'in' ? 2.54 : 1)).toFixed(2) : null])); }
const inUnit = cm => unit === 'in' ? +(cm / 2.54).toFixed(1) : +(+cm).toFixed(1);
const showRange = value => String(value).split('-').map(inUnit).join('–') + ' ' + unit;
function preference() { return $('input[name=preference]:checked').value; }
function invalidate() { $('#results').hidden = true; }
function notice(message, success = false) { $('#status').innerHTML = `<div class="notice ${success ? 'success' : ''}">${escape(message)}</div>`; }
async function api(route, data) {
  // OCR already runs here: keep parsing/scoring independent of the server lifetime.
  if (route === 'parse') return {chart: parseChart(data.text || '', data.unit)};
  if (route === 'check') return {results: scoreSizes(data.profile, data.chart, data)};
  return requestApi(route, data, fetch, route === 'import' ? 60000 : 20000);
}

// Remember units and filters between visits; measurements are only kept after Save.
function storeSettings() { try { localStorage.setItem('fitcheck-settings', JSON.stringify({ unit, gender, category })); } catch {} }
function store() {
  try { localStorage.setItem('fitcheck-profile', JSON.stringify({ profile: readProfile(), preference: preference() })); $('#save-note').textContent = '✓ Measurements saved on this browser.'; }
  catch { $('#save-note').textContent = 'Storage unavailable. You can still check your fit.'; }
}
try { const saved = JSON.parse(localStorage.getItem('fitcheck-profile')); if (saved?.profile) { for (const key of Object.keys(names)) $(`#${key}`).value = saved.profile[key] || ''; const radio = $(`input[name=preference][value="${['close','regular','relaxed','oversized'].includes(saved.preference) ? saved.preference : 'regular'}"]`); radio.checked = true; } } catch {}
$('#profile-form').addEventListener('submit', e => { e.preventDefault(); store(); });
$('#profile-form').addEventListener('input', invalidate);
$('#clear').addEventListener('click', () => { try { localStorage.removeItem('fitcheck-profile'); localStorage.removeItem('fitcheck-settings'); } catch {} $('#profile-form').reset(); $('#save-note').textContent = 'Your saved measurements have been cleared.'; invalidate(); });
$('#units').addEventListener('click', e => {
  const next = e.target.dataset.unit; if (!next || next === unit) return;
  const profile = readProfile(); unit = next;
  for (const key of Object.keys(names)) { $(`#${key}`).value = profile[key] ? +(profile[key] / (unit === 'in' ? 2.54 : 1)).toFixed(1) : ''; $(`#${key}`).max = unit === 'in' ? '118' : '300'; }
  document.querySelectorAll('.measurement-unit').forEach(el => el.textContent = unit);
  document.querySelectorAll('[data-unit]').forEach(el => { el.classList.toggle('active',el.dataset.unit === unit); el.setAttribute('aria-pressed',el.dataset.unit === unit); });  storeSettings();
});
$('#categories').addEventListener('click', e => { if (!e.target.dataset.category) return; category = e.target.dataset.category; if (analyzedCategory && analyzedCategory !== category) { chart = []; analyzedCategory = null; analyzedGender = null; photoExtractedText = null; preview(); notice('Clothing changed. Read the matching chart photo to continue.'); } if (referenceCategory && referenceCategory !== category) { chart = []; referenceCategory = null; product = null; showProduct(); preview(); notice('Category changed. Load the matching reference chart or paste a product chart.'); } document.querySelectorAll('[data-category]').forEach(el => { el.classList.toggle('active',el.dataset.category === category); el.setAttribute('aria-pressed',el.dataset.category === category); }); invalidate(); storeSettings(); });
$('#gender-filter').addEventListener('click', e => {
  if (!e.target.dataset.gender || gender === e.target.dataset.gender) return;
  gender = e.target.dataset.gender; $('#reference-range').value = gender;
  document.querySelectorAll('[data-gender]').forEach(button => {
    button.classList.toggle('active', button.dataset.gender === gender);
    button.setAttribute('aria-pressed', button.dataset.gender === gender);
  });
  if (analyzedGender || referenceCategory) { chart = []; analyzedGender = null; analyzedCategory = null; referenceCategory = null; photoExtractedText = null; preview(); }
  invalidate(); storeSettings(); notice('Gender changed. Read the matching chart photo to continue.');
});
function preview() {
  const keys = ['size','chest','shoulder','waist','hip','length','inseam'].filter(k => chart.some(r => r[k] != null));
  $('#chart-preview').innerHTML = chart.length ? `<div class="table-scroll"><table><caption class="sr-only">Size chart in centimetres</caption><thead><tr>${keys.map(k => `<th>${escape(k === 'size' ? 'Size' : chartNames[k])}${k === 'size' ? '' : ' (cm)'}</th>`).join('')}</tr></thead><tbody>${chart.map(r => `<tr>${keys.map(k => `<td>${escape(r[k] ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
  $('#calculate').hidden = !chart.length; $('#basis-choice').hidden = !chart.length; $('#empty').hidden = !!chart.length; invalidate();
}
function showProduct() {
  $('#product-summary').hidden = !product; if (!product) return;
  $('#brand').textContent = product.brand; $('#product-title').textContent = product.title;
  const facts = [product.price, product.material, product.fit, product.sizes?.length ? `Sizes: ${product.sizes.join(', ')}` : ''].filter(Boolean);
  $('#product-meta').textContent = facts.join(' · '); $('#product-meta').hidden = !facts.length;
  const image = /^https:\/\//.test(product.image || '') ? product.image : ''; $('#product-image').hidden = !image; if (image) $('#product-image').src = image;
  $('#source-link').hidden = !product.url; if (product.url) $('#source-link').href = product.url;
}
$('#import-form').addEventListener('submit', async e => {
  e.preventDefault(); const importJob = photoJob; $('#import').disabled = true; $('#import').textContent = 'Reading…'; notice('Looking for product details and a size table…');
  try {
    const imported = await api('import', {url:$('#url').value, gender, category});
    if (importJob !== photoJob) return; // A newer uploaded photo owns the workspace.
    // No table on the page: read the store's size-chart pictures on this device.
    if (!imported.chart?.length && imported.chartImages?.length) {
      for (const [i, src] of imported.chartImages.entries()) {
        try {
          notice(`Reading the store’s size-chart picture${imported.chartImages.length > 1 ? ` (${i + 1} of ${imported.chartImages.length})` : ''} on this device…`);
          const response = await fetch('/api/chart-image', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({url:src})});
          if (!response.ok) continue;
          const { rows, read, unitGuess } = await chartFromPicture(await response.blob());
          if (importJob !== photoJob) return;
          if (rows.length && !filterMismatch(read.info, gender, category)) {
            imported.chart = rows; imported.reader = 'picture'; imported.basis = read.info.basis ?? null; imported.unitGuess = unitGuess;
            if (read.info.flat && read.info.basis === 'garment') for (const row of rows) for (const field of ['chest','waist','hip']) if (row[field] != null) row[field] = String(row[field]).split('-').map(v => +(Number(v) * 2).toFixed(1)).join('-');
            break;
          }
        } catch {}
      }
    }
    if (importJob !== photoJob) return;
    if (!imported.chart?.length) {
      product = imported; showProduct();
      notice(imported.chartImages?.length
        ? 'Page read, but its size-chart picture could not be read. Screenshot the size guide and upload it below. Your existing chart is kept.'
        : 'No size chart on this page (some stores load it only when you open the size guide). Screenshot the size guide and upload it below. Your existing chart is kept.');
      return;
    }
    referenceCategory = null; product = imported; chart = imported.chart; analyzedGender = null; analyzedCategory = null; photoExtractedText = null; showProduct(); preview(); basisFromChart(imported.basis, chart); $('#chart-details').open = false;
    if (chart.length) {
      const keys = ['size','chest','shoulder','waist','hip','length','inseam'].filter(k => chart.some(r => r[k] != null));
      $('#chart-text').value = [keys.join(','), ...chart.map(r => keys.map(k => r[k] ?? '').join(','))].join('\n'); $('#chart-unit').value = 'cm';
      const source = imported.reader === 'picture' ? 'Chart read from the store’s size-chart picture on this device. Check the numbers below.' : imported.chartSource ? 'Chart loaded from the store’s size guide.' : 'Chart loaded.';
      const next = basisConfirmed ? 'Ready to compare.' : 'Choose what the chart measures, then compare.';
      notice(imported.unitGuess ? `${source} The picture did not state the unit; it looks like ${imported.unitGuess === 'in' ? 'inches' : 'centimetres'}. ${next}` : `${source} ${next}`, true);
      if (basisConfirmed && readProfile()[category === 'tops' ? 'chest' : 'waist']) $('#calculate').click();
    } else notice('Product details found, but no readable size table. Upload a photo of the brand size chart below.');
  } catch (err) { if (importJob === photoJob) notice(err.message); $('#chart-details').open = false; }
  finally { $('#import').disabled = false; $('#import').textContent = 'Read link ↗'; }
});
$('#apply-chart').addEventListener('click', async () => {
  try { referenceCategory = null; const parsed = await api('parse', {text:$('#chart-text').value, unit:$('#chart-unit').value}); chart = parsed.chart; preview(); setBasis($('#basis').value); if (!chart.length) throw new Error('No size rows found. Include a Size header and separate the columns with commas or tabs.'); $('#chart-details').open = false; notice('Chart ready. Compare sizes when you are ready.', true); }
  catch (err) { notice(err.message); }
});
$('#chart-text').addEventListener('input', () => { referenceCategory = null; chart = []; preview(); });
$('#chart-unit').addEventListener('change', () => { referenceCategory = null; chart = []; preview(); });
$('#basis').addEventListener('change', () => { setBasis($('#basis').value); invalidate(); });
$('#basis-choice').addEventListener('click', e => { const value = e.target.closest('[data-basis]')?.dataset.basis; if (!value) return; setBasis(value); invalidate(); if (!$('#status .notice:not(.success)')) $('#status').textContent = ''; });
$('#reference-range').addEventListener('change', () => { if (referenceCategory) { chart = []; referenceCategory = null; product = null; showProduct(); preview(); notice('Reference selection changed. Click Use reference chart to load it.'); } });
$('#calculate').addEventListener('click', async () => {
  const profile = readProfile();
  if (!$('#profile-form').reportValidity()) return;
  // Sizes far bigger than any body are the garment's own measurements: switch rather than fail every size.
  let switched = false;
  if ($('#basis').value === 'body' || !basisConfirmed) {
    if (!referenceCategory && garmentByShape(profile, chart, category) && (!basisStated || smallestWidth(chart) >= 115)) { setBasis('garment', { reason: 'Switched: every size is at least 15 cm bigger than your body, so these are garment measurements.' }); switched = true; }
  }
  if (!basisConfirmed) { notice('Choose what this chart measures: body measurements or the garment itself.'); $('#basis-choice').scrollIntoView({block:'center'}); $('#basis-choice button').focus(); return; }
  if (!(category === 'tops' ? profile.chest : profile.waist)) { notice(`Add your ${category === 'tops' ? 'chest' : 'waist'} measurement first.`); $(`#${category === 'tops' ? 'chest' : 'waist'}`).focus(); return; }
  $('#calculate').disabled = true;
  try {
    const { results } = await api('check', {profile,chart,category,basis:$('#basis').value,preference:preference()});
    const usable = results.filter(r => r.score !== null); if (!usable.length) throw new Error('The chart and your measurements have no matching fields. Add the relevant measurements first.');
    const best = usable[0], recommended = best.score >= 75, fair = !recommended && best.score >= 55;
    const switchTo = referenceCategory ? null : basisCheck(profile, chart, {category, basis:$('#basis').value, preference:preference()});
    const between = betweenSizes(results, chart), missing = missingMeasurements(profile, chart), cut = recommended || switchTo ? null : cutNote(results, category);
    // One message per result: the eyebrow, the headline and the sentence under it always agree with the score's label.
    const worst = [...best.details].sort((x, y) => x.score - y.score)[0];
    const where = d => `${d.note.toLowerCase()} at the ${names[d.field].toLowerCase().replace(/^desired /, '')}`;
    const summary = recommended ? 'Best match among the sizes in this chart.'
      : fair ? `Size ${escape(best.size)} is the closest. Expect it to be ${escape(where(worst))}.`
      : `No size in this chart fits well. ${escape(best.size)} is the closest, but it is ${escape(where(worst))}.`;
    const confidence = referenceCategory ? 'Low confidence — general reference only' : switchTo ? 'Low confidence — check what the chart measures' : best.score < 55 ? 'Low confidence — check the chart type and how you like it to fit' : `${escape(best.confidence)} confidence`;
    // An oversized cut scored for a closer fit fails every size by design: offer the oversized reading instead.
    const oversizedPiece = preference() !== 'oversized' && (cut === 'oversized' || (/oversi[sz]ed/i.test(product?.title || '') && !recommended));
    const oversizedBest = oversizedPiece ? scoreSizes(profile, chart, {category, basis:$('#basis').value, preference:'oversized'}).find(r => r.score !== null) : null;
    $('#results').innerHTML = `<div class="recommend"><div class="score-hero"><p class="eyebrow">YOUR FIT SCORE</p><div class="score-value">${best.score}<span>/100</span></div><p class="score-rating">${escape(best.label)}</p></div><div class="recommend-copy"><p class="eyebrow">${recommended ? 'YOUR CLOSEST MATCH' : fair ? 'CLOSEST MATCH' : 'NO GOOD MATCH'}</p><h3>Size ${escape(best.size)} <span style="font-size:13px;font-weight:500">${escape(best.label)}</span></h3><p>${summary}<br>${confidence}</p>${switchTo ? `<p class="between basis-switch">This looks like a ${switchTo.basis === 'body' ? 'body-size' : 'garment'} chart: read that way, ${escape(switchTo.size)} scores ${switchTo.score}/100. <button type="button" class="secondary" data-switch-basis="${switchTo.basis}">Switch to ${switchTo.basis === 'body' ? 'body measurements' : 'garment measurements'}</button></p>` : ''}${switched ? `<p class="between">This chart was set to body measurements, but every size is at least 15 cm bigger than your ${category === 'bottoms' ? 'waist' : 'chest'}, so it lists the garment itself. Switched to garment measurements.</p>` : ''}${oversizedBest ? `<p class="between basis-switch">This piece is cut oversized, so every size is roomier than the ${escape(preference())} fit you chose. Scored for the oversized look it is made for, ${escape(oversizedBest.size)} gets ${oversizedBest.score}/100. <button type="button" class="secondary" data-preference="oversized">Score it as oversized</button></p>` : ''}${cut && !oversizedBest ? `<p class="between">${cut === 'oversized' ? `Every size in this chart is cut roomier than your ${category === 'bottoms' ? 'waist' : 'chest'} needs, so it is probably an oversized style. ${escape(best.size)} is the closest; pick it if you like a loose fit.` : `Every size in this chart is cut smaller than your ${category === 'bottoms' ? 'waist' : 'chest'} needs. ${escape(best.size)} is the closest, but it may feel tight.`}</p>` : ''}${between ? `<p class="between">You’re between ${escape(between.smaller)} and ${escape(between.larger)}. ${preference() === 'relaxed' ? `For the relaxed fit you prefer, go with ${escape(between.larger)}.` : preference() === 'close' ? `For the close fit you prefer, go with ${escape(between.smaller)}.` : preference() === 'oversized' ? `Both give an oversized look: ${escape(between.smaller)} as the brand intends it, ${escape(between.larger)} for even more room.` : `Choose ${escape(between.larger)} for more room or ${escape(between.smaller)} for a closer fit.`}</p>` : ''}${missing.length ? `<p class="help">Add your ${escape(missing.map(f => names[f].toLowerCase()).join(', '))} to sharpen this estimate.</p>` : ''}</div></div><details class="fit-details"><summary>View fit details <span>+</span></summary><div class="breakdown"><h3>Your size breakdown</h3>${results.map(r => `<div class="size-result"><div class="size-line"><span class="size-label">${escape(r.size)}</span><span class="rating">${escape(r.label)}</span><span class="score-text">${r.score === null ? '—' : `${r.score}/100`}</span></div><div class="bar"><span style="width:${r.score ?? 0}%"></span></div><div class="dimension-list">${r.details.map(d => `<span class="${d.score < 90 ? 'warning' : ''}">${escape(names[d.field])}: ${escape(d.note)} <small>(you ${escape(showRange(d.body))} · chart ${escape(showRange(d.chart))})</small></span>`).join('')}</div></div>`).join('')}</div><p class="disclaimer">This is a rule-based estimate, not a probability or a guarantee. Scores compare chart measurements with your body and general fit allowances. Height alone cannot predict garment length. Stretch, tailoring, oversized cuts and personal preference may change the result. Missing measurements reduce confidence.</p></details>`;
    $('#results').hidden = false; $('#results').focus({preventScroll:true}); $('#results').scrollIntoView({behavior:'auto',block:'start'}); store(); notice(referenceCategory ? 'Estimate ready. Based on general sizing.' : 'Your comparison is ready.',true);
  } catch (err) { notice(err.message); } finally { $('#calculate').disabled = false; }
});
$('#results').addEventListener('click', e => {
  const basis = e.target.closest('[data-switch-basis]')?.dataset.switchBasis, fit = e.target.closest('[data-preference]')?.dataset.preference;
  if (basis) setBasis(basis);
  else if (fit) $(`input[name=preference][value="${fit}"]`).checked = true;
  else return;
  $('#calculate').click();
});
$('#demo').addEventListener('click', () => {
  referenceCategory = null;
  product = {title:'Everyday cotton tee — example',brand:'FITCHECK SAMPLE · NOT A LIVE PRODUCT',url:null}; showProduct();
  $('#chart-text').value = 'Size,Chest,Shoulder,Length\nS,100,43,68\nM,106,45,71\nL,112,47,74\nXL,118,49,77';
  $('#chart-unit').value = 'cm'; chart = [{size:'S',chest:100,shoulder:43,length:68},{size:'M',chest:106,shoulder:45,length:71},{size:'L',chest:112,shoulder:47,length:74},{size:'XL',chest:118,shoulder:49,length:77}];
  category = 'tops'; document.querySelector('[data-category=tops]').click(); $('#chart-details').open = false; preview(); setBasis('garment'); notice('Example chart loaded. Add your measurements, then compare sizes. Your measurements have not been changed.',true);
});

// Transcribed inch values from the user-provided general sizing image.
// Convert with 2.54 rather than copying its rounded/inconsistent cm columns.
const referenceSizes = ['XS','S','M','L','XL','XXL','XXXL'];
const referenceInches = {
  women: {
    tops: { chest:[32,34,36,38,40,42,44], waist:[26,28,30,32,34,36,38], hip:[35,37,39,41,43,45,47] },
    bottoms: { waist:[26,28,30,32,34,36], hip:[35,37,39,41,43,45], inseam:[28,30,30,32,32,32] }
  },
  men: {
    tops: { chest:[36,38,40,42,44,46,48], waist:[31,33,35,37,39,41,43], shoulder:[16.5,17,17.5,18,18.5,19,19.5] },
    bottoms: { waist:[30,32,34,36,38], hip:[38,40,42,44,46], inseam:[30,31,32,32,32] }
  }
};
$('#load-reference').addEventListener('click', () => {
  const range = $('#reference-range').value;
  const values = referenceInches[range][category];
  chart = values.waist.map((_, i) => Object.fromEntries([
    ['size', referenceSizes[i + (range === 'men' && category === 'bottoms' ? 1 : 0)]],
    ...Object.entries(values).map(([key, measurements]) => [key, +(measurements[i] * 2.54).toFixed(2)])
  ]));
  referenceCategory = category;
  product = { title: `${range === 'women' ? "Women's" : "Men's"} ${category} — general reference`, brand:'USER-SUPPLIED CHART · NOT PRODUCT-SPECIFIC', url:null };
  const keys = ['size', ...Object.keys(values)];
  $('#chart-text').value = [keys.join(','), ...chart.map(row => keys.map(key => row[key]).join(','))].join('\n');
  $('#chart-unit').value = 'cm';
  showProduct(); preview(); setBasis('body', { reason: 'General sizing charts list body sizes.' }); $('#chart-details').open = false;
  notice('General sizing selected. Product-specific sizing may differ.');
});


let photoPreviewUrl = null;
let photoJob = 0;
let photoExtractedText = null;
let pendingPhotoChart = null;
function clearChartPhoto(clearInput = true) {
  photoJob++;
  pendingPhotoChart = null; $('#photo-unit-choice').hidden = true;
  if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
  photoPreviewUrl = null;
  $('#chart-photo-preview').hidden = true;
  $('#chart-photo-preview').removeAttribute('src');
  if (clearInput) $('#chart-photo').value = '';
  $('#chart-photo').disabled = false;
  $('#read-chart-photo').disabled = false;
  $('#read-chart-photo').textContent = 'Read chart';
  $('#remove-chart-photo').hidden = true;
  $('#photo-status').textContent = '';
  if (photoExtractedText !== null && $('#chart-text').value === photoExtractedText) {
    $('#chart-text').value = ''; chart = []; preview(); $('#status').textContent = '';
  }
  photoExtractedText = null;
}
$('#remove-chart-photo').addEventListener('click', () => {
  clearChartPhoto(); $('#photo-status').textContent = 'Photo removed. Choose another whenever you are ready.';
  $('#chart-photo').focus();
});
function selectedChartPhoto() {
  const file = $('#chart-photo').files[0];
  if (!file) throw new Error('Choose a size-chart photo first.');
  if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG or WebP image.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose an image smaller than 10 MB.');
  return file;
}
$('#chart-photo').addEventListener('change', async () => {
  clearChartPhoto(false);
  $('#remove-chart-photo').hidden = !$('#chart-photo').files.length;
  try {
    const file = selectedChartPhoto();
    // A renamed or damaged file passes the type check; say so now rather than after a slow read.
    const job = photoJob;
    try { (await createImageBitmap(file)).close(); } catch { if (job === photoJob) { $('#photo-status').textContent = UNREADABLE_IMAGE; $('#read-chart-photo').disabled = true; } return; }
    if (job !== photoJob) return;
    photoPreviewUrl = URL.createObjectURL(file);
    $('#chart-photo-preview').src = photoPreviewUrl;
    $('#chart-photo-preview').hidden = false;
    $('#photo-status').textContent = 'Photo ready. Click Read chart.';
  } catch (err) { $('#photo-status').textContent = err.message; }
});
// Read a size-chart picture on this device and turn it into chart rows. Shared by uploads and product links.
async function chartFromPicture(picture, onStatus) {
  const read = await readChartImage(picture, onStatus);
  if (!read.text) return { rows: [], read, unitGuess: null };
  let { chart: rows } = await api('parse', { text: read.text, unit: read.info.unit || 'cm' });
  const unitGuess = read.info.unit ? null : guessUnit(rows);
  if (unitGuess === 'in') ({ chart: rows } = await api('parse', { text: read.text, unit: 'in' }));
  return { rows: validPhotoRows(rows), read, unitGuess };
}
$('#chart-photo-form').addEventListener('submit', async e => {
  e.preventDefault();
  const job = ++photoJob;
  const photoGender = gender, photoCategory = category;
  pendingPhotoChart = null; $('#photo-unit-choice').hidden = true;
  const button = $('#read-chart-photo');
  try {
    const file = selectedChartPhoto();
    button.disabled = true; $('#chart-photo').disabled = true;
    button.textContent = 'Reading…';
    const { rows, read, unitGuess } = await chartFromPicture(file, message => { if (job === photoJob) $('#photo-status').textContent = message; });
    if (job !== photoJob) return;
    if (gender !== photoGender || category !== photoCategory) throw new Error('Filters changed. Read the chart again with your current selection.');
    const mismatch = filterMismatch(read.info, photoGender, photoCategory);
    if (mismatch) throw new Error(mismatch);
    if (!rows.length) {
      $('#photo-status').textContent = 'No size table with measurements was found in this picture. Try a closer screenshot of just the table.';
      notice('No readable size table found. Your current chart has not been changed.');
      return;
    }
    if (!read.info.unit) {
      pendingPhotoChart = {text: read.text, info: read.info, chartGender: photoGender, chartCategory: photoCategory, job};
      $('#photo-unit-choice').hidden = false;
      $('#photo-status').textContent = `Chart found. Confirm the unit to continue${unitGuess ? ` (the values look like ${unitGuess === 'in' ? 'inches' : 'centimetres'})` : ''}.`;
      $('#status').textContent = '';
      return;
    }
    applyPhotoChart(rows, read.info, read.text, photoGender, photoCategory);
  } catch (err) { if (job === photoJob) $('#photo-status').textContent = err.message || 'Could not read this photo. Try another image.'; }
  finally {
    if (job === photoJob) { button.disabled = false; $('#chart-photo').disabled = false; button.textContent = 'Read chart'; }
  }
});

function applyPhotoChart(rows, info, text, chartGender, chartCategory) {
  referenceCategory = null; chart = rows;
    if (info.flat && info.basis === 'garment') for (const row of chart) for (const field of ['chest','waist','hip']) {
      if (row[field] != null) row[field] = String(row[field]).split('-').map(value => +(Number(value) * 2).toFixed(2)).join('-');
    }
    analyzedGender = chartGender; analyzedCategory = chartCategory;
    $('#chart-unit').value = info.unit;
    $('#chart-text').value = text; photoExtractedText = text;
    preview(); basisFromChart(info.basis, chart);
    $('#photo-status').textContent = 'Chart ready. Fit results are estimates.';
    notice(basisConfirmed ? 'Chart analyzed. Ready to compare.' : 'Chart analyzed. Choose what it measures, then compare.', true);
    if (basisConfirmed && readProfile()[category === 'tops' ? 'chest' : 'waist']) $('#calculate').click();
}

$('#photo-unit-choice').addEventListener('click', async e => {
  const chosenUnit = e.target.dataset.photoUnit;
  const pending = pendingPhotoChart;
  if (!['in','cm'].includes(chosenUnit) || !pending) return;
  if (pending.chartGender !== gender || pending.chartCategory !== category || pending.job !== photoJob) {
    pendingPhotoChart = null; $('#photo-unit-choice').hidden = true;
    $('#photo-status').textContent = 'Your selection changed. Read the photo again.'; return;
  }
  const buttons = [...document.querySelectorAll('[data-photo-unit]')];
  buttons.forEach(button => button.disabled = true);
  try {
    const {chart: rows} = await api('parse', {text:pending.text, unit:chosenUnit});
    if (pendingPhotoChart !== pending || pending.job !== photoJob) return;
    if (!rows.length) throw new Error('The numbers could not be read. Try a closer photo of the table.');
    if (pending.chartGender !== gender || pending.chartCategory !== category) throw new Error('Your selection changed. Read the photo again.');
    pendingPhotoChart = null; $('#photo-unit-choice').hidden = true;
    applyPhotoChart(rows, {...pending.info, unit:chosenUnit}, pending.text, pending.chartGender, pending.chartCategory);
  } catch (err) { if (pending.job === photoJob) $('#photo-status').textContent = err.message; }
  finally { buttons.forEach(button => button.disabled = false); }
});

// Studio interactions stay independent of chart parsing and scoring.
const garment = document.querySelector('#garment-object');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let garmentTurn = -12;
function turnGarment(delta) { garmentTurn = Math.max(-50, Math.min(50, garmentTurn + delta)); garment.style.setProperty('--turn', `${garmentTurn}deg`); }
$('#rotate-left').addEventListener('click', () => turnGarment(-15));
$('#rotate-right').addEventListener('click', () => turnGarment(15));
$('#reset-garment').addEventListener('click', () => { garmentTurn = 0; turnGarment(0); });
garment.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || reducedMotion.matches) return; const rect = garment.getBoundingClientRect(); garment.style.setProperty('--turn', `${garmentTurn + (e.clientX-rect.left-rect.width/2)/rect.width*14}deg`); });
garment.addEventListener('pointerleave', () => turnGarment(0));
$('#profile-form').addEventListener('focusin', e => { const field=e.target.id; document.querySelectorAll('[data-guide]').forEach(g=>g.classList.toggle('active',g.dataset.guide===field)); $('#guide-caption').textContent = names[field] ? `${names[field].toUpperCase()} / MEASURE YOURSELF, NOT THE ILLUSTRATION` : 'FOCUS A MEASUREMENT TO SEE ITS GUIDE'; });
$('#profile-form').addEventListener('focusout', () => { document.querySelectorAll('[data-guide]').forEach(g=>g.classList.remove('active')); $('#guide-caption').textContent = 'FOCUS A MEASUREMENT TO SEE ITS GUIDE'; });
$('#categories').addEventListener('click', () => { $('#required-note').textContent = category==='tops' ? 'Chest is required for tops. Everything else refines the estimate.' : 'Waist is required for bottoms. Everything else refines the estimate.'; });
const dropZone=$('#chart-photo-form');
for(const event of ['dragenter','dragover']) dropZone.addEventListener(event,e=>{e.preventDefault();if(!$('#chart-photo').disabled)dropZone.classList.add('dragging');});
dropZone.addEventListener('dragleave',e=>{if(!dropZone.contains(e.relatedTarget))dropZone.classList.remove('dragging');});
dropZone.addEventListener('drop',e=>{e.preventDefault();dropZone.classList.remove('dragging');if($('#chart-photo').disabled)return;const files=e.dataTransfer.files;if(files.length!==1){$('#photo-status').textContent='Please drop one size-chart image at a time.';return;}$('#chart-photo').files=files;$('#chart-photo').dispatchEvent(new Event('change',{bubbles:true}));});
document.addEventListener('visibilitychange',()=>document.body.classList.toggle('page-hidden',document.hidden));
new IntersectionObserver(entries=>{for(const entry of entries)entry.target.style.animationPlayState=entry.isIntersecting?'running':'paused';}).observe($('.scan-loader span'));
// Restore the shopper's last units and filters once every handler is in place.
try {
  const settings = JSON.parse(localStorage.getItem('fitcheck-settings')) || {};
  if (settings.unit === 'in') document.querySelector('[data-unit="in"]').click();
  if (settings.category === 'bottoms') document.querySelector('[data-category="bottoms"]').click();
  if (settings.gender === 'men') { document.querySelector('[data-gender="men"]').click(); $('#status').textContent = ''; }
} catch {}
