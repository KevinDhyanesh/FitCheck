// On-device OCR helpers: rebuild a size table from Tesseract words and validate it.
// Kept free of page state so they can be tested directly.
export function detectPhotoChart(text, selectedGender, selectedCategory) {
  const cm = /\bcm\b|centimet(?:er|re)s?/i.test(text);
  const inches = /\binch(?:es)?\b|\(\s*in\s*\)|\bmeasurements?\s+(?:are\s+)?in\s+in\b/i.test(text);

  const women = /\bwomen(?:['’]s)?\b|\bfemale\b/i.test(text);
  const men = /\bmen(?:['’]s)?\b|\bmale\b/i.test(text);
  // Only reject a clear mismatch: unisex charts and page navigation often mention both.
  if ((women && !men && selectedGender === 'men') || (men && !women && selectedGender === 'women')) throw new Error('This chart does not match the selected gender. Change the filter or photo.');
  const tops = /\b(tops?|shirts?|hoodies?|tees?|t-shirts?)\b/i.test(text);
  const bottoms = /\b(bottoms?|pants?|jeans?|trousers?)\b/i.test(text);
  if ((tops && !bottoms && selectedCategory === 'bottoms') || (bottoms && !tops && selectedCategory === 'tops')) throw new Error('Choose a photo matching your Tops or Bottoms filter.');
  return {unit: cm === inches ? null : cm ? 'cm' : 'in', basis: /\bbody\s+(?:size|measurements?)|\bto\s+fit\b/i.test(text) ? 'body' : 'garment', flat: /\bflat\b|\bpit[ -]to[ -]pit\b|\bhalf[ -](?:chest|waist|hip)\b/i.test(text)};
}
// Rebuild table rows from word positions, even when OCR emits one word per line.
export function photoTableFromWords(words) {
  const clean = value => value.toUpperCase().replace(/[^A-Z0-9.]/g, '');
  const usable = (words || []).filter(w => w.bbox && w.text.trim());
  const sizeHeader = usable.find(w => /^(SIZE|SIZES)$/.test(clean(w.text)));
  if (!sizeHeader) return '';
  const height = Math.max(1, sizeHeader.bbox.y1-sizeHeader.bbox.y0);
  const centerY = w => (w.bbox.y0+w.bbox.y1)/2;
  const centerX = w => (w.bbox.x0+w.bbox.x1)/2;
  const headers = usable.filter(w => Math.abs(centerY(w)-centerY(sizeHeader)) < height*1.2)
    .sort((a,b) => centerX(a)-centerX(b));
  const headerName = w => {
    const t=clean(w.text);
    return /^(SIZE|SIZES)$/.test(t) ? 'Size' : /^(CHEST|BUST)$/.test(t) ? 'Chest' : /^(LENGTH|LENGHT)$/.test(t) ? 'Length' : /^(SHOULDER|SHOULDERS)$/.test(t) ? 'Shoulder' : /^(WAIST|HIP|HIPS|INSEAM)$/.test(t) ? t : 'Ignored';
  };
  if (!headers.some(w => headerName(w) === 'Chest' || headerName(w) === 'WAIST')) return '';
  const rows = [];
  const sizes = usable.filter(w => w.bbox.y0 > sizeHeader.bbox.y1 && /^(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|[2-5]XL|\d{1,3})$/.test(clean(w.text)) && Math.abs(centerX(w)-centerX(sizeHeader)) < height*3);
  for (const size of sizes.sort((a,b) => centerY(a)-centerY(b))) {
    const parts = headers.map(() => []);
    const rowWords = usable.filter(w => Math.abs(centerY(w)-centerY(size)) < height*.85).sort((a,b) => centerX(a)-centerX(b));
    for (const w of rowWords) {
      let index=0;
      headers.forEach((h,i) => { if (Math.abs(centerX(w)-centerX(h)) < Math.abs(centerX(w)-centerX(headers[index]))) index=i; });
      parts[index].push(headerName(headers[index]) === 'Size' ? clean(w.text) : w.text.trim().replace(/,/g,'.'));
    }
    // Ranges such as "81 - 86" arrive as several words; join them back into one cell.
    const cells = parts.map((p,i) => headerName(headers[i]) === 'Size' ? (p.length === 1 ? p[0] : p.length ? 'INVALID' : '') : p.join(' ').replace(/\s*[-–—~]\s*/g,'-'));
    if (cells.every((c,i) => headerName(headers[i]) === 'Ignored' || (headerName(headers[i]) === 'Size' ? !!c && c !== 'INVALID' : /^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?$/.test(c)))) rows.push(cells.join(','));
  }
  return rows.length ? [headers.map(headerName).join(','), ...rows].join('\n') : '';
}
export async function rereadSizeColumn(worker, image, words) {
  const header = (words || []).find(w => /^sizes?$/i.test(w.text.trim()));
  const nextHeader = header && words.filter(w => w.bbox.x0 > header.bbox.x1 && Math.abs(w.bbox.y0-header.bbox.y0) < (header.bbox.y1-header.bbox.y0)*2).sort((a,b)=>a.bbox.x0-b.bbox.x0)[0];
  if (!header || !nextHeader) return words;
  const left = Math.max(0, header.bbox.x0 - (header.bbox.x1-header.bbox.x0));
  const right = Math.floor((header.bbox.x1+nextHeader.bbox.x0)/2);
  const top = header.bbox.y1 + 2;
  const crop = document.createElement('canvas');
  crop.width=right-left+40; crop.height=image.height-top+40;
  if (crop.height<=40 || crop.width<=40) return words;
  const ctx=crop.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,crop.width,crop.height);
  ctx.drawImage(image,left,top,right-left,image.height-top,20,20,right-left,image.height-top);
  await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:'XSML2345'});
  const {data} = await worker.recognize(crop);
  await worker.setParameters({tessedit_char_whitelist:''});
  const recovered=(data.words || []).filter(w=>/^(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|[2-5]XL)$/.test(w.text.trim())).map(w=>({...w,bbox:{x0:w.bbox.x0+left-20,x1:w.bbox.x1+left-20,y0:w.bbox.y0+top-20,y1:w.bbox.y1+top-20}}));
  if (!recovered.length) return words;
  return [...words.filter(w=>!(w.bbox.x0<right && w.bbox.y0>header.bbox.y1)), ...recovered];
}
export async function rereadNumericCells(worker, image, words) {
  const header=words.find(w=>/^size$/i.test(w.text));
  if (!header) return words;
  const h=header.bbox.y1-header.bbox.y0;
  const headers=words.filter(w=>Math.abs(w.bbox.y0-header.bbox.y0)<h && /^(size|chest|bust|waist|hips?|length|shoulder|inseam|sleeve)$/i.test(w.text)).sort((a,b)=>a.bbox.x0-b.bbox.x0);
  if (headers.length<2) return words;
  const result=[...words];
  await worker.setParameters({tessedit_pageseg_mode:'13',tessedit_char_whitelist:'0123456789.-',classify_bln_numeric_mode:'1'});
  // Preserve valid whole-table readings; isolate only cells containing non-numeric glyphs.
  for (const word of words.filter(w=>w.bbox.y0>header.bbox.y1 && w.bbox.x0>headers[1].bbox.x0-30 && !/^\d+(?:\.\d+)?$/.test(w.text))) {
    const pad=16;
    const crop=document.createElement('canvas');crop.width=word.bbox.x1-word.bbox.x0+pad*2;crop.height=word.bbox.y1-word.bbox.y0+pad*2;
    const ctx=crop.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,crop.width,crop.height);
    ctx.drawImage(image,word.bbox.x0-3,word.bbox.y0-3,word.bbox.x1-word.bbox.x0+6,word.bbox.y1-word.bbox.y0+6,pad-3,pad-3,word.bbox.x1-word.bbox.x0+6,word.bbox.y1-word.bbox.y0+6);
    await worker.setParameters({tessedit_pageseg_mode:'13'});
    let {data}=await worker.recognize(crop);
    if (!/^\d+(?:\.\d+)?$/.test(data.text.trim())) {
      await worker.setParameters({tessedit_pageseg_mode:'7'});
      ({data}=await worker.recognize(crop));
    }
    const value=data.text.trim();
    if (/^\d+(?:\.\d+)?$/.test(value) && !/^\d+(?:\.\d+)?$/.test(word.text)) result[result.indexOf(word)]={...word,text:value};
  }
  await worker.setParameters({tessedit_char_whitelist:'',classify_bln_numeric_mode:'0'});
  return result;
}
export function completePhotoSizes(rows, observed) {
  const order=['XXXS','XXS','XS','S','M','L','XL','XXL','XXXL'];
  const sizes=rows.map(row=>row.size.toUpperCase());
  if ([...observed].some(size=>!sizes.includes(size))) return false;
  const indexes=sizes.map(size=>order.indexOf(size)).filter(i=>i>=0).sort((a,b)=>a-b);
  return rows.length>=2 && indexes.every((n,i)=>!i || n-indexes[i-1]<=1);
}
export function validPhotoRows(rows) {
  const seen = new Set();
  return rows.filter(row => {
    if (!/^(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|[2-5]XL|\d{1,3})$/i.test(row.size) || seen.has(row.size)) return false;
    const values=Object.entries(row).filter(([key]) => key !== 'size');
    if (!values.length || !values.every(([,value]) => /^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?$/.test(String(value)) && String(value).split('-').every(n => +n > 0 && +n <= 300))) return false;
    seen.add(row.size); return true;
  });
}
export function normalizePhotoTable(text) {
  return text.split(/\r?\n/).map(line => line.trim()
    .replace(/\b(chest|body|sleeve|shoulder)\s+(width|length)\b/gi, '$1_$2')
    .replace(/\s+\((cm|in|inches)\)/gi, '($1)')
    .replace(/\s*[|]\s*/g, ',').replace(/\s+/g, ',')).join('\n');
}
