import test from 'node:test';
import assert from 'node:assert';
import { json, carFile } from './texts.js';
import { translator, load } from '../lang.js';
import { guidesFor, startGuide, replay, report, changed } from '../guides.js';
import { workshopNote } from '../note.js';
import { buildProfile } from '../cars.js';
import { codeHistory } from '../page/codes.js';
const profile = buildProfile(carFile('common'), carFile('toyota'));
const english = translator({});

const history = codeHistory({ started: 0, entries: [], checks: [
  { t: 1, clear: '7B0', accepted: true, codes: { '7B0': ['C1405'], '7C4': ['B1412', 'B1234'] }, active: { '7B0': null, '7C4': null } },
  { t: 2, codes: { '7B0': ['C1405'], '7C4': [] }, active: { '7B0': ['C1405'], '7C4': null } },
] }, profile);
function walk() {
  const run = startGuide(guidesFor(['C1405'], profile.guides)[0]);
  run.answer('yes', 'car', 'CIRCUIT FAULT');
  run.answer('no');
  run.answer('yes', 'car', changed(3));
  return run;
}
// As it comes back from the phone's storage.
const kept = (run) => JSON.parse(JSON.stringify(run.record));
const note = (more) => workshopNote({ history, runs: [], maker: 'Toyota', t: english, language: 'en', ...more }).text;

test('the note has the codes with their state, what was checked, and what to ask for', () => {
  const text = note({ runs: [replay(kept(walk()), profile.guides)], explain: (code) => (code === 'B1234' ? { title: 'Fallback sensor' } : null) });
  assert.match(text, /^Hello,\n\nCar: Toyota\n/);
  assert.match(text, /- C1405: Front right wheel speed sensor\..*\[CAME BACK after it was cleared.*PRESENT NOW\]/);
  assert.match(text, /- B1412: Ambient Temperature Sensor Circuit \[Gone at the last check\]/);
  assert.match(text, /- B1234: Fallback sensor \[Gone at the last check\]/);
  assert.match(text, /Checked so far:[^]*CIRCUIT FAULT[^]*answered by the owner[^]*changed 3 times[^]*Question: /);
  assert.match(text, /Find the cause first[^]*written estimate/);
  assert.doesNotMatch(text, /undefined|null|\{/);
});

test('a saved walk through a guide is told again in full, also in another language', async () => {
  const run = walk();
  assert.equal(report(replay(kept(run), profile.guides), english), report(run, english));
  const texts = await load(async (name) => json(`${name}.json`), 'fr', ['guides/common', 'guides/toyota']);
  const text = note({ runs: [replay(kept(run), profile.guides)], t: translator(texts), language: 'fr' });
  const lines = text.split('\n');
  for (const line of note({ runs: [run] }).split('\n').filter((l) => l && l !== 'Car: Toyota')) assert.ok(!lines.includes(line), line);
  assert.match(text, /3 fois/);
});

test('a walk that does not fit the guides any more is left out, and the last of two counts', () => {
  assert.equal(replay({ ...kept(walk()), guide: 'gone' }, profile.guides), null);
  const other = kept(walk());
  other.path[1].step = 'renamed';
  assert.equal(replay(other, profile.guides), null);
  const short = startGuide(guidesFor(['C1405'], profile.guides)[0]);
  short.answer('yes');
  const text = note({ runs: [walk(), short] });
  assert.equal(text.match(/Checked so far/g).length, 1);
  assert.doesNotMatch(text, /Result:/);
  assert.doesNotMatch(note({ runs: [startGuide(guidesFor(['C1405'], profile.guides)[0])] }), /Checked so far/);
});

test('the note lists multiple meanings and skips OBDex for make-overridden codes', async () => {
  const customHistory = [{
    target: '7B0', name: 'ABS / stability', t: 1, codes: ['C0205', 'C1541'],
    lines: [
      { code: 'C0205', meaning: 'Front left wheel speed sensor', meanings: ['Front left wheel speed sensor'], replacesGeneral: true, state: ['Stored'] },
      { code: 'C1541', meaning: ['Meaning A', 'Meaning B'], meanings: ['Meaning A', 'Meaning B'], replacesGeneral: true, state: ['Stored'] },
    ],
  }];
  const explain = (code) => (code === 'C0205' ? { title: 'Stop Lamp Switch Circuit' } : null);
  const enText = workshopNote({ history: customHistory, runs: [], maker: 'Toyota', t: english, language: 'en', explain }).text;
  assert.match(enText, /- C0205: Front left wheel speed sensor \[Stored\]/);
  assert.doesNotMatch(enText, /Stop Lamp Switch Circuit/);
  assert.match(enText, /- C1541: Depending on the model, this code can mean: Meaning A \/ Meaning B \[Stored\]/);

  const frTexts = await load(async (name) => json(`${name}.json`), 'fr', ['guides/common', 'guides/toyota']);
  const frText = workshopNote({ history: customHistory, runs: [], maker: 'Toyota', t: translator(frTexts), language: 'fr', explain }).text;
  assert.match(frText, /- C1541: Selon le modèle, ce code peut signifier : Meaning A \/ Meaning B \[Stored\]/);

  const seenKeys = [];
  const trackingT = (key) => { seenKeys.push(String(key)); return key === 'Depending on the model, this code can mean:' ? 'Selon :' : String(key); };
  const enOnlyHistory = [{
    target: '7A1', name: 'Power steering', t: 1, codes: ['C1544'],
    lines: [{ code: 'C1544', meaning: ['Eng A', 'Eng B'], meanings: ['Eng A', 'Eng B'], replacesGeneral: true, inEnglish: true, state: ['Stored'] }],
  }];
  const tracked = workshopNote({ history: enOnlyHistory, runs: [], maker: 'Toyota', t: trackingT, language: 'fr' }).text;
  assert.match(tracked, /- C1544: Selon : Eng A \/ Eng B \[Stored\]/);
  assert.ok(!seenKeys.includes('Eng A') && !seenKeys.includes('Eng B'));
});
