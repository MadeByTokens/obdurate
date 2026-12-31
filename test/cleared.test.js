import test from 'node:test';
import assert from 'node:assert';
import { clearedReport } from '../cleared.js';
const verdict = (raw) => clearedReport(raw).verdict;
const done = [0, 0x07, 0xe5, 0];

test('recent by distance or by starts; otherwise unfinished tests count', () => {
  assert.equal(verdict({ '0101': done, '0130': [40], '0131': [0, 99] }), 'recent');
  assert.equal(verdict({ '0101': done, '0130': [4], '0131': [9, 0] }), 'recent');
  assert.equal(verdict({ '0101': done, '0130': [5], '0131': [0, 100] }), 'old');
  assert.equal(verdict({ '0101': [0, 0x07, 0xe5, 4], '0130': [40], '0131': [9, 0] }), 'open');
});

test('missing or damaged values are unknown, never zero', () => {
  assert.deepEqual([verdict({}), verdict({ '0101': done }), verdict({ '0131': [5] })], ['unknown', 'unknown', 'unknown']);
  const r = clearedReport({ '0131': [1, 0] });
  assert.deepEqual([r.verdict, r.km, r.starts, r.minutes, r.tests], ['old', 256, null, null, null]);
});

test('self-tests: only those the car has, with the names for petrol or diesel', () => {
  const names = (raw) => clearedReport({ '0101': raw }).tests.map((x) => `${x.name} ${x.done}`);
  assert.deepEqual(names([0, 0x17, 0x05, 0x04]), ['Misfire false', 'Fuel system true', 'Components true', 'Catalytic converter true', 'Fuel vapour system (EVAP) false']);
  assert.deepEqual(names([0, 0x0a, 0x42, 0x40]), ['Fuel system true', 'NOx treatment true', 'Particulate filter false']);
});
