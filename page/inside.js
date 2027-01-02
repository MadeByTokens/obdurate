// What a full scan saved about one module: named values, its own texts, and the rest as it came.
import { t, reading, currentLanguage } from '../lang.js';
import { hex, CODE_READS, KINDS } from '../messages.js';
import { answersTo, scannedValues } from '../ai.js';
import { add } from './element.js';

const isList = (cmd) => /^(0[1269]|21)[02468ACE]0(00)?$/.test(cmd); // which items the module has
const isCodes = (cmd) => /^19/.test(cmd) || [...CODE_READS, ...Object.values(KINDS)].includes(cmd);
// Without the VIN and serial numbers: those are only in the folded part, under its warning.
const isAbout = (cmd) => /^(09|1A|22F1)/.test(cmd) && !['0902', '1A8C', '1A90', '22F18C', '22F190'].includes(cmd);
const textIn = (data) => (String.fromCharCode(...data).match(/[ -~]{5,}/g) || []).map((x) => x.trim()).join(' ');

function addValues(box, title, rows) {
  if (!rows.length) return;
  add(box, 'strong', title);
  const table = add(box, 'table');
  for (const { name, text, alert } of rows) {
    const row = table.insertRow();
    row.insertCell().textContent = t(name);
    row.insertCell().textContent = reading(text);
    row.className = alert ? 'alert' : '';
  }
}

function showInside(box, { entries, profile, target }) {
  box.textContent = '';
  const answered = entries.filter((e) => e.target === target && !isList(e.cmd) && !isCodes(e.cmd) && answersTo(e).length);
  if (!answered.length) { add(box, 'p', t('Nothing else is saved about this module. A full scan reads its values.')); return; }
  add(box, 'p', t('From the full scan, {time}. These are not live values.', { time: new Date(answered[0].t).toLocaleString(currentLanguage()) }));
  addValues(box, t('Values'), scannedValues(answered, profile, false));
  addValues(box, t('Values when the fault was stored'), scannedValues(answered, profile, true));

  const texts = answered.filter((e) => isAbout(e.cmd)).flatMap((e) => answersTo(e).map(({ data }) => textIn(data.slice(e.cmd.length / 2)))).filter(Boolean);
  if (texts.length) {
    add(box, 'strong', t('What the module says about itself, such as part and software numbers'));
    const list = add(box, 'ul');
    for (const text of new Set(texts)) add(list, 'li', text);
  }

  const isNamed = (e) => scannedValues([e], profile, e.cmd.startsWith('02')).length > 0;
  const rest = answered.filter((e) => !isNamed(e));
  if (!rest.length) return;
  const fold = add(box, 'details');
  add(fold, 'summary', t('Answers that the app cannot translate: {n}', { n: rest.length }));
  add(fold, 'p', t('The question, then the answer, as the car sent it. They can include numbers that identify your car, such as the VIN: do not post them.'));
  add(fold, 'pre', rest.flatMap((e) => answersTo(e).map(({ data }) => `${e.cmd}: ${data.slice(e.cmd.length / 2).map((b) => hex(b)).join(' ')}`)).join('\n'));
}

export { showInside };
