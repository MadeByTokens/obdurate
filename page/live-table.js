// The latest values while recording.
import { t, reading } from '../lang.js';

function createLiveTable(table, profile) {
  const cells = {};
  table.textContent = '';
  return (key, bytes) => {
    for (const { name, text, alert } of profile.decode(key, bytes)) {
      if (!cells[name]) {
        const row = table.insertRow();
        row.insertCell().textContent = t(name);
        cells[name] = row.insertCell();
      }
      cells[name].textContent = reading(text);
      cells[name].parentElement.className = alert ? 'alert' : '';
    }
  };
}

export { createLiveTable };
