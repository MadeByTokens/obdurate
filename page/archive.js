// Earlier sessions, kept on the phone. They are in the browser's database, because a long
// drive is too large for the storage that holds the current session.
const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

// Each session is stored whole in `data`, and in short in `index` for the list.
function createArchive(indexedDB, name = 'obdurate') {
  let opening = null;
  const open = () => {
    if (!indexedDB) return Promise.reject(new Error('no database'));
    if (!opening) {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('index', { keyPath: 'id' });
        request.result.createObjectStore('data');
      };
      opening = done(request);
      opening.catch(() => { opening = null; });
    }
    return opening;
  };
  // Resolves only when everything is really stored.
  async function change(work) {
    const change = (await open()).transaction(['index', 'data'], 'readwrite');
    const finished = new Promise((resolve, reject) => {
      change.oncomplete = () => resolve();
      change.onerror = change.onabort = () => reject(change.error || new Error('not stored'));
    });
    work(change.objectStore('index'), change.objectStore('data'));
    return finished;
  }
  const read = async (store, get) => done(get((await open()).transaction(store).objectStore(store)));

  return {
    // The newest first: [{ id, name, started, codes, answers, samples }]
    list: async () => (await read('index', (s) => s.getAll())).sort((a, b) => (a.started < b.started ? 1 : -1)),
    get: (id) => read('data', (s) => s.get(id)),
    put: (state, summary) => change((index, data) => { index.put({ ...summary, id: state.id }); data.put(state, state.id); }),
    remove: (id) => change((index, data) => { index.delete(id); data.delete(id); }),
  };
}

export { createArchive };
