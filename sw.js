// Keeps a copy of the app in browsers that allow it, so that it opens without internet.
// The copy is always one complete version: a new one is downloaded beside it, and used the
// next time the page is opened. The explanations of the codes (codes/) are kept separately,
// when they are used or when the user asks for them (page/offline.js).
/* global self, caches, clients */
'use strict';

const APP = 'obdurate-app-';
const DATA = 'obdurate-data'; // also in page/offline.js
const DONE = 'complete'; // written last, so a half downloaded version is never used
const ACTIVE = 'active-version';
const at = (path) => new URL(path, self.registration.scope).href;

async function download(path) {
  const reply = await fetch(at(path), { cache: 'no-cache' });
  if (!reply.ok) throw new Error(`${path}: ${reply.status}`);
  return reply;
}

// Every file of the app, found from the page and the lists of makes and languages.
async function downloadApp() {
  const files = new Map();
  const get = async (path) => {
    if (!files.has(path)) files.set(path, await download(path));
    return files.get(path).clone();
  };
  const json = async (path) => (await get(path)).json();
  const html = await (await get('./')).text();
  const [makes, languages] = await Promise.all([json('cars/index.json'), json('lang/index.json')]);
  const names = ['common', ...Object.keys(makes)];
  const others = Object.keys(languages).filter((code) => code !== 'en');
  const own = [...html.matchAll(/<(?:script|img|link rel="(?:icon|apple-touch-icon|stylesheet)")[^>]* (?:src|href)="([^":]+)"/g)].map((m) => m[1]);
  await Promise.all([
    ...[...own, 'demo-car.js', 'note.js', 'page/my-car.js', 'page/inside.js', 'page/cleared.js', 'page/agent.js', 'credits.json', 'codes/index.json'].map(get),
    ...names.map(async (name) => {
      const { more, moreCodes, guides } = await json(`cars/${name}.json`);
      const texts = typeof guides === 'string' ? others.map((code) => guides.replace('guides/', `guides/${code}/`)) : [];
      await Promise.all([more, moreCodes, guides, ...texts].filter((file) => typeof file === 'string').map((file) => get(`cars/${file}.json`)));
    }),
    ...others.flatMap((code) => [`lang/${code}.json`, ...names.map((name) => `cars/${code}/${name}.json`)]).map(get),
  ]);
  return files;
}

// The complete versions on this device, oldest first.
async function versions() {
  const found = [];
  for (const name of (await caches.keys()).filter((n) => n.startsWith(APP)).sort()) {
    if (await (await caches.open(name)).match(at(DONE))) found.push(name);
  }
  return found;
}

async function isSame(name, files) {
  const cache = await caches.open(name);
  if ((await cache.keys()).length !== files.size + 1) return false;
  for (const [path, reply] of files) {
    const old = await cache.match(at(path));
    if (!old || await old.text() !== await reply.clone().text()) return false;
  }
  return true;
}

// Resolves to true if a new version was stored.
async function update() {
  const files = await downloadApp();
  const newest = (await versions()).at(-1);
  if (newest && await isSame(newest, files)) return false;
  const name = APP + String(Date.now()).padStart(15, '0');
  const cache = await caches.open(name);
  await Promise.all([...files].map(([path, reply]) => cache.put(at(path), reply)));
  await cache.put(at(DONE), new Response('yes'));
  return !!newest;
}

// Opening the page moves to the newest version; its other files then come from the same one.
async function openPage(event) {
  const all = await versions();
  const newest = all.at(-1);
  if (!newest) return fetch(event.request);
  await (await caches.open(DATA)).put(at(ACTIVE), new Response(newest));
  event.waitUntil((async () => {
    for (const name of (await caches.keys()).filter((n) => n.startsWith(APP) && n !== newest)) await caches.delete(name);
    if (await update()) for (const page of await clients.matchAll()) page.postMessage('new version');
  })().catch(() => {})); // no internet: the copy stays as it is
  return (await caches.open(newest)).match(at('./'));
}

async function appFile(request) {
  const active = await (await caches.open(DATA)).match(at(ACTIVE));
  const found = active && await (await caches.open(await active.text())).match(request, { ignoreSearch: true });
  return found || fetch(request);
}

// Explanations: the newest if the internet answers in time, else the copy.
async function codeFile(request) {
  const cache = await caches.open(DATA);
  const copy = await cache.match(request);
  const fresh = fetch(request).then(async (reply) => {
    if (reply.ok) await cache.put(request, reply.clone());
    return reply;
  });
  if (!copy) return fresh;
  fresh.catch(() => {});
  const late = new Promise((resolve) => setTimeout(resolve, 3000, copy));
  return Promise.race([fresh.then((reply) => (reply.ok ? reply : copy), () => copy), late]);
}

self.addEventListener('message', (event) => {
  if (event.data !== 'new version?') return;
  event.waitUntil((async () => {
    const active = await (await caches.open(DATA)).match(at(ACTIVE));
    if (active && (await versions()).at(-1) !== await active.text()) event.source.postMessage('new version');
  })());
});
self.addEventListener('install', (event) => { event.waitUntil(update()); });
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const scope = self.registration.scope;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const path = request.url.slice(scope.length).replace(/[?#].*/, '');
  if (request.mode === 'navigate') {
    if (path === '' || path === 'index.html') event.respondWith(openPage(event));
  } else if (/^codes\/(?!index\.json)/.test(path)) event.respondWith(codeFile(request));
  else event.respondWith(appFile(request));
});
