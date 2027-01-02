// Getting ready for a place without internet. Where the browser can keep a copy of the app
// (sw.js), it then opens without internet. Elsewhere, such as in most iPhone apps that open
// web pages, everything is loaded ahead and lasts as long as the page stays open.
import { t, guideTexts } from '../lang.js';

const DATA = 'obdurate-data'; // also in sw.js

// Reads JSON files, each from the internet once at most after `keep`. null = no such file.
function createReader(fetchFile = (url) => fetch(url)) {
  const kept = new Map();
  const read = async (name) => {
    if (kept.has(name)) return kept.get(name);
    const reply = await fetchFile(`${name}.json`);
    if (!reply.ok) throw new Error(`${name}.json: ${reply.status}`);
    return reply.json();
  };
  let list = null;
  return {
    read,
    // Only some groups of codes have a file; asking for the others would fail without internet.
    async readCodes(name) {
      const [, folder, block] = name.split('/');
      list ||= read('codes/index').catch((e) => { list = null; throw e; });
      return (await list)[folder].includes(block) ? read(name) : null;
    },
    // Loads these files and keeps them; `store` also gets each reply.
    async keep(names, { onProgress = () => {}, store = null } = {}) {
      let done = 0;
      const queue = [...names];
      const work = async () => {
        for (let name = queue.shift(); name; name = queue.shift()) {
          const reply = await fetchFile(`${name}.json`);
          if (!reply.ok) throw new Error(`${name}.json: ${reply.status}`);
          if (store) await store(`${name}.json`, reply.clone());
          kept.set(name, await reply.json());
          onProgress(done += 1, names.length);
        }
      };
      await Promise.all(Array.from({ length: 6 }, work));
    },
  };
}

// Everything that a car visit can need, except the long details of the codes.
async function filesFor(read) {
  const [makes, languages, codes] = await Promise.all([read('cars/index'), read('lang/index'), read('codes/index')]);
  const names = ['common', ...Object.keys(makes)];
  const cars = await Promise.all(names.map((name) => read(`cars/${name}`)));
  const isFile = (file) => typeof file === 'string';
  const guides = cars.map((car) => car.guides).filter(isFile);
  const more = [...cars.map((car) => car.more).filter(isFile), ...cars.map((car) => car.moreCodes).filter(isFile), ...guides];
  return ['cars/index', 'lang/index', 'codes/index', 'credits', ...[...names, ...more].map((name) => `cars/${name}`),
    ...Object.keys(languages).filter((code) => code !== 'en').flatMap((code) => [`lang/${code}`, ...names.map((name) => `cars/${code}/${name}`), ...guides.map((file) => guideTexts(file, code))]),
    ...codes.short.map((block) => `codes/short/${block}`)];
}

function createOffline({ button, note, newVersion }, { reader, serviceWorker = navigator.serviceWorker, log }) {
  let copy = null; // resolves when the browser has a complete copy of the app
  if (serviceWorker) {
    serviceWorker.addEventListener('message', ({ data }) => { if (data === 'new version') newVersion.hidden = false; });
    // It may have arrived before this page listened.
    if (serviceWorker.controller) serviceWorker.controller.postMessage('new version?');
    copy = serviceWorker.register('sw.js').then(() => serviceWorker.ready);
    copy.catch((e) => log(`No copy for offline use: ${e.message || e}`));
  }
  const say = (text) => { note.textContent = text; note.hidden = false; };
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const cache = copy && globalThis.caches ? await caches.open(DATA) : null;
      await reader.keep(await filesFor(reader.read), {
        onProgress: (n, all) => say(t('Downloading {n} of {all}…', { n, all })),
        store: cache && ((name, reply) => (name.startsWith('codes/') && name !== 'codes/index.json' ? cache.put(name, reply) : null)),
      });
      const isKept = !!copy && await copy.then(() => true, () => false);
      if (isKept && navigator.storage && navigator.storage.persist) await navigator.storage.persist().catch(() => false);
      say(isKept ? t('Ready. The app now opens on this phone without internet. The browser can delete the copy when space runs low, so try it before you leave: turn on airplane mode and open this page again.')
        : t('Ready, but this browser cannot keep the app. Leave this page open: it works without internet until it is closed or reloaded.'));
    } catch (e) {
      say(t('Not everything could be downloaded. Check the internet connection and try again.'));
      log(`Offline files: ${e.message || e}`);
    }
    button.disabled = false;
  });
}

export { createReader, filesFor, createOffline };
