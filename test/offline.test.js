// The copy for use without internet: in a real Chrome, with a server that is switched off.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { json, root } from './texts.js';
import { createReader, filesFor } from '../page/offline.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fromDisk = async (url) => {
  const file = path.join(root, url);
  return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('', { status: 404 });
};

test('getting ready loads every file, and later none is asked for again', async () => {
  let online = true;
  const asked = [];
  const reader = createReader(async (url) => { if (!online) throw new Error('offline'); asked.push(url); return fromDisk(url); });
  const names = await filesFor(reader.read);
  for (const make of Object.keys(json('cars/index.json'))) assert.ok(names.includes(`cars/${make}`) && names.includes(`cars/obdb/${make}`));
  assert.ok(names.includes('cars/codes/toyota'));
  assert.ok(names.includes('cars/guides/fr/toyota') && names.includes('cars/guides/pt/common'));
  assert.ok(!names.some((name) => name.includes('details')));
  let last = 0;
  await reader.keep(names, { onProgress: (n) => { last = n; } });
  assert.equal(last, names.length);
  const bytes = names.reduce((sum, name) => sum + fs.statSync(path.join(root, `${name}.json`)).size, 0);
  assert.ok(bytes < 3.1e6, `the page promises 3 MB, it is ${bytes}`);
  online = false;
  assert.ok((await reader.readCodes('codes/short/P04')).P0420);
  assert.equal(await reader.readCodes('codes/short/P1Z'), null);
  await assert.rejects(reader.readCodes('codes/details/P042'), /offline/);
});

const chrome = [process.env.CHROME, 'google-chrome', 'chromium', 'chromium-browser'].filter(Boolean).find((name) => {
  try { execFileSync(name, ['--version'], { stdio: 'ignore' }); return true; } catch (e) { return false; }
});

test('the app opens without internet, and moves to a new version as a whole', { skip: !chrome && !process.env.CI && 'Chrome not found' }, async () => {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  let edition = 'one';
  let isOnline = true;
  const server = http.createServer((request, response) => {
    if (!isOnline) { request.socket.destroy(); return; }
    const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\/app\/$/, '/app/index.html');
    const file = path.join(root, path.normalize(name.replace(/^\/app/, '')));
    if (!name.startsWith('/app/') || !fs.existsSync(file)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    let body = fs.readFileSync(file);
    if (/\/(index\.html|lang\.js)$/.test(name)) body = Buffer.concat([body, Buffer.from(name.endsWith('.js') ? `\nwindow.edition = '${edition}';` : `<!-- ${edition} -->`)]);
    response.end(body);
  });
  await new Promise((ready) => { server.listen(0, 'localhost', ready); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obdurate-offline-'));
  const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--lang=en', `--user-data-dir=${dir}`,
    '--remote-debugging-port=0', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
  let socket;
  try {
    const portFile = path.join(dir, 'DevToolsActivePort');
    for (let i = 0; i < 200 && !(fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('\n')); i++) await wait(50);
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    socket = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
    await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
    const waiting = new Map();
    let n = 0;
    socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (waiting.has(m.id)) waiting.get(m.id)(m.result); };
    const send = (method, params) => new Promise((resolve) => { waiting.set(++n, resolve); socket.send(JSON.stringify({ id: n, method, params })); });
    const run = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception ? exceptionDetails.exception.description : exceptionDetails.text);
      return result.value;
    };
    const until = async (expression) => {
      for (let i = 0; i < 300; i++) { if (await run(expression).catch(() => false)) return; await wait(50); }
      assert.fail(`never happened: ${expression}`);
    };
    const open = async () => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `http://localhost:${server.address().port}/app/` });
      await until("document.documentElement.dataset.ready === 'yes'");
    };

    // The first visit asks for the words from the source code, later ones do not.
    await send('Page.navigate', { url: `http://localhost:${server.address().port}/app/` });
    await until("!document.getElementById('gateForm').hidden");
    await run("document.getElementById('gateWords').value = 'my car my risk'; document.querySelector('#gateForm button').click()");
    await until("document.documentElement.dataset.ready === 'yes'");
    await open();
    await run("document.getElementById('terms').close(); document.getElementById('getReady').click()");
    await until("/^Ready\\. The app now opens/.test(document.getElementById('offlineNote').textContent)");

    isOnline = false;
    await open();
    assert.equal(await run('window.edition'), 'one');
    // A make that was never opened, another language, and a code.
    await run("(() => { const m = document.getElementById('make'); m.value = 'Honda'; m.dispatchEvent(new Event('change')); })()");
    await until("/Honda: loaded/.test(document.getElementById('status').textContent)");
    assert.ok(await run("fetch('codes/short/P04.json').then((r) => r.json()).then((d) => !!d.P0420)"));
    assert.ok(await run("fetch('cars/guides/fr/toyota.json').then((r) => r.ok)"));
    assert.ok(await run("fetch('cars/codes/toyota.json').then((r) => r.json()).then((d) => !!d.moduleCodes.Airbag.B1000)"));
    assert.equal(await run("fetch('codes/details/P042.json').then(() => 'loaded', () => 'no internet')"), 'no internet');

    isOnline = true;
    edition = 'two';
    await open();
    assert.equal(await run('window.edition'), 'one');
    await until("!document.getElementById('newVersion').hidden");
    isOnline = false;
    await open();
    assert.equal(await run('window.edition'), 'two');
    assert.ok(await run('[...document.childNodes].some((x) => x.nodeType === 8 && x.data.includes("two"))'));
  } finally {
    const closed = new Promise((r) => { browser.once('exit', r); });
    // Asked to close, Chrome also ends its helpers, which would still be writing files.
    if (socket && socket.readyState === 1) socket.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
    else browser.kill();
    await Promise.race([closed, wait(5000).then(() => browser.kill('SIGKILL'))]);
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
