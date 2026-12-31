// "What the car says now": live rows that never pass off an old value as current.
import { t, reading, currentLanguage } from '../lang.js';
import { add } from './element.js';

const clock = (at) => new Date(at).toLocaleTimeString(currentLanguage());

function createPanel(table, time) {
  const rows = {};
  let latest = null;
  table.textContent = '';
  table.classList.remove('old');
  time.hidden = true;

  function addRow(name) {
    const row = table.insertRow();
    row.insertCell().textContent = t(name);
    const cell = row.insertCell();
    const value = add(cell, 'span');
    const note = add(cell, 'span', '', 'changes');
    return { row, value, note, changes: 0, text: null };
  }

  return {
    // text is null when there is no reading.
    show({ name, text, alert, isState, t: at }) {
      const r = rows[name] ||= addRow(name);
      r.value.textContent = text === null ? t('No reading') : reading(text);
      r.row.className = alert ? 'alert' : '';
      if (text === null) return;
      // Measured values always wobble; for on/off states a change is news. A gap is not a change.
      if (isState && r.text !== null && text !== r.text) {
        r.changes += 1;
        r.note.textContent = r.changes === 1 ? t('changed 1 time, last {time}', { time: clock(at) })
          : t('changed {n} times, last {time}', { n: r.changes, time: clock(at) });
      }
      r.text = text;
      latest = at;
      time.hidden = false;
      time.textContent = t('Live. Last answer {time}', { time: clock(latest) });
    },
    stop() {
      table.classList.add('old');
      if (latest) time.textContent = t('Not live. These are the values from {time}', { time: clock(latest) });
    },
  };
}

export { createPanel };
