// Shows when the engine's codes were last cleared, and which self-tests have finished.
import { t, currentLanguage } from '../lang.js';
import { add } from './element.js';

// The largest number a car can count to: then it only says "at least".
const amount = (value, most, text) => (value === null ? t('The car does not say') : value >= most ? t('at least {amount}', { amount: text }) : text);

function showCleared(section, report) {
  section.textContent = '';
  section.hidden = false;
  add(section, 'p', t(report.text), report.verdict === 'recent' || report.verdict === 'open' ? 'warn' : '');
  const { km, starts, minutes, tests } = report;
  const table = add(section, 'table', '');
  const row = (name, value, alert = false) => {
    const line = table.insertRow();
    line.className = alert ? 'alert' : '';
    line.insertCell().textContent = name;
    line.insertCell().textContent = value;
  };
  const number = (n) => n.toLocaleString(currentLanguage());
  if (report.verdict !== 'unknown' || tests) {
    row(t('Driven since the codes were cleared'), amount(km, 65535, km === null ? '' : `${number(km)} km (${number(Math.round(km * 0.621371))} mi)`));
    row(t('Warm starts since then'), amount(starts, 255, starts === null ? '' : number(starts)));
    row(t('Engine time since then'), amount(minutes, 65535, minutes === null ? '' : `${number(Math.floor(minutes / 60))} h ${minutes % 60} min`));
  }
  for (const { name, done } of tests || []) row(t('Self-test: {name}', { name }), done ? t('finished') : t('not finished'), !done);
  add(section, 'small', t('This is about the engine only. Other modules, such as the brakes or airbag, do not tell when they were cleared.'));
}

export { showCleared };
