import test from 'node:test';
import { JUDGES } from '../tools/judgement.js';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { json, root } from './texts.js';
import { createCodeTexts } from '../code-texts.js';

const fromDisk = async (name) => {
  const file = path.join(root, `${name}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
};
const languages = Object.keys(json('lang/index.json'));

test('a code is explained, and found only after loading', async () => {
  const texts = createCodeTexts(fromDisk);
  assert.equal(texts.explain('P0420'), null);
  assert.equal(await texts.load(['P0420']), true);
  assert.equal(await texts.load(['P0420']), false);
  const { title, causes } = texts.explain('P0420');
  assert.match(title, /catalyst/i);
  assert.ok(causes.length && causes.every((c) => c.text && /^(high|medium|low)$/.test(c.rating)));
  const { text, sources } = await texts.details('P0420');
  assert.match(text, /catalyst/);
  assert.ok(sources.length);
});

test('codes of a make and odd texts have no general explanation', async () => {
  const texts = createCodeTexts(fromDisk);
  const odd = ['C1405', 'P1135', 'P0ZZZ', '', 'constructor', '../../x'];
  await texts.load(odd);
  for (const code of odd) assert.deepEqual([texts.explain(code), await texts.details(code)], [null, null], code);
});

test('a failed download is tried again', async () => {
  let online = false;
  const texts = createCodeTexts((name) => (online ? fromDisk(name) : Promise.reject(new Error('offline'))));
  await assert.rejects(texts.load(['P0171']));
  online = true;
  await texts.load(['P0171']);
  assert.ok(texts.explain('P0171'));
});

test('every code has a title, a description and its original sources, and every file is listed', () => {
  const list = json('codes/index.json');
  const read = (folder, length) => {
    const files = fs.readdirSync(path.join(root, 'codes', folder)).map((f) => f.slice(0, -5)).sort();
    assert.deepEqual(files, list[folder]);
    return files.flatMap((file) => Object.entries(json(`codes/${folder}/${file}.json`)).map(([code, data]) => {
      assert.equal(code.slice(0, length), file);
      return [code, data];
    }));
  };
  const short = read('short', 3);
  const details = read('details', 4);
  assert.ok(short.length > 9000);
  assert.deepEqual(short.map(([code]) => code).sort(), details.map(([code]) => code).sort());
  for (const [code, [title, causes]] of short) assert.ok(title && causes.every(([rating, text]) => /^(high|medium|low)$/.test(rating) && text), code);
  for (const [code, { text, sources }] of details) assert.ok(text && sources.length && sources.every((url) => url.startsWith('https://')), code);
});

test('no explanation says that one can drive with a code', () => {
  const allowed = {
    en: /keep driving|be driven|(fine|safe|ok) to drive|drive (on )?(carefully|gently)|drives? normally|(then|clear|code), drive\b|^drive (?!belt)|record a drive, then/i,
    fr: /continuer (à|de) (rouler|conduire)|(pouvez|peut) .{0,20}(rouler|conduire)|(roulez|conduisez) (prudemment|doucement)/i,
    pt: /continuar (dirigindo|rodando)|pode .{0,20}(dirigir|rodar)|dirija (com|devagar)/i,
  };
  for (const language of languages) {
    assert.ok(allowed[language], `add the words of ${language} here`);
    const guides = ['common', ...Object.keys(json('cars/index.json'))].flatMap((name) => (language === 'en' ? Object.keys : Object.values)(json(`cars/${language === 'en' ? 'fr' : language}/${name}.json`)));
    for (const text of guides) assert.doesNotMatch(text, allowed[language]);
    // The app tells what can happen; how likely or safe that is, the user decides.
    const calming = { en: /harmless|unlikely|no risk|risk-free|nothing to worry/i, fr: /sans (danger|risque) ?[,.]|inoffensi|peu probable|improbable/i, pt: /inofensiv|improvável|pouco provável|sem risco/i }[language];
    const said = json(`lang/${language === 'en' ? 'fr' : language}.json`);
    for (const text of (language === 'en' ? Object.keys : Object.values)(said)) if (!/rouler sans danger|Si c'est sans danger/.test(text)) assert.doesNotMatch(text, calming);
    // Everything else that the app says. The advice for recording a drive names an expert first.
    const own = json(`lang/${language === 'en' ? 'fr' : language}.json`);
    for (const text of (language === 'en' ? Object.keys : Object.values)(own)) {
      if (!/safe to drive|expert|especialista/.test(text)) assert.doesNotMatch(text, allowed[language]);
    }
  }
  for (const file of fs.readdirSync(path.join(root, 'codes/short'))) {
    for (const [code, [title, causes]] of Object.entries(json(`codes/short/${file}`))) {
      for (const text of [title, ...causes.map((c) => c[1])]) assert.doesNotMatch(text, /harmless|can be ignored|no (danger|risk)|(safe|fine|ok) to drive|(keep|continue|still) driv/i, code);
    }
  }
  for (const file of fs.readdirSync(path.join(root, 'codes/details'))) {
    for (const [code, d] of Object.entries(json(`codes/details/${file}`))) {
      assert.doesNotMatch(d.text, JUDGES, code);
      assert.ok(d.text.length > 20, code);
      assert.doesNotMatch(d.text, /(you|owners?|drivers?) can (usually |still |safely )?(keep|continue|drive)|safe to (drive|continue)/i, code);
    }
  }
  const extraDir = path.join(root, 'cars/codes');
  for (const file of fs.readdirSync(extraDir).filter((f) => f.endsWith('.json'))) {
    const data = json(`cars/codes/${file}`);
    const groups = [data.codes || {}, ...Object.values(data.moduleCodes || {})];
    for (const map of groups) {
      for (const [code, meaning] of Object.entries(map)) {
        for (const text of [meaning].flat()) {
          assert.doesNotMatch(text, /harmless|can be ignored|no (danger|risk)|(safe|fine|ok) to drive|(keep|continue|still) driv/i, `${file} ${code}`);
        }
      }
    }
  }
});

test('all data from others is credited, with its license', () => {
  const credits = json('credits.json');
  const page = fs.readFileSync(path.join(root, 'CREDITS.md'), 'utf8');
  const folders = fs.readdirSync(path.join(root, 'codes'), { withFileTypes: true })
    .filter((f) => f.isDirectory() && f.name !== 'licenses').map((f) => `codes/${f.name}`);
  assert.deepEqual(credits.flatMap((c) => c.files).sort(), [...folders, 'cars/obdb'].sort());
  for (const c of credits) {
    assert.ok(c.name && c.url && c.license && c.use, c.name);
    if (c.files.length) assert.ok(fs.statSync(path.join(root, c.licenseFile)).size > 500, `${c.name}: license text`);
    for (const word of [c.url, c.license, ...c.files]) assert.ok(page.includes(word), `CREDITS.md does not mention ${word}`);
  }
});
