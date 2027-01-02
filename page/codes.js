// The table of trouble codes: what each module reports now, and what it reported before.
import { msg, t, currentLanguage } from '../lang.js';
import { add, addButton } from './element.js';
import { codeInfo, guidesFor, meaningsOf } from '../guides.js';
import { moduleReads, standardRead, STANDARD } from '../messages.js';

// What the full scan read, as one check per module, each with its own time.
function scanChecks(state) {
  const at = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : state.started);
  const checks = Object.entries(moduleReads(state.entries)).map(([target, r]) => (r.listed
    ? { t: at(r.t), codes: { [target]: r.codes }, active: { [target]: r.active } }
    : { t: at(r.t), codes: {}, active: {}, unknown: [target] }));
  if (state.codes) { // the standard engine codes
    const asked = standardRead(state.entries);
    const codes = [...new Set(Object.values(state.codes).flat())];
    checks.push({ t: at(asked && asked.t), active: {}, kinds: state.codes,
      ...(asked && !asked.listed && !codes.length ? { codes: {}, unknown: [STANDARD] } : { codes: { [STANDARD]: codes } }) });
  }
  return checks;
}

// Every module asked for codes, by address, at its last check. Only from the session, so that
// an opened file shows the same.
function modulesOf(state, { secondAddress }) {
  const modules = Object.create(null);
  const moduleAt = (target) => (modules[target] ||= { seen: new Set(), cleared: new Set(), returned: new Set() });
  const inOrder = [...scanChecks(state), ...state.checks].sort((a, b) => new Date(a.t) - new Date(b.t));
  for (const check of inOrder) {
    for (const target of check.unknown || []) Object.assign(moduleAt(target), { unread: true, asked: check.t });
    for (const [target, codes] of Object.entries(check.codes)) {
      const m = moduleAt(target);
      const kinds = target === STANDARD ? check.kinds : null;
      // A permanent code stays after clearing, so it alone does not mean that a fault came back.
      const lasting = (code) => !!kinds && !kinds.stored.includes(code) && !kinds.pending.includes(code);
      codes.forEach((code) => { m.seen.add(code); if (m.cleared.has(code) && !lasting(code)) m.returned.add(code); });
      if (check.clear === target && check.accepted) m.cleared = new Set([...m.cleared, ...codes]);
      Object.assign(m, { codes, kinds, active: check.active[target], t: check.t, asked: check.t, unread: false, clearable: codes.filter((code) => !lasting(code)) });
    }
  }
  // Two known addresses of one module are shown as one, unless the second told something else.
  for (const [second, main] of Object.entries(secondAddress)) {
    const [a, b] = [modules[main], modules[second]];
    if (!a || !b || a.unread || b.unread || [...b.seen].some((code) => !a.seen.has(code))) continue;
    const isSame = a.codes.length === b.codes.length && b.codes.every((code) => a.codes.includes(code));
    if (!isSame && new Date(b.asked) >= new Date(a.asked)) continue;
    a.ids = [main, second];
    delete modules[second];
  }
  return modules;
}

const nameOf = (profile, target) => profile.moduleNames[target] || msg('Module {id}', { id: target });

// The modules without codes: { clean, unread, waiting: [{ target, name, t, ids }], bodySkipped }
function otherModules(state, profile) {
  const modules = modulesOf(state, profile);
  const pick = (test) => Object.entries(modules).filter(([, m]) => !m.seen.size && test(m)).map(([target, m]) => ({ target, name: nameOf(profile, target), t: m.asked, ids: m.ids }));
  const last = state.checks.filter((c) => !c.clear).at(-1);
  return {
    clean: pick((m) => !m.unread),
    unread: pick((m) => m.unread),
    waiting: (state.modules || []).filter((target) => !modules[target] && !modules[profile.secondAddress[target]]).map((target) => ({ target, name: nameOf(profile, target) })),
    bodySkipped: !!(last && last.bodySkipped) && !state.modules,
  };
}

// One item per module that ever had a code: { target, name, t, ids, codes, unread, lines, guides, canClear },
// with texts as messages. A line is { code, meaning, state: [messages], short, bad }; `short` is
// for the summary of the module, or null.
function codeHistory(state, profile) {
  const kindOf = (kinds, code) => (kinds.stored.includes(code) ? msg('Stored: confirmed by the car')
    : kinds.pending.includes(code) ? msg('Pending: seen, but not confirmed yet')
      : msg('Permanent: it cannot be cleared. The car removes it after its own tests have passed'));
  const word = ({ codes, active, kinds, returned }, code) => {
    if (!codes.includes(code)) return { state: [msg('Gone at the last check')], short: null, bad: false };
    const now = kinds ? kindOf(kinds, code) : !active ? msg('Stored: present now or from the past') : active.includes(code) ? msg('PRESENT NOW') : msg('From the past, not present now');
    const came = returned.has(code) ? msg('CAME BACK after it was cleared: the car reports the fault again') : null;
    const isNow = !!active && active.includes(code);
    return { state: came && (active || kinds) ? [came, now] : [came || now], short: came ? msg('CAME BACK') : isNow ? msg('PRESENT NOW') : null, bad: !!came || isNow };
  };
  return Object.entries(modulesOf(state, profile)).filter(([, m]) => m.seen.size).map(([target, m]) => ({
    target,
    name: nameOf(profile, target),
    t: m.t,
    ids: m.ids, // if it has two addresses
    codes: m.codes,
    unread: m.unread,
    lines: [...m.seen].map((code) => {
      const info = codeInfo(code, profile, target);
      const meaning = info ? (info.meanings.length === 1 ? info.meanings[0] : info.meanings) : null;
      return { code, meaning, meanings: info ? info.meanings : [], replacesGeneral: !!(info && info.replacesGeneral), inEnglish: !!(info && info.inEnglish), ...word(m, code) };
    }),
    guides: guidesFor([...m.seen], profile.guides),
    canClear: !!m.clearable.length && !profile.secondAddress[target],
  }));
}

function addList(parent, title, items, lang) {
  add(parent, 'strong', title);
  const list = add(parent, 'ul', '');
  list.lang = lang;
  items.forEach((item) => add(list, 'li', item));
}

// WebBLE on the iPhone may not react to a tap on a link to another site.
function addLinkHint(parent) {
  if (navigator.maxTouchPoints > 1 && /iPhone|iPad|Macintosh/.test(navigator.userAgent)) add(parent, 'small', t('If a link does not open, hold it and choose Open Link.'));
}

// A search that sends the code and what the car is called, nothing else.
const searchLink = (parent, text, car, code, more = '') => Object.assign(add(parent, 'a', text),
  { href: `https://www.google.com/search?q=${encodeURIComponent(`${[...car, `"${code}"`].filter(Boolean).join(' ')}${more}`)}`, target: '_blank', rel: 'noopener noreferrer' });

// Under each code. A bulletin is often for several years, so that search leaves out the year.
function addSearch(block, code, { make, model, year }) {
  const link = (text, ...rest) => searchLink(add(block, 'div', '', 'search'), text, ...rest);
  const words = (...car) => [...car, code].filter(Boolean).join(' ');
  link(t('Search Google: {words}', { words: words(year, make, model) }), [year, make, model], code);
  link(t('Search US bulletins of car makers: {words}', { words: words(make, model) }), [make, model], code, ' site:static.nhtsa.gov');
}

function addCodeMeaning(block, entry, general) {
  const list = meaningsOf(entry);
  const text = (item) => (entry.inEnglish ? String(item) : t(item));
  if (list.length > 1) {
    add(block, 'div', t('Depending on the model, this code can mean:'));
    const items = add(block, 'ul', '', 'meanings');
    if (entry.inEnglish) items.lang = 'en';
    list.forEach((item) => add(items, 'li', text(item)));
  } else if (list.length === 1) {
    const div = add(block, 'div', text(list[0]));
    if (entry.inEnglish) div.lang = 'en';
  } else if (general) {
    add(block, 'div', general.title).lang = 'en';
  } else {
    add(block, 'div', t('The app has no explanation for this code. Most such codes are specific to the make.'));
  }
}

// The general explanation of a code, from OBDex. More, with the original sources, is loaded when it is opened.
function addExplanation(box, code, { causes }, details) {
  add(box, 'summary', t('What it can mean, and what to discuss with an expert (in English)'));
  add(box, 'p', t("Everything in this part is from OBDex, an open database, and not from this app. How likely a cause is there is OBDex's own rating of the code in general: nobody has looked at your car."), 'warn');
  if (causes.length) addList(box, t('Causes that OBDex lists, with its rating'), causes.map(({ rating, text }) => `${text} (OBDex: ${rating})`), 'en');
  add(box, 'small', t('General information, not advice for your car: your make may use this code differently. You decide what is best or safe together with an expert who has examined your car.'));
  const more = add(box, 'details', '');
  add(more, 'summary', t('More, with the original sources (in English)'));
  const body = add(more, 'div', t('Loading…'));
  more.addEventListener('toggle', async () => {
    if (!more.open || more.dataset.loaded) return;
    let d;
    try { d = await details(code); } catch (error) { body.textContent = t('Could not load it. Check the internet connection.'); return; }
    more.dataset.loaded = 'yes';
    body.textContent = '';
    if (!d) { body.textContent = t('Nothing more is known about this code.'); return; }
    add(body, 'p', d.text).lang = 'en';
    const links = add(body, 'p', t('Original sources that OBDex names:'));
    for (const url of d.sources) {
      links.append(' ');
      Object.assign(add(links, 'a', new URL(url).hostname), { href: url, target: '_blank', rel: 'noopener noreferrer' });
    }
    add(body, 'small', 'OBDex ');
    addLinkHint(body);
  });
}

const checkedAt = (at) => t('checked {time}', { time: new Date(at).toLocaleString(currentLanguage()) });

// The line that stays in sight: the module, its codes now, and what stands out.
function addModuleSummary(fold, { name, codes, lines, unread }) {
  const line = add(fold, 'summary', '');
  add(line, 'strong', t(name));
  const text = add(line, 'div', codes.length ? t('Codes:') : t('No codes at the last check. Earlier:'));
  lines.filter(({ code }) => !codes.length || codes.includes(code)).forEach(({ code, short, bad }, i) => {
    text.append(i ? ', ' : ' ');
    add(text, 'span', short ? `${code} (${t(short)})` : code, bad ? 'bad' : '');
  });
  if (unread) add(line, 'div', t('Its codes could not be read at the last check. These are from before.'), 'bad');
}

const addAddresses = (parent, ids) => { if (ids) add(parent, 'small', ` ${t('Read at two addresses: {ids}', { ids: ids.join(', ') })}`); };

// explain(code) gives the general explanation or null; details(code) resolves to more.
// inside(box, target) shows what else is known about a module, when the user opens that.
// What the user opened stays open when the table is drawn again.
function showCodes(table, history, others, { car, disabled, onClear, onGuide, inside, explain = () => null, details }) {
  const opened = new Set([...table.querySelectorAll('details[open][data-fold]')].map((d) => d.dataset.fold));
  const addFold = (parent, id, className) => {
    const fold = add(parent, 'details', '', className);
    fold.dataset.fold = id;
    fold.open = opened.has(id);
    return fold;
  };
  const addInside = (parent, target, title, at, ids) => {
    const fold = addFold(parent, `${target} inside`, 'inside');
    add(fold, 'summary', title);
    if (at) add(fold, 'small', checkedAt(at));
    addAddresses(fold, ids);
    const box = add(fold, 'div');
    fold.addEventListener('toggle', () => { if (fold.open && !box.textContent) inside(box, target); });
  };
  table.textContent = '';
  const button = (...what) => { addButton(...what).disabled = disabled; };
  const heading = (title, about) => {
    const cell = table.insertRow().insertCell();
    add(cell, 'h3', title);
    if (about) add(cell, 'small', about);
  };
  const addModule = (item) => {
    const { target, t: at, ids, codes, lines, guides, canClear } = item;
    const cell = addFold(table.insertRow().insertCell(), target, 'module');
    addModuleSummary(cell, item);
    add(cell, 'small', checkedAt(at));
    addAddresses(cell, ids);
    for (const entry of lines) {
      const { code, state, bad, replacesGeneral } = entry;
      const block = add(cell, 'div', '', 'code');
      searchLink(add(block, 'strong'), code, [car.year, car.make, car.model], code);
      add(block, 'span', ` ${state.map((s) => t(s)).join('. ')}`, bad ? 'bad' : '');
      const general = replacesGeneral ? null : explain(code);
      addCodeMeaning(block, entry, general);
      if (general) addExplanation(addFold(block, `${target} ${code}`, 'explain'), code, general, details);
      addSearch(block, code, car);
    }
    add(cell, 'p', `${car.make ? t('Google receives the words in the link.') : t('Google receives the code. The app does not know the make, so results can be about others.')} ${t('Websites can be wrong, and a code can mean something else in another model.')} `, 'note');
    addLinkHint(cell.lastChild);
    addInside(cell, target, t('See its values'));
    for (const guide of guides) button(cell, t('What could be checked? {guide}', { guide: guide.label }), () => onGuide(guide));
    if (canClear) button(cell, t('Clear'), () => onClear(target, codes), 'clear');
  };
  const group = (items, show, ...title) => {
    if (!items.length) return;
    heading(...title);
    items.forEach(show);
  };
  const line = (text) => ({ target, name, t: at, ids }) => addInside(table.insertRow().insertCell(), target, text(t(name)), at, ids);
  const { clean, unread, waiting, bodySkipped } = others;
  group(history.filter((m) => m.codes.length), addModule, t('Parts of the car that reported a problem'));
  group(unread, line((name) => t('{name}: codes could not be read', { name })), t('Parts whose codes could not be read'), t('They answered, but not with a list of codes that the app can read. They may have codes.'));
  group(waiting, line((name) => t('{name}: not asked yet', { name })), t('Parts not asked for codes yet'), t('The full scan has not reached them. They may have codes.'));
  group(history.filter((m) => !m.codes.length), addModule, t('Earlier problems, gone at the last check'));
  group(clean, line((name) => t('{name}: no trouble codes', { name })), t('Parts that answered: no trouble codes'),
    t('A car only stores a code when it notices a problem. No code is the normal answer, but it does not prove that nothing is wrong.'));
  if (bodySkipped) add(table.insertRow().insertCell(), 'small', t('Body modules were not searched for. Only a full scan does that.'));
}

export { codeHistory, otherModules, showCodes };
