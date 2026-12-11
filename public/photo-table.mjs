// Checks on a chart read from a picture, kept free of page state so they can be tested directly.

// Drop rows the reader could not make sense of: unknown size labels, duplicates or impossible values.
export function validPhotoRows(rows) {
  const seen = new Set();
  return rows.filter(row => {
    if (!/^(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|[2-6]XL|[1-6]X|\d{1,3}|[A-Z]{1,3}\s?\d{1,3})$/i.test(row.size) || seen.has(row.size)) return false;
    const values = Object.entries(row).filter(([key]) => key !== 'size');
    if (!values.length || !values.every(([, value]) => /^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?$/.test(String(value)) && String(value).split('-').every(n => +n > 0 && +n <= 300))) return false;
    seen.add(row.size); return true;
  });
}

// Only refuse a clear mismatch: unisex charts and page navigation often mention both.
export function filterMismatch(info, selectedGender, selectedCategory) {
  if (info.gender && selectedGender && info.gender !== selectedGender) return `This looks like a ${info.gender}'s chart. Change the Gender filter or the picture.`;
  if (info.category && selectedCategory && info.category !== selectedCategory) return `This looks like a chart for ${info.category}. Change the Clothing filter or the picture.`;
  return null;
}

// When a picture does not say its unit, chest / waist / hip magnitudes tell inches from centimetres.
export function guessUnit(rows) {
  const values = rows.flatMap(r => ['chest', 'waist', 'hip'].flatMap(f => String(r[f] ?? '').split('-').map(Number).filter(n => n > 0))).sort((a, b) => a - b);
  if (!values.length) return null;
  return values[Math.floor(values.length / 2)] < 70 ? 'in' : 'cm';
}
