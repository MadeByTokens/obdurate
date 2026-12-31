// The note for the workshop: shown first, changed as the user likes, then shared, sent by
// email or copied.
import { t } from '../lang.js';

// from.write(language) resolves to { subject, text }; from.vin() is the VIN or null;
// from.language is the language of the page.
function createNote(section, from) {
  const $ = (id) => section.querySelector(`#${id}`);
  const [language, text, addVin, status] = ['noteLanguage', 'noteText', 'noteVin', 'noteStatus'].map($);
  const say = (message) => { status.textContent = message; };
  let subject = '';
  let written = ''; // as the app wrote it, to notice changes
  let current = null;

  const vinLine = () => `\n\nVIN: ${from.vin()}`;
  const withoutLine = () => text.value.split(vinLine()).join('');

  async function write(wanted) {
    language.disabled = true;
    try {
      ({ subject, text: written } = await from.write(wanted));
      text.value = written + (addVin.checked ? vinLine() : '');
      text.lang = wanted;
      current = wanted;
      say('');
    } catch (e) { say(t('Could not write the note. Check the internet connection.')); }
    language.value = current || wanted;
    language.disabled = false;
  }
  const mayReplace = () => withoutLine() === written || confirm(t('Write the note again? Your changes to it will be lost.'));

  language.addEventListener('change', () => {
    if (mayReplace()) write(language.value);
    else language.value = current;
  });
  addVin.addEventListener('change', () => { text.value = withoutLine() + (addVin.checked ? vinLine() : ''); });

  $('noteShare').addEventListener('click', async () => {
    if (!navigator.share) { say(t('Sharing is not available here. Use Email or Copy.')); return; }
    try { await navigator.share({ text: text.value }); } catch (e) {
      if (e.name !== 'AbortError') say(t('Sharing did not work. Use Email or Copy.'));
    }
  });
  $('noteEmail').addEventListener('click', () => {
    const a = document.createElement('a');
    const body = text.value.replace(/\r?\n/g, '\r\n');
    a.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    a.click();
    say(t('If no email opens, use Copy.'));
  });
  $('noteCopy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      say(t('Copied.'));
    } catch (e) {
      text.focus();
      text.select();
      say(t('Copying did not work. The text is selected: copy it by hand.'));
    }
  });
  $('noteClose').addEventListener('click', () => { section.hidden = true; });

  return {
    async open() {
      const wasOpen = !section.hidden;
      section.hidden = false;
      $('noteVinRow').hidden = !from.vin();
      section.scrollIntoView();
      if (wasOpen && !mayReplace()) return;
      addVin.checked = false; // to be chosen each time
      await write(wasOpen && current ? current : from.language);
    },
  };
}

export { createNote };
