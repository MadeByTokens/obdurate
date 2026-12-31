// The list of earlier sessions: open, delete, or read one from a file.
import { t, currentLanguage } from '../lang.js';
import { errorText } from '../obd-ble.js';
import { vinOf } from '../messages.js';
import { readFile, summaryOf, hasContent } from '../session.js';
import { add, addButton } from './element.js';

// store holds the current session; onChange() redraws the page for another one.
function createSessions({ list, file }, { archive, store, status, onChange }) {
  const say = (e) => status(t((e && e.said) || t('That did not work: {error}', { error: errorText(e) })));

  const keepCurrent = async () => {
    if (hasContent(store.state)) await archive.put(store.state, summaryOf(store.state));
  };

  async function show() {
    let sessions = [];
    try { sessions = await archive.list(); } catch (e) { /* no database: then there are none */ }
    list.textContent = '';
    for (const s of sessions.filter((x) => x.id !== store.state.id)) {
      const cell = list.insertRow().insertCell();
      add(cell, 'strong', s.name || t('Without a name'));
      add(cell, 'div', [new Date(s.started).toLocaleString(currentLanguage()),
        t('{n} answers and {m} live samples', { n: s.answers, m: s.samples }), s.codes.join(', ')].filter(Boolean).join(' · '));
      const button = (text, action) => addButton(cell, text, () => action().catch(say));
      button(t('Open'), async () => {
        const found = await archive.get(s.id);
        await keepCurrent();
        await use(found);
      });
      button(t('Delete'), async () => {
        if (!confirm(t('Delete this session from this phone? This cannot be undone.'))) return;
        await archive.remove(s.id);
        await show();
      });
    }
  }

  // If a session cannot be shown, the one before comes back.
  async function use(state) {
    const before = store.state;
    try {
      store.use(state);
      await onChange();
    } catch (e) {
      store.use(before);
      await onChange();
      throw e;
    }
    show();
  }

  file.addEventListener('change', async () => {
    try {
      const [chosen] = file.files;
      if (!chosen) return;
      const state = readFile(await chosen.text());
      // Nobody can tell whose car this is, so it must not pass for the connected one.
      if (!state.vin && !vinOf(state.entries)) state.vin = 'removed';
      await keepCurrent();
      await use(state);
      await archive.put(state, summaryOf(state));
      status(t('File opened.'));
    } catch (e) { say(e); } finally { file.value = ''; }
  });

  return {
    show,
    // Keeps the current session in the list and begins a new one. False if the user
    // does not want to lose a session that cannot be kept.
    async startNew(options) {
      try { await keepCurrent(); } catch (e) {
        if (!confirm(t('This session could not be kept on the phone. Start a new one anyway, and lose it?'))) return false;
      }
      store.startOver(options);
      await onChange();
      await show();
      return true;
    },
  };
}

export { createSessions };
