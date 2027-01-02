import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { carTexts, needed, json, root } from './texts.js';
import { msg, t, reading, use, choose, load, Failure, add } from '../lang.js';

const languages = Object.keys(json('lang/index.json')).filter((l) => l !== 'en');
// Values and page markup, which a translation must keep.
const fixed = (text) => (text.match(/\{\w+\}|<[^>]+>/g) || []).sort();

test('every language has every text, with its values and markup, and nothing more', () => {
  for (const language of languages) {
    for (const { file, texts } of needed(language)) {
      const have = json(file);
      assert.deepEqual(Object.keys(have).sort(), [...texts].sort(), `${file}: run "node test/texts.js ${language}" to see what is missing`);
      for (const [english, own] of Object.entries(have)) {
        assert.ok(own.trim(), `${file}: "${english}" is empty`);
        assert.deepEqual(fixed(own), fixed(english), `${file}: "${own}"`);
      }
    }
  }
});

test('texts that occur in two files are translated the same way', () => {
  for (const language of languages) {
    const all = {};
    for (const { file } of needed(language)) {
      for (const [english, own] of Object.entries(json(file))) assert.equal(all[english] ||= own, own, `${file}: "${english}"`);
    }
  }
});

test('a message is English as text and when saved, and translated when shown', () => {
  const module = msg('Waiting for {module} ({s} s)', { module: 'Airbag', s: 5 });
  const error = new Failure('Lost {module}', { module: 'Airbag' });
  try {
    use('fr', { 'Waiting for {module} ({s} s)': 'Attente : {module} ({s} s)', Airbag: 'Coussins', 'Lost {module}': 'Perdu : {module}' });
    assert.equal(t(module), 'Attente : Coussins (5 s)');
    assert.equal(`${module} ${JSON.stringify({ module })}`, 'Waiting for Airbag (5 s) {"module":"Waiting for Airbag (5 s)"}');
    assert.deepEqual([error.message, t(error.said)], ['Lost Airbag', 'Perdu : Coussins']);
    assert.deepEqual([t('Not known'), t('constructor'), t('')], ['Not known', 'constructor', '']);
    assert.deepEqual([reading('12.6 V'), reading('-40 °C'), reading('Airbag')], ['12,6 V', '-40 °C', 'Coussins']);
  } finally { use('en'); }
  assert.deepEqual([t(module), reading('12.6 V')], ['Waiting for Airbag (5 s)', '12.6 V']);
});

test('texts that arrive late are added, unless the language was changed meanwhile', () => {
  try {
    use('fr', { Engine: 'Moteur' });
    add('fr', { Airbag: 'Coussins' });
    add('pt', { Engine: 'Motor' });
    assert.deepEqual([t('Engine'), t('Airbag')], ['Moteur', 'Coussins']);
  } finally { use('en'); }
});

test('the language follows the phone; unknown ones get English', () => {
  assert.equal(choose(['de-DE', 'pt-BR', 'en-US'], ['en', 'fr', 'pt']), 'pt');
  assert.equal(choose(['FR-ca'], ['en', 'fr', 'pt']), 'fr');
  assert.equal(choose(['de'], ['en', 'fr', 'pt']), 'en');
});

test('a language is loaded from all its files, and a missing file is an error', async () => {
  const read = async (name) => JSON.parse(fs.readFileSync(path.join(root, `${name}.json`), 'utf8'));
  const french = await load(read, 'fr');
  for (const english of ['Check codes', 'Engine', 'Airbag']) assert.ok(french[english], english);
  // The guides' texts come only with the guides.
  const [guide] = Object.keys(await read('cars/guides/fr/toyota'));
  assert.equal(french[guide], undefined);
  assert.ok((await load(read, 'fr', ['guides/toyota']))[guide]);
  assert.deepEqual(await load(read, 'en', ['guides/toyota']), {});
  await assert.rejects(load(read, 'xx'));
});

test('carTexts extracts single and multi-meaning codes and moduleCodes without duplicates', () => {
  const extracted = carTexts({
    modules: { '7B0': { name: 'ABS / stability' } },
    values: [{ name: 'Speed', on: 'On', off: 'Off' }],
    codes: { B1800: 'Short.', B1655: ['Right buckle.', 'Driver buckle.'] },
    moduleCodes: {
      'ABS / stability': { C1541: 'ABS meaning.' },
      'Power steering': { C1541: ['EPS A.', 'EPS B.', 'Short.'] },
    },
  });
  assert.deepEqual(extracted, ['ABS / stability', 'Speed', 'On', 'Off', 'Short.', 'Right buckle.', 'Driver buckle.', 'ABS meaning.', 'EPS A.', 'EPS B.']);
});
