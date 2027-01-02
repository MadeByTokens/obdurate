// What a session is, its file, and local times. The format is described in FORMAT.md.
// No page or Bluetooth access here.
import { Failure } from './lang.js';
import { isAddress, moduleCodes } from './messages.js';

const VERSION = 2;

const two = (n) => String(n).padStart(2, '0');

// Local time with its UTC offset, e.g. 2026-03-01T17:40:24-05:00
function localTime(date, offset = -date.getTimezoneOffset()) {
  const shifted = new Date(date.getTime() + offset * 60000).toISOString().slice(0, 19);
  const size = Math.abs(offset);
  return `${shifted}${offset < 0 ? '-' : '+'}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

const clock = (date) => ({
  utc: date.toISOString(), local: localTime(date), zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
});

// Letters and digits of any language are kept; everything else becomes a dash.
const slug = (name) => Array.from((name || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-'))
  .slice(0, 60).join('').replace(/^-+|-+$/g, '');

function fileName(name, date, offset) {
  const time = localTime(date, offset).slice(0, 19).replace(/[:T]/g, '-');
  return `${['obdurate', slug(name), time].filter(Boolean).join('-')}.json`;
}

const LISTS = ['events', 'entries', 'live', 'checks'];

function newSession(now = new Date()) {
  return { app: 'obdurate', version: VERSION, id: `${now.toISOString()}-${Math.random().toString(36).slice(2, 8)}`,
    started: now.toISOString(), userAgent: navigator.userAgent, events: [], entries: [], live: [], checks: [] };
}

// Adds what an older version did not save.
function upgrade(state) {
  for (const list of LISTS) state[list] ||= [];
  state.started ||= new Date(0).toISOString();
  state.id ||= state.started;
  return state;
}

// Whether everything the app relies on has the right form. Missing parts are fine.
const text = (x) => typeof x === 'string';
const number = (x) => Number.isFinite(x);
const listOf = (test) => (x) => Array.isArray(x) && x.every(test);
const mapOf = (key, test) => (x) => !!x && typeof x === 'object' && !Array.isArray(x) && Object.entries(x).every(([k, v]) => key(k) && test(v));
const orNull = (test) => (x) => x === null || test(x);
const date = (x) => text(x) && !Number.isNaN(Date.parse(x));
const module = (x) => text(x) && isAddress(x);
const command = (x) => text(x) && /^([0-9A-F]{2})+$/.test(x);
// { field: test }; a field that must be there is named in `needs`.
const shape = (fields, needs = []) => (x) => !!x && typeof x === 'object' && !Array.isArray(x)
  && needs.every((k) => x[k] !== undefined) && Object.entries(fields).every(([k, test]) => x[k] === undefined || test(x[k]));
const codes = listOf((x) => text(x) && /^[PCBU][0-9A-F]{4}$/.test(x));
const kinds = shape({ stored: codes, pending: codes, permanent: codes }, ['stored', 'pending', 'permanent']);
const isSession = shape({
  id: text, started: date, name: text, notes: text, maker: orNull(text), car: shape({ make: text, model: text, year: text }), vin: text, events: listOf(text),
  entries: listOf(shape({ target: module, cmd: command, lines: listOf(text), error: text }, ['target', 'cmd'])),
  live: listOf((x) => Array.isArray(x) && x.length === 3 && number(x[0]) && text(x[1]) && text(x[2])),
  codes: kinds, pids: listOf(text), modules: listOf(module), finished: date,
  checks: listOf(shape({ t: date, codes: mapOf(module, codes), active: mapOf(module, orNull(codes)), kinds, clear: module, unknown: listOf(module) }, ['t', 'codes', 'active'])),
  values: listOf(shape({ raw: mapOf(command, listOf(number)) }, ['raw'])),
  recordings: listOf(shape({})),
  guides: listOf(shape({ guide: text, title: text, codes, path: listOf(shape({ step: text, answer: text, by: text, seen: text }, ['step', 'answer', 'seen'])) }, ['guide', 'title', 'codes', 'path'])),
});

// The session in the text of a file, or a Failure that says what is wrong.
function readFile(text) {
  let state = null;
  try { state = JSON.parse(text); } catch (e) { /* told below */ }
  if (!state || state.app !== 'obdurate') throw new Failure('This is not a file from obdurate.');
  if (state.version > VERSION) throw new Failure('This file is from a newer version of the app. Reload this page to get it.');
  const fine = isSession(state);
  if (!fine) throw new Failure('This file is damaged.');
  // Its own id: an older copy of a session must not replace a newer one.
  return { ...upgrade(state), id: newSession().id };
}

// Checks from earlier sessions are carried along, so only those made in this one count.
const ownChecks = (state) => state.checks.filter((c) => c.t >= state.started);
const hasContent = (state) => !!(state.entries.length || state.live.length || ownChecks(state).length
  || (state.guides || []).length || (state.values || []).length || state.notes);

// For the list of sessions.
const summaryOf = (state) => ({
  name: state.name || '', started: state.started, answers: state.entries.length, samples: state.live.length,
  codes: [...new Set([...Object.values(state.codes || {}).flat(), ...Object.values(moduleCodes(state.entries)).flatMap((m) => m.codes),
    ...ownChecks(state).flatMap((c) => Object.values(c.codes).flat())])],
});

export { localTime, clock, fileName, newSession, upgrade, isSession, readFile, hasContent, summaryOf };
