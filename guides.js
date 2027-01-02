// Runs the guides in cars/guides/*.json: small decision trees that lead from a trouble code to
// the next thing to check. The format is described in cars/README.md. No page access here.
import { fill, msg } from './lang.js';
import { canonicalModule } from './cars.js';

const ANSWERS = ['yes', 'no', 'unknown'];

// The guides for these codes. Codes that lead to the same guide and words give one entry.
function guidesFor(codes, guides) {
  const found = new Map();
  for (const code of codes) {
    for (const guide of guides) {
      const words = guide.codes[code];
      if (!words) continue;
      const label = msg(guide.title, words);
      const title = String(label);
      if (!found.has(title)) found.set(title, { guide, words, title, label, codes: [] });
      found.get(title).codes.push(code);
    }
  }
  return [...found.values()];
}

// The guides of the fast diagnostic, which begin with what the driver notices, not with a code.
const symptomsOf = (guides) => guides.filter((g) => g.symptom)
  .map((guide) => ({ guide, words: {}, title: guide.title, label: msg(guide.title), codes: [] }));

const own = (object, key) => (object && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : null);
const asList = (value) => (Array.isArray(value) ? value.filter(Boolean) : value ? [value] : []);
const meaningsOf = ({ meaning, meanings }) => (meanings && meanings.length ? meanings : asList(meaning));

function findInModuleCodes(map, code, keys) {
  for (const key of keys) {
    const meanings = asList(own(own(map, key), code));
    if (meanings.length) return { meanings, module: key };
  }
  return null;
}

// Code explanation from a profile (guides, moduleCodes, codes, or extraCodes), or null.
function codeInfo(code, profile, target = null) {
  if (!profile || !code) return null;
  const guide = (profile.guides || []).find((g) => own(g.codes, code));
  if (guide) {
    const words = guide.codes[code];
    return { meanings: [msg(words.meaning, words)], source: 'guide', module: null, replacesGeneral: !!(guide.replacesGeneral || words.replacesGeneral) };
  }
  const { id, name, base } = target ? canonicalModule(target, profile) : {};
  const keys = target ? [...new Set([target, id, name, base].filter(Boolean))] : [];
  const modHit = findInModuleCodes(profile.moduleCodes, code, keys);
  if (modHit) return { ...modHit, source: 'make', replacesGeneral: true };
  const direct = asList(own(profile.codes, code));
  if (direct.length) return { meanings: direct, source: 'make', module: null, replacesGeneral: true };
  const extra = profile.extraCodes;
  const extraMod = extra && findInModuleCodes(extra.moduleCodes, code, keys);
  if (extraMod) return { ...extraMod, source: 'make', replacesGeneral: true, inEnglish: true };
  const extraDirect = extra ? asList(own(extra.codes, code)) : [];
  return extraDirect.length ? { meanings: extraDirect, source: 'make', module: null, replacesGeneral: true, inEnglish: true } : null;
}

// Plain-word meaning: one string/Message, an array for several, or null.
function meaningOf(code, profile, target = null) {
  const info = codeInfo(code, profile, target);
  return info ? (info.meanings.length === 1 ? info.meanings[0] : info.meanings) : null;
}

const changed = (n) => (n === 1 ? msg('changed 1 time') : msg('changed {n} times', { n }));

const NOT_ENOUGH = msg('Too many answers are “I do not know” to point to anything.');

// What was checked, as text for a workshop. It says where each answer came from.
// t gives the language of the text.
function report({ record, label, step, text, path, basis, isEnough, unchecked }, t) {
  const said = { yes: t('yes'), no: t('no'), unknown: t('not known') };
  return [
    `${t(label)}${record.codes.length ? ` (${record.codes.join(', ')})` : ''}`,
    t('Checked so far:'),
    ...path().map((p) => `- ${t(p.question)} ${said[p.answer]} ${p.by === 'car' ? t('(read from the car: {seen})', { seen: p.seen }) : t('(answered by the owner)')}`),
    ...(step().result ? [
      t(basis()),
      ...(isEnough() ? [t('One possibility, not a diagnosis: {result}', { result: text('result') })] : [t(NOT_ENOUGH)]),
      t('It could also be: {others}', { others: text('others') }),
      t('Not checked here: {unchecked}', { unchecked: unchecked() }),
      ...(isEnough() ? [t('Question: {request}', { request: text('shop') })] : []),
    ] : []),
  ].join('\n');
}

// One walk through a guide. `record` is plain data in English, saved with the scan;
// text(key) and path() give the same as messages, to show in the user's language.
function startGuide({ guide, words, title, label, codes }, now = new Date()) {
  const seenAs = new Map(); // what the car said, as a message
  const record = { guide: guide.id, title, codes, t: now.toISOString(), path: [], result: null };
  let at = guide.start;
  const step = () => {
    const filled = Object.fromEntries(Object.entries(guide.steps[at])
      .map(([k, v]) => [k, typeof v === 'string' && !ANSWERS.includes(k) ? fill(v, words) : v]));
    return { id: at, ...filled };
  };
  const count = (by, unknown = false) => record.path.filter((p) => (p.answer === 'unknown') === unknown && (unknown || p.by === by)).length;
  // A result says little when most answers are missing: then it is not shown, and not saved.
  const isEnough = () => count('', true) * 2 <= record.path.length;
  const arrive = () => { const s = step(); record.result = s.result && isEnough() ? s.result : null; };
  return {
    record,
    label,
    othersFrom: guide.othersFrom,
    step,
    text: (key) => msg(guide.steps[at][key], words),
    isEnough,
    unchecked: () => msg(guide.unchecked, words),
    basis: () => msg('Based on: your answers ({you}), readings from the car ({car}), answers “I do not know” ({unknown}).',
      { you: count('you'), car: count('car'), unknown: count('', true) }),
    path: () => record.path.map((p) => ({ ...p, question: msg(guide.steps[p.step].ask, words), seen: seenAs.get(p) })),
    // by: 'you' or 'car'. seen: what the car said, in words.
    answer(answer, by = 'you', seen = '') {
      const s = step();
      if (s.result || !ANSWERS.includes(answer)) throw new Error('No such answer');
      const taken = { step: at, question: s.ask, answer, by, seen: String(seen) };
      record.path.push(taken);
      seenAs.set(taken, seen);
      at = s[answer];
      arrive();
    },
    back() {
      if (!record.path.length) return;
      at = record.path.pop().step;
      arrive();
    },
  };
}

// A saved walk again, so that it can be told in any language. Null if the guide is not
// here or has changed since.
function replay(record, guides) {
  const guide = guides.find((g) => g.id === record.guide);
  const words = guide && (guide.symptom ? {} : guide.codes[record.codes[0]]);
  if (!words) return null;
  const run = startGuide({ guide, words, title: record.title, label: msg(guide.title, words), codes: record.codes });
  for (const { step, answer, by, seen } of record.path) {
    if (run.step().id !== step || run.step().result) return null;
    const times = /^changed (\d+) times?$/.exec(seen);
    run.answer(answer, by, times ? changed(Number(times[1])) : seen);
  }
  return run;
}

export { ANSWERS, changed, codeInfo, guidesFor, meaningOf, meaningsOf, NOT_ENOUGH, report, replay, startGuide, symptomsOf };
