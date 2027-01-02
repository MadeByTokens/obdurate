// Finds mistakes in a car file. Returns a list of sentences; empty means it is fine.
import { ANSWERS } from '../guides.js';
import { fill } from '../lang.js';
import { isReadOnly } from '../obd-ble.js';
import { isAddress } from '../messages.js';

function checkGuide(guide, valueIds) {
  const problems = [];
  const bad = (text) => problems.push(`guide ${guide.id}: ${text}`);
  const { steps = {}, start, codes = {} } = guide;
  if (!guide.id || !guide.title) bad('needs an id and a title');
  if (!guide.unchecked || !guide.othersFrom) bad('must say what it leaves unchecked, and where its other causes come from');
  if (!Object.keys(codes).length === !guide.symptom) bad('needs either codes or a symptom');
  if ('replacesGeneral' in guide && typeof guide.replacesGeneral !== 'boolean') bad('replacesGeneral must be true or false');
  const uses = guide.symptom ? { symptom: {} } : codes;
  for (const code of Object.keys(codes)) if (!/^[PCBU][0-3][0-9A-F]{3}$/.test(code)) bad(`"${code}" is not a trouble code`);
  for (const [code, words] of Object.entries(codes)) {
    if (!words.meaning) bad(`${code} has no meaning in plain words`);
    if ('replacesGeneral' in words && typeof words.replacesGeneral !== 'boolean') bad(`${code}: replacesGeneral must be true or false`);
  }
  if (!steps[start]) return [...problems, `guide ${guide.id}: start step "${start}" does not exist`];

  for (const [id, s] of Object.entries(steps)) {
    for (const [code, words] of Object.entries(uses)) {
      const texts = Object.entries(s).filter(([k, v]) => typeof v === 'string' && !ANSWERS.includes(k));
      if (texts.some(([, v]) => /\{\w+\}/.test(fill(v, words)))) bad(`step ${id} uses a word that ${code} does not give`);
      for (const kind of ['read', 'watch']) {
        if (s[kind] && !valueIds.includes(fill(s[kind], words))) bad(`step ${id}: value "${fill(s[kind], words)}" does not exist`);
      }
    }
    if (s.result) {
      if (!s.next) bad(`result ${id} does not say what to do next`);
      if (!s.shop) bad(`result ${id} has no question for the workshop`);
      if (!s.source) bad(`result ${id} has no source`);
      if (!s.others) bad(`result ${id} does not name other causes`);
      if ('confidence' in s) bad(`result ${id}: a rating looks like a judgement of the car; use others and unchecked`);
      if (s.link && !/^https:\/\//.test(s.link)) bad(`result ${id}: the link must start with https://`);
      if (ANSWERS.some((a) => s[a])) bad(`result ${id} must not lead on`);
    } else {
      if (!s.ask) bad(`step ${id} asks nothing`);
      if (s.read && s.watch) bad(`step ${id} has both read and watch`);
      if ('above' in s && (typeof s.above !== 'number' || !s.read)) bad(`step ${id}: "above" needs a number and a value to read`);
      for (const a of ANSWERS) if (!steps[s[a]]) bad(`step ${id}: answer "${a}" leads nowhere`);
    }
  }

  const seen = new Set();
  const walk = (id, path) => {
    if (path.includes(id)) { bad(`goes round in circles at ${id}`); return; }
    if (seen.has(id) || !steps[id]) return;
    if (!steps[id].result) ANSWERS.forEach((a) => walk(steps[id][a], [...path, id]));
    seen.add(id);
  };
  walk(start, []);
  for (const id of Object.keys(steps)) if (!seen.has(id)) bad(`step ${id} can never be reached`);
  return [...new Set(problems)];
}

const isValidMeaning = (value) => (typeof value === 'string' ? value.trim().length > 0
  : Array.isArray(value) && value.length >= 2 && value.every((m) => typeof m === 'string' && m.trim().length > 0) && new Set(value).size === value.length);

function checkModuleCodes(moduleCodes, modules, codes, inGuides, label = 'moduleCodes') {
  const problems = [];
  const validModules = new Set(Object.entries(modules).filter(([, m]) => !m.sameAs)
    .flatMap(([id, m]) => [id, m.name, m.name && (m.name.replace(/\s*[,(].*$/, '') || m.name)]).filter(Boolean));
  for (const [mod, entries] of Object.entries(moduleCodes || {})) {
    if (!validModules.has(mod)) problems.push(`${label}: module "${mod}" is not listed`);
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
      problems.push(`${label}: "${mod}" needs a map of trouble codes`);
      continue;
    }
    for (const [code, meaning] of Object.entries(entries)) {
      if (!/^[PCBU][0-3][0-9A-F]{3}$/.test(code) || !isValidMeaning(meaning)) problems.push(`${label}: "${code}" in "${mod}" needs to be a trouble code with a meaning`);
      if (inGuides.includes(code)) problems.push(`${label}: ${code} already has its meaning in a guide`);
      if (codes && Object.prototype.hasOwnProperty.call(codes, code)) problems.push(`${label}: ${code} is already in codes`);
    }
  }
  return problems;
}

function checkExtraCodes(extraCodes, modules, codes, moduleCodes, inGuides) {
  if (!extraCodes) return [];
  const problems = [];
  const inMainModuleCodes = new Set(Object.values(moduleCodes || {}).flatMap((map) => Object.keys(map || {})));
  for (const [code, meaning] of Object.entries(extraCodes.codes || {})) {
    if (!/^[PCBU][0-3][0-9A-F]{3}$/.test(code) || !isValidMeaning(meaning)) problems.push(`extraCodes: "${code}" needs to be a trouble code with a meaning`);
    if (inGuides.includes(code)) problems.push(`extraCodes: ${code} already has its meaning in a guide`);
    if (codes && Object.prototype.hasOwnProperty.call(codes, code)) problems.push(`extraCodes: ${code} is already in codes`);
    if (inMainModuleCodes.has(code)) problems.push(`extraCodes: ${code} is already in moduleCodes`);
  }
  problems.push(...checkModuleCodes(extraCodes.moduleCodes, modules, { ...codes, ...extraCodes.codes }, inGuides, 'extraCodes.moduleCodes'));
  for (const [mod, entries] of Object.entries(extraCodes.moduleCodes || {})) {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
    const main = moduleCodes && Object.prototype.hasOwnProperty.call(moduleCodes, mod) ? moduleCodes[mod] : null;
    if (!main) continue;
    for (const code of Object.keys(entries)) {
      if (Object.prototype.hasOwnProperty.call(main, code)) problems.push(`extraCodes.moduleCodes: ${code} in "${mod}" is already in moduleCodes`);
    }
  }
  return problems;
}

function checkCar(car, common = null) {
  const problems = [];
  const modules = { ...(common && common.modules), ...car.modules };
  const values = [...(common ? common.values : []), ...car.values];
  if (common && !car.maker) problems.push('needs a maker');
  if (common && !(Array.isArray(car.vin) && car.vin.length && car.vin.every((v) => /^[A-HJ-NPR-Z0-9]{2,8}$/.test(v)))) problems.push('needs the start of its VINs');
  for (const [id, m] of Object.entries(car.modules)) {
    if (!isAddress(id)) problems.push(`module ${id}: not an address from 700 to 7FF or DA00 to DAFF`);
    if (!m.name) problems.push(`module ${id} has no name`);
    if (m.sameAs && !modules[m.sameAs]) problems.push(`module ${id}: ${m.sameAs} does not exist`);
    if ('clearWait' in m && !(m.clearWait > 0 && m.clearWait <= 600)) problems.push(`module ${id}: clearWait is in seconds, up to 600`);
  }
  const inGuides = [...(common && Array.isArray(common.guides) ? common.guides : []), ...car.guides]
    .flatMap((g) => Object.keys(g.codes || {}));
  for (const [code, meaning] of Object.entries(car.codes || {})) {
    if (!/^[PCBU][0-3][0-9A-F]{3}$/.test(code) || !isValidMeaning(meaning)) problems.push(`codes: "${code}" needs to be a trouble code with a meaning`);
    if (inGuides.includes(code)) problems.push(`codes: ${code} already has its meaning in a guide`);
  }
  problems.push(...checkModuleCodes(car.moduleCodes, modules, car.codes, inGuides));
  problems.push(...checkExtraCodes(car.extraCodes, modules, car.codes, car.moduleCodes, inGuides));
  const ids = values.map((v) => v.id);
  // The same value on other model years may have the same name.
  const names = values.map((v) => (v.some ? `${v.name} ${v.module} ${v.read}` : v.name));
  for (const v of car.values) {
    const bad = (text) => problems.push(`value ${v.id}: ${text}`);
    if (!v.id || !v.name) bad('needs an id and a name');
    if (ids.indexOf(v.id) !== ids.lastIndexOf(v.id)) bad('id is used twice');
    if (names.filter((n) => n === (v.some ? `${v.name} ${v.module} ${v.read}` : v.name)).length > 1) bad('name is used twice');
    if (!modules[v.module]) bad(`module ${v.module} is not listed`);
    if (!/^(01..|21..|22....)$/.test(v.read) || !isReadOnly(v.read)) bad(`"${v.read}" is not a request the app may send`);
    const sizes = [v.size || []].flat();
    if ('signed' in v && (v.signed !== true || v.bits)) bad('signed is true, and only for a number');
    if (v.ignore && !(Array.isArray(v.ignore) && v.ignore.every(Number.isInteger))) bad('ignore is a list of raw numbers');
    if (v.bits) {
      if (!v.size) bad('needs the reply size in bytes');
      if (!v.bits.length || v.bits.some((b) => !Number.isInteger(b) || b < 0 || sizes.some((n) => b >= n * 8))) bad('a bit is outside the reply');
      if (!v.on || !v.off) bad('needs words for on and off');
    } else {
      if (!(v.length > 0) || typeof v.scale !== 'number' || typeof v.unit !== 'string') bad('needs length, scale and unit');
      if (sizes.some((n) => (v.byte || 0) + v.length > n)) bad('reads past the end of the reply');
    }
  }
  return [...new Set([...problems, ...car.guides.flatMap((g) => checkGuide(g, ids))])];
}

export { checkCar, checkGuide };
