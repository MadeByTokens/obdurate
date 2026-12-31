import test from 'node:test';
import assert from 'node:assert';
import { localTime, clock, fileName, newSession, readFile, hasContent, summaryOf } from '../session.js';
const date = new Date('2026-03-01T02:40:24.891Z');

test('local time carries its offset, also across midnight', () => {
  assert.equal(localTime(date, -300), '2026-02-28T21:40:24-05:00');
  assert.equal(localTime(date, 330), '2026-03-01T08:10:24+05:30');
  assert.equal(localTime(date, -210), '2026-02-28T23:10:24-03:30');
  assert.equal(localTime(date, 0), '2026-03-01T02:40:24+00:00');
  assert.equal(new Date(clock(date).local).getTime(), Math.floor(date.getTime() / 1000) * 1000);
});

test('file names use the save time and the experiment name', () => {
  assert.equal(fileName('', date, -300), 'obdurate-2026-02-28-21-40-24.json');
  assert.equal(fileName(undefined, date, 0), 'obdurate-2026-03-01-02-40-24.json');
  assert.equal(fileName(' Drive #2: São/Montréal ', date, -300), 'obdurate-Drive-2-São-Montréal-2026-02-28-21-40-24.json');
  assert.equal(fileName('../../', date, 0), 'obdurate-2026-03-01-02-40-24.json');
  assert.ok(fileName('x'.repeat(500), date, 0).length < 100);
});

test('files of every version open, and others are refused with a reason', () => {
  const first = { app: 'obdurate', version: 1, started: '2026-01-01T00:00:00.000Z', events: [], live: [],
    entries: [{ t: 1, target: '7DF', cmd: '03', lines: ['7E8 02 43 00'] }] }; // before checks existed
  const opened = readFile(JSON.stringify(first));
  assert.deepEqual([opened.entries, opened.checks], [first.entries, []]);
  assert.notEqual(opened.id, readFile(JSON.stringify(first)).id);
  const mine = { ...newSession(), name: 'a', notes: 'b', values: [], recordings: [] };
  assert.deepEqual({ ...readFile(JSON.stringify(mine)), id: 0 }, { ...mine, id: 0 });
  assert.throws(() => readFile('{broken'), /not a file from obdurate/);
  assert.throws(() => readFile('{"a":1}'), /not a file from obdurate/);
  assert.throws(() => readFile('null'), /not a file from obdurate/);
  assert.throws(() => readFile(JSON.stringify({ ...mine, version: 99 })), /newer version/);
  for (const bad of [{ entries: 5 }, { entries: [null] }, { entries: [{ cmd: 1 }] }, { checks: [{}] }, { checks: [{ codes: { a: 1 } }] }, { live: [1] }, { guides: [{}] }, { events: 'x' },
    { entries: [{ target: '7E0', cmd: '0100', lines: [5] }] }, { codes: { stored: 'P0171' } }, { codes: [] }, { modules: [null] }, { modules: ['x'] }, { name: {} }, { notes: 1 },
    { started: 'x' }, { checks: [{ t: '2026-01-01', codes: {}, active: { a: 5 } }] }, { checks: [{ t: 'x', codes: {}, active: {} }] },
    { values: [{}] }, { values: [{ raw: { '0131': 'x' } }] }, { live: [[1, '0C', 5]] }, { entries: [{ target: '__proto__', cmd: '13' }] }, { entries: [{ target: '7E0', cmd: 'x' }] },
    { checks: [{ t: '2026-01-01', codes: { constructor: ['P0171'] }, active: {} }] }, { values: [{ raw: { x: [1] } }] },
    { checks: [JSON.parse('{"t":"2026-01-01","codes":{"__proto__":["P0171"]},"active":{}}')] }, { pids: [1] }]) {
    assert.throws(() => readFile(JSON.stringify({ ...mine, ...bad })), /damaged/, JSON.stringify(bad));
  }
});

test('what counts as content, and the short form for the list', () => {
  const s = { ...newSession(new Date('2026-02-01T00:00:00Z')), checks: [{ t: '2026-01-01T00:00:00Z', codes: { '7E0': ['P0001'] } }] };
  assert.equal(hasContent(s), false); // only checks carried over
  s.checks.push({ active: {}, t: '2026-02-02T00:00:00Z', codes: { '7E0': ['P0171'], '7DF': ['P0171'] } });
  s.codes = { stored: ['P0442'], pending: [] };
  assert.equal(hasContent(s), true);
  assert.deepEqual(summaryOf(s), { name: '', started: s.started, answers: 0, samples: 0, codes: ['P0442', 'P0171'] });
  assert.equal(hasContent({ ...newSession(), notes: 'x' }), true);
});
