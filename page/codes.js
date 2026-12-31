// The table of trouble codes: what each module reports now, and what it reported before.
import { msg, t, currentLanguage } from '../lang.js';
import { add, addButton } from './element.js';
import { guidesFor, meaningOf } from '../guides.js';
import { moduleCodes, STANDARD } from '../messages.js';

// One item per module that ever had a code: { target, name, t, codes, lines, guides, canClear },
// with texts as messages. A line is { code, meaning, state: [messages], bad }.
function codeHistory(state, profile) {
  const modules = Object.create(null);
  const scan = { t: state.started, codes: {}, active: {} };
  for (const [target, r] of Object.entries(moduleCodes(state.entries))) {
    scan.codes[target] = r.codes;
    scan.active[target] = r.active;
    if (r.isNew) (scan.raw ||= {})[target] = { '19020D': ['59'] };
  }
  if (state.codes) { // the standard engine codes of the full scan
    scan.kinds = state.codes;
    scan.codes[STANDARD] = [...new Set(Object.values(state.codes).flat())];
  }
  for (const check of [scan, ...state.checks]) {
    for (const [target, codes] of Object.entries(check.codes)) {
      const m = modules[target] ||= { seen: new Set(), cleared: new Set(), returned: new Set() };
      const kinds = target === STANDARD ? check.kinds : null;
      // A permanent code stays after clearing, so it alone does not mean that a fault came back.
      const lasting = (code) => !!kinds && !kinds.stored.includes(code) && !kinds.pending.includes(code);
      codes.forEach((code) => { m.seen.add(code); if (m.cleared.has(code) && !lasting(code)) m.returned.add(code); });
      if (check.clear === target && check.accepted) m.cleared = new Set([...m.cleared, ...codes]);
      Object.assign(m, { codes, kinds, active: check.active[target], t: check.t, clearable: codes.filter((code) => !lasting(code)) });
    }
  }
  const kindOf = (kinds, code) => (kinds.stored.includes(code) ? msg('Stored: confirmed by the car')
    : kinds.pending.includes(code) ? msg('Pending: seen, but not confirmed yet')
      : msg('Permanent: it cannot be cleared. The car removes it after its own tests have passed'));
  const word = ({ codes, active, kinds, returned }, code) => {
    if (!codes.includes(code)) return { state: [msg('Gone at the last check')], bad: false };
    const now = kinds ? kindOf(kinds, code) : !active ? msg('Stored: present now or from the past') : active.includes(code) ? msg('PRESENT NOW') : msg('From the past, not present now');
    const came = returned.has(code) ? msg('CAME BACK after it was cleared: the car reports the fault again') : null;
    return { state: came && (active || kinds) ? [came, now] : [came || now], bad: !!came || !!(active && active.includes(code)) };
  };
  return Object.entries(modules).filter(([, m]) => m.seen.size).map(([target, m]) => ({
    target,
    name: profile.moduleNames[target] || msg('Module {id}', { id: target }),
    t: m.t,
    codes: m.codes,
    lines: [...m.seen].map((code) => ({ code, meaning: meaningOf(code, profile.guides), ...word(m, code) })),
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

// The general explanation of a code, from OBDex. More, with the original sources, is loaded when it is opened.
function addExplanation(block, code, { causes }, details) {
  const box = add(block, 'details', '', 'explain');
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
    add(body, 'small', 'OBDex');
  });
}

// explain(code) gives the general explanation or null; details(code) resolves to more.
function showCodes(table, history, { disabled, onClear, onGuide, explain = () => null, details }) {
  table.textContent = '';
  const button = (...what) => { addButton(...what).disabled = disabled; };
  for (const { target, name, t: at, codes, lines, guides, canClear } of history) {
    const cell = table.insertRow().insertCell();
    add(cell, 'strong', t(name));
    add(cell, 'small', ` ${t('checked {time}', { time: new Date(at).toLocaleString(currentLanguage()) })}`);
    for (const { code, meaning, state, bad } of lines) {
      const block = add(cell, 'div', '', 'code');
      add(block, 'strong', code);
      add(block, 'span', ` ${state.map((s) => t(s)).join('. ')}`, bad ? 'bad' : '');
      const general = explain(code);
      const says = add(block, 'div', meaning ? t(meaning) : general ? general.title : t('No explanation in the app yet. Search for this code with the make of your car.'));
      if (!meaning && general) says.lang = 'en';
      if (general) addExplanation(block, code, general, details);
    }
    for (const guide of guides) button(cell, t('What could be checked? {guide}', { guide: guide.label }), () => onGuide(guide));
    if (canClear) button(cell, t('Clear'), () => onClear(target, codes), 'clear');
  }
}

export { codeHistory, showCodes };
