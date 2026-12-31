import test from 'node:test';
import assert from 'node:assert';
import { withoutSerials, withoutVin } from '../vin.js';
import { vinOf, parseMessages } from '../messages.js';

const VIN = 'JTTESTFAK00001234';
const hex = (bytes) => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0'));
const ascii = (text) => [...text].map((c) => c.charCodeAt(0));
// The frames of one answer, as the adapter prints them.
function answer(target, cmd, data, sub = []) {
  const id = '7E8';
  const line = (b) => [id, ...hex([...sub, ...b])].join(' ');
  const room = 8 - sub.length;
  const lines = [line([0x10, data.length, ...data.slice(0, room - 2)])];
  for (let i = room - 2, n = 1; i < data.length; i += room - 1, n++) lines.push(line([0x20 | n, ...data.slice(i, i + room - 1)]));
  return { t: 1, target, cmd, lines };
}
// All bytes of all frames, without the frame counters, so that nothing can hide between frames.
const content = (state) => state.entries.flatMap((e) => e.lines).map((l) => {
  const bytes = l.replace(/\s/g, '').slice(3).match(/../g) || [];
  return String.fromCharCode(...bytes.map((b) => parseInt(b, 16)).filter((b) => b > 0x2f));
}).join('');
const clean = (entries, more = {}, known = [VIN]) => withoutVin({ entries, ...more }, known);

test('the VIN goes from the standard answer, and nothing else changes', () => {
  const vin = answer('7DF', '0902', [0x49, 2, 1, ...ascii(VIN)]);
  const other = { t: 2, target: '7E0', cmd: '2101', lines: ['7E8 03 61 01 07'] };
  const state = { entries: [vin, other], live: [[1, '0C', '0FA0']], checks: [{ codes: { '7E0': ['P0171'] } }] };
  const before = JSON.stringify(state);
  const r = withoutVin(state, [VIN]);
  assert.equal(r.found, true);
  assert.equal(vinOf(state.entries), VIN);
  assert.equal(vinOf(r.state.entries), '*'.repeat(17));
  assert.deepEqual([r.state.entries[1], r.state.live, r.state.checks], [other, state.live, state.checks]);
  assert.equal(JSON.stringify(state), before);
});

test('the VIN goes from any module, also behind a sub-address, in pieces, or with a frame lost', () => {
  const engine = answer('7E0', '21A5', [0x61, 0xa5, 9, 9, ...ascii(VIN), 9]);
  const body = answer('750/40', '2180', [0x61, 0x80, ...ascii(VIN)], [0x40]);
  const short = answer('7C0', '2190', [0x61, 0x90, 1, 2, 3, ...ascii(VIN.slice(-8)), 0]);
  const lost = answer('7E0', '21A5', [0x61, 0xa5, ...ascii(VIN)]);
  lost.lines.splice(1, 1);
  const r = clean([engine, body, short, lost]);
  for (let i = 0; i + 7 <= VIN.length; i++) assert.ok(!content(r.state).includes(VIN.slice(i, i + 7)), VIN.slice(i, i + 7));
  assert.deepEqual(parseMessages(r.state.entries[0].lines)[0].data.filter((b) => b !== 0x2a), [0x61, 0xa5, 9, 9, 9]);
});

test('the VIN goes from modules with long addresses too', () => {
  const long = (e) => ({ ...e, target: 'DA10', lines: e.lines.map((l) => l.replace('7E8', '18 DA F1 10')) });
  const entry = long(answer('7DF', '0902', [0x49, 2, 1, ...ascii(VIN)]));
  assert.equal(vinOf([entry]), VIN);
  const { state, found } = clean([entry, long(answer('x', '22F1A0', [0x62, 0xf1, 0xa0, ...ascii(VIN)]))]);
  assert.ok(found);
  assert.equal(vinOf(state.entries), '*'.repeat(17));
  for (const e of state.entries) assert.ok(!String.fromCharCode(...parseMessages(e.lines)[0].data).includes(VIN.slice(0, 7)));
});

test('without knowing the VIN, answers that are or look like one are cleaned too', () => {
  const asked = [answer('7DF', '0902', [0x49, 2, 1, ...ascii(VIN)]), answer('7E0', '22F190', [0x62, 0xf1, 0x90, ...ascii(VIN)]),
    answer('7E0', '1A90', [0x5a, 0x90, ...ascii(VIN)]), answer('7E0', '21A5', [0x61, 0xa5, 0, ...ascii(VIN), 0])];
  const lost = answer('7DF', '0902', [0x49, 2, 1, ...ascii(VIN)]);
  lost.lines = [...lost.lines.slice(1), `${answer('7DF', '0902', [0x49, 2, 1, ...ascii(VIN)]).lines[2]} <RX ERROR`];
  for (const entry of [...asked, lost]) {
    const r = clean([entry], {}, []);
    assert.equal(r.found, true);
    assert.doesNotMatch(content(r.state), /TEST|FAK|1234/);
  }
});

test('names and events are cleaned; data without a VIN stays as it is', () => {
  const r = clean([], { name: `my ${VIN.toLowerCase()} car`, events: [`x ${VIN}`, 'x 1FAKE00000X009999'] });
  assert.doesNotMatch(JSON.stringify(r.state), new RegExp(`${VIN}|1FAKE`, 'i'));
  const plain = [{ t: 1, target: '7DF', cmd: '0902', lines: ['NO DATA'] }, { t: 1, target: '7E0', cmd: '1A90', lines: ['7E8 03 7F 1A 11'] },
    { t: 1, target: '7E0', cmd: '21A5', lines: [], error: 'x' }, { t: 1, target: '7E0', cmd: '0904', lines: ['7E8 10 13 49 04 01 38 39 36', '7E8 21 36 33 32 31 30 30 30', '7E8 22 00 00 00 00 00 00 00'] }];
  assert.deepEqual(clean(plain, { live: [[1, '7B0 2103', '00000000']] }), { state: { entries: plain, live: [[1, '7B0 2103', '00000000']] }, found: false });
});

test('serial numbers of modules go, refusals and other answers stay', () => {
  const entry = (target, cmd, ...lines) => ({ target, cmd, lines });
  const stays = [entry('7B0', '1A8C', '7B8 03 7F 1A 12'), entry('7C0', '1A8C', 'NO DATA'), entry('7B0', '1A87', '7B8 05 5A 87 41 42 43')];
  const goes = [entry('7B0', '22F18C', '7B8 07 62 F1 8C 53 4E 37 37'), entry('DA10', '22F18C', '18DAF110 07 62 F1 8C 53 4E 37 37'),
    entry('750/40', '1A8C', '758 40 05 5A 8C 53 4E 37'), entry('7E0', '1A8C', '7E8 21 53 4E 37 37')]; // the last one lost its first frame
  const state = { entries: [...stays, ...goes] };
  const before = JSON.stringify(state);
  const r = withoutSerials(state);
  assert.deepEqual([r.found, r.state.entries.slice(0, 3)], [true, stays]);
  assert.ok(r.state.entries.slice(3).every((e) => e.lines.join() === '(removed)'));
  assert.equal(JSON.stringify(state), before);
  assert.equal(withoutSerials({ entries: stays }).found, false);
});
