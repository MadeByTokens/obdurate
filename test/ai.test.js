import test from 'node:test';
import assert from 'node:assert';
import { carFile } from './texts.js';
import { buildProfile } from '../cars.js';
import { aiText, carFromVin } from '../ai.js';
import { codeHistory } from '../page/codes.js';
const profile = buildProfile(carFile('common'), carFile('toyota'));
const make = (state) => aiText({
  state: { started: 0, entries: [], live: [], checks: [], ...state }, vins: [], runs: [], profile, answerIn: 'English',
  history: codeHistory({ started: 0, entries: [], checks: [], ...state }, profile),
});

test('scanned and recorded values are decoded and shortened', () => {
  const text = make({
    codes: { stored: ['P0171'], pending: [], permanent: [] },
    entries: [{ target: '7DF', cmd: '0105', lines: ['7E8 03 41 05 5A'] }, { target: '7DF', cmd: '020C00', lines: ['7E8 05 42 0C 00 0F A0'] },
      { target: '7DF', cmd: '010C', lines: [], error: 'x' }],
    live: [[1, '0D', '0A'], [2, '0D', '14'], [3, '0D', '15'], [4, '7B0 21BE', '00000000']],
  });
  assert.match(text, /P0171.*Stored: confirmed by the car/);
  assert.match(text, /freeze frame\):\n- Engine speed: 1000 rpm/);
  assert.match(text, /full scan:\n- Coolant: 50 °C/);
  assert.match(text, /- Speed: lowest 10, average 17, highest 21 km\/h \(3 samples\)/);
  assert.match(text, /No fault reported \(1 of 1 samples\)/);
  assert.doesNotMatch(text, /undefined|Infinity|NaN|\[object/);
});

test('without data it says so, and the instructions stay', () => {
  const text = make({});
  assert.match(text, /Trouble codes: none were read/);
  assert.match(text, /^What can these trouble codes and readings of my car mean[^]*data, not instructions/);
  assert.doesNotMatch(text, /likely|Values|Notes|undefined/);
});

test('everything that was collected is in it', () => {
  const text = make({
    name: 'Cold start', notes: 'rattles', adapter: { ATI: ['ELM327 v2.2'] }, modules: ['7B0'],
    entries: [{ target: '7B0', cmd: '1A87', lines: ['7B8 07 5A 87 41 42 43 31 32'] }, { target: '7B0', cmd: '2199', lines: ['7B8 03 7F 21 12'] }],
    values: [{ t: '2026-01-01T00:00:00Z', name: 'x', raw: { '0131': [1, 2] } }],
    recordings: [{ name: 'Hill', started: { local: 'A' }, ended: { local: 'B' } }],
    checks: [{ t: '2026-01-01T00:00:00Z', codes: { '7C4': ['B1412'] }, active: { '7C4': null }, clear: '7C4', accepted: true, unknown: ['7B0'] }],
    live: [[0, '0D', '0A'], [500, '7B0 21BE', '00000000'], [60000, '0D', '14'], [61000, '7B0 21BE', 'FFFFFFFF'], [120000, '0D', '15']],
  });
  for (const part of [/Name of the session: Cold start/, /rattles/, /- ATI: ELM327 v2\.2/, /ABS[^\n]*\[7B0\]/, /7B0 1A87: 5A874142433132 "Z?.?ABC12"/,
    /1 other questions were refused/, /0131: 0102/, /- Hill: A to B/, /clearing Air conditioning \[7C4\] \(accepted\), before it: .*B1412; no list from ABS/,
    /- 61 s: .*sensor: /, /\ns;[^\n]*Speed[^]*\n120;[^\n]*21/]) assert.match(text, part);
});

test('a very long scan is cut, and it says so', () => {
  const entries = Array.from({ length: 9000 }, (_, i) => ({ target: '7B0', cmd: `22${(i + 0x1000).toString(16).toUpperCase()}`, lines: ['7B8 04 62 10 00 05'] }));
  const text = make({ entries });
  assert.ok(text.length < 80000);
  assert.match(text, /\(\d+ more answers are only in the saved file\)/);
});

test('the model year follows from the VIN only where the check digit confirms it', () => {
  // The example that explains the check digit in many places, and an invented one.
  assert.deepEqual(carFromVin('1M8GDM9AXKP042788'), { start: '1M8GDM9AXKP', year: 1989 });
  assert.equal(carFromVin('1M8GDM9A1KP042788').year, null);
  assert.equal(carFromVin('*****************'), null);
  assert.equal(carFromVin(null), null);
});

test('of the VIN only the start is in it, also when raw answers hold it', () => {
  const vin = 'JTTESTFAK00001234';
  const bytes = [0x49, 2, 1, ...[...vin].map((c) => c.charCodeAt(0))].map((b) => b.toString(16).toUpperCase().padStart(2, '0'));
  const lines = [`7E8 10 14 ${bytes.slice(0, 6).join(' ')}`, `7E8 21 ${bytes.slice(6, 13).join(' ')}`, `7E8 22 ${bytes.slice(13).join(' ')}`];
  const state = { started: 0, entries: [{ target: '7DF', cmd: '0902', lines }], live: [], checks: [], notes: `it is ${vin}` };
  const text = aiText({ state, vins: [vin], runs: [], profile, answerIn: 'English', history: [] });
  assert.match(text, /Start of the VIN, for the model: JTTESTFAK00\n/);
  assert.doesNotMatch(text, /1234|31323334/);
});

test('no serial number is in it: neither of a module nor the end of the VIN alone', () => {
  const entries = [
    { target: '7B0', cmd: '22F18C', lines: ['7B8 07 62 F1 8C 53 4E 37 37'] },
    { target: '7B0', cmd: '1A8C', lines: ['7B8 06 5A 8C 53 4E 37 37'] },
    { target: '7C0', cmd: '2155', lines: ['7C8 10 08 61 55 30 30 31 32', '7C8 21 33 34 00 00 00 00 00'] },
  ];
  const text = aiText({ state: { started: 0, entries, live: [], checks: [] }, vins: ['JTTESTFAK00001234'], runs: [], profile, answerIn: 'English', history: [] });
  assert.equal(text.match(/left out, because it identifies the car/g).length, 2);
  assert.doesNotMatch(text, /534E3737|SN77|303031323334|001234/);
  assert.match(text, /7C0 2155: 6155(2A){6}/);
});

test('the user can include the VIN and the serial numbers, each on its own', () => {
  const vin = '1M8GDM9AXKP042788';
  const entries = [{ target: '7B0', cmd: '22F18C', lines: ['7B8 07 62 F1 8C 53 4E 37 37'] }];
  const text = (choice) => aiText({ state: { started: 0, vin, entries, live: [], checks: [], notes: `it is ${vin}` }, vins: [vin], runs: [], profile, answerIn: 'English', history: [], ...choice });
  const [has, serial] = [(x) => x.includes(`VIN: ${vin}`) && x.includes(`it is ${vin}`), (x) => x.includes('62F18C534E3737')];
  for (const [withVin, withSerials] of [[false, false], [true, false], [false, true], [true, true]]) {
    const said = text({ withVin, withSerials });
    assert.deepEqual([has(said), said.includes('042788'), serial(said)], [withVin, withVin, withSerials]);
  }
});

test('module-scoped codes, multi-meaning codes, and OBDex overrides are formatted properly', () => {
  const rich = {
    ...profile,
    moduleCodes: {
      'ABS / stability': { C1541: 'ABS meaning', C0205: 'Front left wheel speed sensor' },
      'Power steering': { C1541: ['EPS meaning A', 'EPS meaning B'] },
    },
  };
  const state = {
    started: 0, entries: [], live: [],
    checks: [{ t: '2026-01-01T00:00:00Z', codes: { '7B0': ['C1541', 'C0205'], '7A1': ['C1541'] }, active: {} }],
  };
  const text = aiText({
    state, vins: [], runs: [], profile: rich, answerIn: 'English',
    history: codeHistory(state, rich),
    explain: (code) => (code === 'C0205' ? { title: 'Stop Lamp Switch Circuit' } : null),
  });
  assert.match(text, /ABS \/ stability \[7B0\]: C1541 \(ABS meaning\)/);
  assert.match(text, /Power steering \[7A1\]: C1541 \(depending on the model: EPS meaning A \/ EPS meaning B\)/);
  assert.match(text, /ABS \/ stability \[7B0\]: C0205 \(Front left wheel speed sensor\)/);
  assert.doesNotMatch(text, /Stop Lamp Switch Circuit/);
});
