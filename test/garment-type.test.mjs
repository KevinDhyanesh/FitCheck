import test from 'node:test';
import assert from 'node:assert/strict';
import { garmentType, typeFromText, slugText } from '../public/garment-type.mjs';

test('product titles map to the right 3D piece', () => {
  const cases = {
    'Heavyweight Pullover Hoodie': 'hoodie',
    'Hooded Sweatshirt in Grey': 'hoodie',
    'Essentials Zip-Up Jacket': 'hoodie',
    'Crewneck Sweatshirt': 'sweatshirt',
    'Merino Wool Sweater': 'sweatshirt',
    'Oversized Graphic T-Shirt': 'tee',
    'Everyday cotton tee — example': 'tee',
    'Ribbed Tank Top': 'tee',
    'Oxford Button-Down Shirt': 'shirt',
    'Slim Fit Polo Shirt': 'shirt',
    'Relaxed Linen Shirt': 'shirt',
    'Straight Leg Jeans': 'trousers',
    'Fleece Sweatpants': 'trousers',
    'Cargo Shorts': 'trousers',
    'Tailored Wool Trousers': 'trousers',
  };
  for (const [title, type] of Object.entries(cases)) assert.equal(typeFromText(title), type, title);
});

test('unknown pieces and generic reference charts give no type', () => {
  assert.equal(typeFromText("Women's tops — general reference"), null);
  assert.equal(typeFromText('Floral Midi Dress'), null);
  assert.equal(typeFromText(''), null);
});

test('the link slug is used when the title is vague', () => {
  assert.equal(slugText('https://shop.example/products/heavyweight-zip-hoodie?variant=1'), 'products heavyweight zip hoodie');
  assert.equal(garmentType({ title: 'The Essential', url: 'https://shop.example/products/the-essential-crewneck-sweatshirt' }), 'sweatshirt');
  assert.equal(garmentType({ title: 'Product page' }, 'https://shop.example/en/men/jeans/501-original.html'), 'trousers');
});

test('the title wins over the slug and the description', () => {
  assert.equal(garmentType({ title: 'Boxy Tee', url: 'https://shop.example/products/hoodie-collab-tee', description: 'Pairs well with our jeans.' }), 'tee');
  assert.equal(garmentType({ title: 'Studio 01', description: 'A relaxed oxford shirt in organic cotton.' }), 'shirt');
});
