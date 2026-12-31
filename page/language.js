// The language of the page: chosen by the user, or the phone's. It also brings the guides' texts,
// which are loaded with the guides and not before.
import { t, choose, load, use, add, guideTexts, currentLanguage } from '../lang.js';
import { errorText } from '../obd-ble.js';
import { translatePage } from './translate.js';

// `select` is the page's list of languages, `others` are more lists of the same languages.
// onChange() redraws what translatePage does not reach.
function createLanguage({ select, others = [] }, { read, store, status, log, onChange }) {
  const guideFiles = new Set();

  // All texts of a language, with those of the guides that are loaded.
  const textsOf = (code) => load(read, code, [...guideFiles]);

  // Without its file a language is not used, and the page stays in the one it has.
  async function speak(code) {
    let texts;
    let known;
    do { // again if a guide came in meanwhile
      known = guideFiles.size;
      texts = await textsOf(code);
    } while (known !== guideFiles.size);
    use(code, texts);
    translatePage(document);
  }

  select.addEventListener('change', async () => {
    try {
      await speak(select.value);
      store.chooseLanguage(currentLanguage());
    } catch (e) {
      status(t('Could not load this language. Check the internet connection.'));
      select.value = currentLanguage();
      return;
    }
    onChange();
  });

  return {
    textsOf,

    async start() {
      try {
        const names = await read('lang/index');
        for (const [code, name] of Object.entries(names)) for (const list of [select, ...others]) list.add(new Option(name, code));
        await speak(names[store.language] ? store.language : choose(navigator.languages || [navigator.language], Object.keys(names)));
      } catch (e) { log(`Language not loaded: ${errorText(e)}`); }
      select.value = currentLanguage();
    },

    // Reads a file of cars/. A guide comes with its texts in the language in use, or not at all.
    async readCar(name) {
      if (!name.startsWith('guides/')) return read(`cars/${name}`);
      const code = currentLanguage();
      guideFiles.add(name);
      try {
        const [guides, texts] = await Promise.all([read(`cars/${name}`), code === 'en' ? {} : read(guideTexts(name, code))]);
        add(code, texts);
        return guides;
      } catch (e) { guideFiles.delete(name); throw e; }
    },
  };
}

export { createLanguage };
