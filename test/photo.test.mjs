import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validPhotoRows, filterMismatch, guessUnit} from '../public/photo-table.mjs';

test('rows with unreadable sizes or values are dropped, real ones kept', () => {
  assert.deepEqual(validPhotoRows([{size:'M',chest:'100'},{size:'1l',chest:'90'},{size:'L',chest:'0'},{size:'M',chest:'104'},{size:'UK 10',chest:'87'}]),
    [{size:'M',chest:'100'},{size:'UK 10',chest:'87'}]);
});
test('only a clear gender or clothing mismatch is refused', () => {
  assert.equal(filterMismatch({gender:null,category:null},'men','tops'), null);
  assert.match(filterMismatch({gender:'women'},'men','tops'), /women's chart/);
  assert.match(filterMismatch({category:'bottoms'},'men','tops'), /bottoms/);
});
test('an unstated unit is guessed from chest, waist and hip values', () => {
  assert.equal(guessUnit([{size:'M',chest:'38-40'}]), 'in');
  assert.equal(guessUnit([{size:'M',chest:'97-102'}]), 'cm');
  assert.equal(guessUnit([{size:'M',length:'70'}]), null);
});
