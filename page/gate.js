// The first screen. This app is an unfinished project for people who read its source code, so it asks for
// words that are only in there. It keeps casual visitors out; it is not a lock, and hides nothing.
import { ENTRY_WORDS } from '../obd-ble.js';

const KEY = 'obdurate-gate';
const tidy = (text) => text.trim().toLowerCase().replace(/\s+/g, ' ');

// Resolves when the words were typed, now or earlier on this phone. Other words ask everyone again.
function passGate({ page, loading, form, input, note }, storage) {
  const read = () => { try { return storage.getItem(KEY); } catch (e) { return null; } };
  const keep = () => { try { storage.setItem(KEY, ENTRY_WORDS); } catch (e) { /* it will ask again next time */ } };
  const open = () => page.classList.remove('locked');
  if (read() === ENTRY_WORDS) { open(); return Promise.resolve(); }
  loading.hidden = true;
  form.hidden = false;
  return new Promise((resolve) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (tidy(input.value) !== ENTRY_WORDS) {
        note.textContent = 'Those are not the words. They are in the source code, where the commands sent to the car are listed.';
        return;
      }
      input.blur();
      keep();
      open();
      resolve();
    });
  });
}

export { passGate };
