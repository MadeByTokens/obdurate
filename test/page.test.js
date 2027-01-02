// Opens the real index.html in headless Chrome with a simulated car.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { ENTRY_WORDS } from '../obd-ble.js';

const root = path.join(import.meta.dirname, '..');
const chrome = [process.env.CHROME, 'google-chrome', 'chromium', 'chromium-browser'].filter(Boolean).find((name) => {
  try { execFileSync(name, ['--version'], { stdio: 'ignore' }); return true; } catch (e) { return false; }
});
// Missing Chrome skips these tests on a laptop, but must not pass unnoticed in CI.
const options = { skip: !chrome && !process.env.CI && 'Chrome not found', concurrency: 3 };

// The page loads its car data, so it needs a web server, as in real life.
const pages = new Map();
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((request, response) => {
  const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const file = path.join(root, path.normalize(name));
  if (!pages.has(name) && !fs.existsSync(file)) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] || 'text/plain' });
  response.end(pages.get(name) || fs.readFileSync(file));
});

async function open(run, query = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obdurate-page-'));
  try {
    const setup = '<script src="test/page/before.js"></script><script type="module" src="test/page/helpers.js"></script>'
      + `<script type="module">scenario(${run})</script>`;
    const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace('<head>', () => `<head>${setup}`);
    assert.ok(page.includes(setup), 'index.html needs a <head>');
    const name = `/${path.basename(dir)}.html`;
    pages.set(name, page);
    const args = ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${dir}`,
      '--virtual-time-budget=200000', '--dump-dom', ...(process.env.CI ? ['--no-sandbox'] : []),
      `http://localhost:${server.address().port}${name}${query}`];
    const html = await new Promise((resolve, reject) => {
      execFile(chrome, args, { timeout: 60000, maxBuffer: 1e8 }, (e, out) => (e ? reject(e) : resolve(out)));
    });
    const found = html.match(/id="result">([^<]*)</);
    assert.ok(found, 'the scenario did not finish');
    const result = JSON.parse(decodeURIComponent(found[1]));
    assert.equal(result.error, undefined);
    return result.value;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test.before(() => new Promise((ready) => { server.listen(0, 'localhost', ready); }));
test.after(() => server.close());

// One after the other, they take seconds on a phone. The security policy in the page makes Chrome
// do that with files it finds late.
test('the scripts are downloaded at the same time', { skip: options.skip }, async () => {
  let waiting = [];
  let most = 0;
  const answerAll = () => { waiting.forEach((answer) => answer()); waiting = []; };
  const slow = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://localhost').pathname;
    const file = path.join(root, path.normalize(name === '/' ? 'index.html' : name));
    const answer = () => {
      if (!fs.existsSync(file)) { response.writeHead(404).end(); return; }
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] || 'text/plain' });
      response.end(fs.readFileSync(file));
    };
    if (!name.endsWith('.js') || most >= 4) { answer(); return; }
    // The first scripts get their answer when four are asked for, or after a while.
    waiting.push(answer);
    most = Math.max(most, waiting.length);
    if (most >= 4) answerAll(); else if (waiting.length === 1) setTimeout(answerAll, 1500);
  });
  await new Promise((ready) => { slow.listen(0, 'localhost', ready); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obdurate-page-'));
  try {
    await new Promise((resolve, reject) => {
      execFile(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${dir}`, '--virtual-time-budget=5000', '--dump-dom',
        ...(process.env.CI ? ['--no-sandbox'] : []), `http://localhost:${slow.address().port}/index.html`], { timeout: 50000, maxBuffer: 1e8 }, (e) => (e ? reject(e) : resolve()));
    });
  } finally {
    slow.closeAllConnections();
    slow.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  assert.ok(most >= 4, `at most ${most} scripts were asked for at once`);
});

test('page', options, async (t) => {
  const page = (name, run, check, query) => t.test(name, async () => check(await open(run, query)));
  await Promise.all([
    page('codes are listed, clearing asks first, and the result is shown', async () => {
      await press(q('check'));
      const listed = row('Air conditioning').innerText;
      answer = false;
      row('Air conditioning').querySelector('button.clear').click();
      const cancelled = fake.car.sent.includes('14');
      answer = true;
      await press(row('Air conditioning').querySelector('button.clear'));
      return { listed, cancelled, asked, status: q('status').textContent, after: row('Air conditioning').innerText,
        engineButton: !!row('Engine').querySelector('button.clear'), clears: fake.car.sent.filter((c) => c === '14').length };
    }, (r) => {
      assert.match(r.listed, /B1412 Stored[^]*B1421 Stored/);
      assert.equal(r.cancelled, false);
      assert.match(r.asked[0], /Clear all stored codes in this module\? Air conditioning[^]*B1412, B1421[^]*self-tests may start over[^]*learned values/);
      assert.match(r.status, /Air conditioning: cleared\./);
      assert.match(r.after, /B1412 Gone at the last check/);
      assert.equal(r.engineButton, true);
      assert.equal(r.clears, 1);
    }),

    page('a first visit shows only the first screen, also for the demo, until the words from the source are typed', async () => {
      const seen = () => [...document.body.children].filter((x) => x.getClientRects().length).map((x) => x.id);
      const type = (text) => { q('gateWords').value = text; q('gateForm').querySelector('button').click(); };
      const first = { seen: seen(), terms: q('terms').open, tools: window.offered.length };
      type('open sesame');
      const wrong = { seen: seen(), note: q('gateNote').textContent, kept: localStorage.getItem('obdurate-gate') };
      type('  My car  MY RISK ');
      await until(() => document.documentElement.dataset.ready);
      return { first, wrong, after: seen(), terms: q('terms').open, kept: localStorage.getItem('obdurate-gate') };
    }, (r) => {
      assert.deepEqual(r.first, { seen: ['gate'], terms: false, tools: 0 });
      assert.deepEqual([r.wrong.seen, r.wrong.kept], [['gate'], null]);
      assert.match(r.wrong.note, /not the words/);
      assert.ok(r.after.includes('job') && !r.after.includes('gate') && r.terms);
      assert.equal(r.kept, ENTRY_WORDS);
    }, '?gate&demo'),

    page('engine codes are cleared after a warning, and permanent ones stay', async () => {
      fake.car.engine = { '03': [0x01, 0x71], '07': [], '0A': [0x01, 0x71] };
      localStorage.setItem('obdurate-modules', '["7E0"]');
      await press(q('check'));
      await press(row('Engine').querySelector('button.clear'));
      return { asked, status: q('status').textContent, after: row('Engine').innerText, button: !!row('Engine').querySelector('button.clear'), sent: fake.car.sent.filter((c) => c === '04').length };
    }, (r) => {
      assert.match(r.asked[1], /self-tests[^]*freeze frame[^]*Continue anyway\?/);
      assert.match(r.status, /cleared\..*Permanent codes stay.*P0171/);
      assert.match(r.after, /P0171 Permanent: it cannot be cleared/);
      assert.deepEqual([r.button, r.sent], [false, 1]);
    }),

    page('the demo car needs no Bluetooth and never touches the saved data', async () => {
      const before = JSON.stringify({ ...localStorage });
      await press(q('check'));
      q('writeNote').click();
      await until(() => q('noteText').value);
      const note = q('noteText').value;
      const codes = codesText();
      await press(q('wasCleared'));
      await press(q('scan'));
      return { banner: !q('demo').hidden, link: q('tryDemo').hidden, codes, note, cleared: q('cleared').innerText, status: q('status').textContent,
        real: fake.car.sent.length, same: before === JSON.stringify({ ...localStorage }) };
    }, (r) => {
      assert.deepEqual([r.banner, r.link, r.real, r.same], [true, true, 0, true]);
      assert.match(r.codes, /P0171 Stored[^]*P0455 Pending/);
      assert.match(r.note, /^EXAMPLE from the demo car/);
      assert.match(r.cleared, /not long ago[^]*46 km/);
      assert.match(r.status, /^Scan complete/);
    }, '?demo'),

    page('a fault that is still there is reported', async () => {
      fake.car.active = true;
      await press(q('check'));
      await press(row('Air conditioning').querySelector('button.clear'));
      return q('status').textContent;
    }, (status) => assert.match(status, /B1412, B1421 came straight back/)),

    page('the notice is shown on every load and can be read again', async () => {
      const first = q('terms').open;
      q('terms').querySelector('button').click();
      const closed = !q('terms').open;
      q('showTerms').click();
      const text = q('terms').innerText;
      q('terms').querySelector('details').open = true;
      const { bottom } = q('terms').querySelector('button').getBoundingClientRect();
      const inSight = q('terms').scrollHeight > q('terms').clientHeight && bottom < innerHeight * 0.8;
      return { first, closed, again: q('terms').open, text, inSight };
    }, (r) => {
      assert.deepEqual([r.first, r.closed, r.again], [true, true, true]);
      assert.match(r.text, /No warranty[^]*damage your car[^]*safe to drive[^]*Never use the phone while driving[^]*you are responsible[^]*not liable/);
      assert.ok(r.inSight, 'the button is out of sight');
    }),

    page('warnings can be refused or accepted', async () => {
      await press(q('check'));
      fake.car.moving = true;
      const answers = [true, false, true, true];
      window.confirm = (text) => { asked.push(text); return answers.shift(); };
      await press(row('Air conditioning').querySelector('button.clear'));
      const refused = { status: q('status').textContent, sent: fake.car.sent.includes('14') };
      await press(row('Air conditioning').querySelector('button.clear'));
      return { asked, refused, status: q('status').textContent };
    }, (r) => {
      assert.match(r.asked[1], /Please check first:[^]*The car is moving[^]*Continue anyway\?/);
      assert.deepEqual(r.refused, { status: 'Nothing was cleared.', sent: false });
      assert.match(r.status, /cleared\./);
    }),

    page('the airbag module gets its 60 seconds', async () => {
      fake.car.codes = { 780: [0x90, 0] };
      fake.car.past['780'] = true;
      localStorage.setItem('obdurate-modules', '["780"]');
      await press(q('check'));
      const listed = row('Airbag').innerText;
      const start = Date.now();
      row('Airbag').querySelector('button.clear').click();
      await until(() => /^5\d s$/.test(q('seconds').textContent));
      const waiting = q('job').innerText;
      const early = fake.car.sent.includes('14');
      await finished();
      return { listed, asked, waiting, early, gone: q('countdown').hidden, seconds: (Date.now() - start) / 1000, status: q('status').textContent };
    }, (r) => {
      assert.match(r.listed, /B1000 From the past, not present now/);
      assert.match(r.asked[0], /waits 60 seconds first, as Toyota requires/);
      assert.match(r.waiting, /waiting before clearing \(Airbag\)[^]*5\d s[^]*Toyota requires 60 seconds/);
      assert.equal(r.gone, true);
      assert.equal(r.early, false);
      assert.ok(r.seconds >= 60);
      assert.match(r.status, /Airbag: cleared\..*wait 60 seconds/);
    }),

    page('a generic code is explained, with more on request, and the sources are credited', async () => {
      fake.car.codes = {};
      localStorage.setItem('obdurate-modules', '["7E0"]');
      localStorage.setItem('obdurate-scan', JSON.stringify({ entries: [], live: [], events: [], checks: [] }));
      const real = window.fetch;
      const loaded = [];
      window.fetch = (url) => { loaded.push(url); return real(url); };
      await press(q('check'));
      await until(() => document.querySelector('.explain'));
      const box = document.querySelector('.explain');
      box.open = true;
      const first = { text: row('Engine').innerText, loaded: [...loaded] };
      box.querySelector('details').open = true;
      await until(() => /Original sources/.test(box.innerText));
      q('credits').parentElement.open = true;
      return { first, more: box.innerText, links: [...box.querySelectorAll('a')].map((a) => a.href), credits: q('credits').innerText };
    }, (r) => {
      assert.match(r.first.text, /P0171[^]*System too lean[^]*Everything in this part is from OBDex[^]*Causes that OBDex lists, with its rating[^]*You decide what is best or safe/);
      assert.doesNotMatch(r.first.text, /urgency/i);
      assert.ok(!r.first.loaded.some((url) => /details/.test(url)));
      assert.ok(r.links.length && r.links.every((url) => url.startsWith('https://')));
      assert.match(r.more, /Original sources that OBDex names:/);
      assert.match(r.more, /\(OBDex: (high|medium|low)\)/);
      assert.doesNotMatch(r.more, /\((high|medium|low)\)/);
      assert.match(r.credits, /OBDex \(CC0 1\.0\)/);
    }),

    page('a browser that cannot keep a copy says so, and then works while the page stays open', async () => {
      const real = window.fetch;
      q('getReady').click();
      await untilStored(() => /^Ready, but/.test(q('offlineNote').textContent));
      window.fetch = () => Promise.reject(new Error('offline'));
      q('make').value = 'Subaru';
      q('make').dispatchEvent(new Event('change'));
      await until(() => /Subaru: loaded/.test(q('status').textContent));
      await press(q('check'));
      await until(() => document.querySelector('.explain'));
      window.fetch = real;
      return codesText();
    }, (codes) => { assert.match(codes, /P0171/); }),
    page('an opened file shows its modules folded, also those without codes, and what is opened stays open', async () => {
      const entry = (target, cmd, line) => ({ t: 1767312000000, target, cmd, lines: line ? [line] : [] });
      const file = { app: 'obdurate', version: 2, started: '2026-01-02T00:00:00.000Z', live: [], events: [], vin: 'removed', maker: 'Toyota',
        modules: ['7C4', '7B0', '780', '7E0'], codes: { stored: [], pending: [], permanent: [] }, checks: [],
        entries: [entry('7DF', '03'), entry('7C4', '13', '7CC 04 53 01 94 12'), entry('7B0', '13', '7B8 02 53 00'), entry('780', '13', '788 03 7F 13 11')] };
      const data = new DataTransfer();
      data.items.add(new File([JSON.stringify(file)], 'scan.json'));
      q('openFile').files = data.files;
      q('openFile').dispatchEvent(new Event('change'));
      await untilStored(() => q('status').textContent === 'File opened.');
      const folds = () => [...q('codes').querySelectorAll('details.module')];
      const closed = { open: folds().filter((d) => d.open).length, text: q('codes').innerText };
      folds()[0].querySelector('summary').click();
      q('language').value = 'fr';
      q('language').dispatchEvent(new Event('change'));
      await untilStored(() => /aucun code d'anomalie/.test(q('codes').innerText));
      const kept = folds().map((d) => d.open);
      q('language').value = 'en';
      q('language').dispatchEvent(new Event('change'));
      await untilStored(() => /no trouble codes/.test(q('codes').innerText));
      return { closed, kept, all: codesText(), summary: q('summary').textContent, sent: fake.car.sent.length };
    }, (r) => {
      assert.equal(r.closed.open, 0);
      assert.match(r.closed.text, /^Parts of the car that reported a problem\s+Air conditioning\s+Codes: B1412[^]*Airbag: codes could not be read[^]*Engine: not asked yet[^]*Parts that answered: no trouble codes[^]*ABS \/ stability: no trouble codes/);
      assert.doesNotMatch(r.closed.text, /Stored:|Earlier problems/);
      assert.deepEqual(r.kept, [true]);
      assert.match(r.all, /B1412 Stored[^]*Engine \(standard codes\): codes could not be read/);
      assert.match(r.summary, /The engine trouble codes could not be read/);
      assert.equal(r.sent, 0);
    }),

    page('every code can be searched for, with the make and the code only', async () => {
      fake.car.codes = { 780: [0x92, 0x34] };
      localStorage.setItem('obdurate-modules', '["780"]');
      await press(q('check'));
      const known = { text: row('Airbag').innerText, links: [...row('Airbag').querySelectorAll('a')].map((a) => [a.href, a.target, a.rel]) };
      await until(() => document.querySelector('.explain'));
      const explained = [...row('Engine').querySelectorAll('.code > strong > a')];
      q('make').value = 'other';
      q('make').dispatchEvent(new Event('change'));
      await until(() => /does not know the make/.test(codesText()));
      return { known, vin: saved().vin, explained: explained.map((a) => new URL(a.href).searchParams.get('q')), other: [...q('codes').querySelectorAll('.search a')].map((a) => a.href) };
    }, (r) => {
      assert.match(r.known.text, /B1234[^]*no explanation for this code[^]*Search Google: Toyota B1234[^]*Google receives the words in the link/);
      assert.doesNotMatch(r.known.text, /Open Link/);
      const google = 'https://www.google.com/search?q=';
      assert.deepEqual(r.known.links, [`${google}Toyota%20%22B1234%22`, `${google}Toyota%20%22B1234%22`, `${google}Toyota%20%22B1234%22%20site%3Astatic.nhtsa.gov`].map((url) => [url, '_blank', 'noopener noreferrer']));
      assert.deepEqual(r.explained, ['Toyota "P0171"']);
      assert.ok(r.vin && !JSON.stringify(r.known.links).includes(r.vin));
      assert.equal(r.other.find((url) => url.includes('B1234')), `${google}%22B1234%22`);
    }),

    page('the name of the car is asked once, used in the searches, and can be changed', async () => {
      q('terms').close();
      await until(() => !q('myCar').hidden);
      const offered = q('myCar').textContent;
      fake.car.codes = { 780: [0x92, 0x34] };
      localStorage.setItem('obdurate-modules', '["780"]');
      const type = (words) => { for (const [name, text] of Object.entries(words)) q('carName').querySelector(`[name=${name}]`).value = text; };
      q('check').click();
      const first = { open: q('carName').open, sent: fake.car.sent.length };
      type({ make: 'Scion', model: ' xB ', year: '2009' });
      await press(q('carName').querySelector('form button'));
      const links = () => [...row('Airbag').querySelectorAll('.search a')].map((a) => new URL(a.href).searchParams.get('q'));
      const named = { button: q('myCar').textContent, links: links(), closed: !q('carName').open, file: saved().car, kept: JSON.parse(localStorage.getItem('obdurate-car')).name };
      await press(q('check'));
      const again = q('carName').open;
      q('myCar').click();
      const filled = q('carName').querySelector('[name=model]').value;
      type({ model: 'xD' });
      q('carName').querySelector('form button').click();
      return { offered, first, named, again, filled, changed: links()[0] };
    }, (r) => {
      assert.match(r.offered, /^Add the make/);
      assert.deepEqual(r.first, { open: true, sent: 0 });
      const name = { make: 'Scion', model: 'xB', year: '2009' };
      assert.deepEqual(r.named, { button: 'Car: 2009 Scion xB (change)', links: ['2009 Scion xB "B1234"', 'Scion xB "B1234" site:static.nhtsa.gov'], closed: true, file: name, kept: name });
      assert.deepEqual([r.again, r.filled, r.changed], [false, 'xB', '2009 Scion xD "B1234"']);
    }, '?name'),

    page('an opened file keeps the name of its own car, and a scan does not ask about that one', async () => {
      q('terms').close();
      await until(() => !q('myCar').hidden);
      const name = { make: 'Honda', model: 'Fit', year: '2012' };
      const openFile = async (car) => {
        const data = new DataTransfer();
        data.items.add(new File([JSON.stringify({ app: 'obdurate', version: 2, started: '2026-01-02T00:00:00.000Z', live: [], events: [], checks: [], vin: 'removed', maker: 'Honda', ...car,
          entries: [{ t: 1767312000000, target: '7C4', cmd: '13', lines: ['7CC 04 53 01 92 34'] }] })], 'scan.json'));
        q('status').textContent = '';
        q('openFile').files = data.files;
        q('openFile').dispatchEvent(new Event('change'));
        await untilStored(() => q('status').textContent === 'File opened.');
        codesText();
        return [q('myCar').textContent, new URL(q('codes').querySelector('.search a').href).searchParams.get('q')];
      };
      const named = await openFile({ car: name });
      const unnamed = await openFile({});
      q('check').click();
      const asks = q('carName').open;
      await untilStored(() => q('stop').disabled && saved().checks.length);
      await finished();
      return { named, unnamed, asks, after: q('myCar').textContent, car: saved().car };
    }, (r) => {
      assert.deepEqual(r.named, ['Car: 2012 Honda Fit (change)', '2012 Honda Fit "B1234"']);
      assert.deepEqual(r.unnamed, ['Add the make, model and year of your car', 'Honda "B1234"']);
      assert.equal(r.asks, false);
      assert.match(r.after, /^Add the make/);
      assert.equal(r.car, undefined);
    }, '?name'),

    page('a module opens to what the full scan saved, also without codes and from a file', async () => {
      const entry = (target, cmd, ...lines) => ({ t: 1767312000000, target, cmd, lines });
      const file = { app: 'obdurate', version: 2, started: '2026-01-02T00:00:00.000Z', live: [], events: [], checks: [], vin: 'removed', maker: 'Toyota', modules: ['7B0', '7E0'],
        entries: [entry('7DF', '010C', '7E8 04 41 0C 1A F8'), entry('7B0', '13', '7B8 02 53 00'), entry('7B0', '2100', '7B8 06 61 00 00 00 00 00'),
          entry('7B0', '21BE', '7B8 06 61 BE 80 00 00 00'), entry('7B0', '1A81', '7B8 07 5A 81 41 42 43 44 45'), entry('7B0', '1A8C', '7B8 07 5A 8C 53 45 52 49 41'), entry('7B0', '21A7', '7B8 04 61 A7 12 34'), entry('7B0', '21A8', '7B8 03 7F 21 12'),
          entry('7E0', '13', '7E8 02 53 00')] };
      const data = new DataTransfer();
      data.items.add(new File([JSON.stringify(file)], 'scan.json'));
      q('openFile').files = data.files;
      q('openFile').dispatchEvent(new Event('change'));
      await untilStored(() => q('status').textContent === 'File opened.');
      unfoldCodes();
      const open = async (name) => {
        const fold = [...q('codes').querySelectorAll('.inside')].find((d) => d.querySelector('summary').textContent === name);
        fold.open = true;
        await untilStored(() => fold.querySelector('div').textContent);
        for (const d of fold.querySelectorAll('details')) d.open = true;
        return { text: fold.innerText, alerts: [...fold.querySelectorAll('.alert')].map((r) => r.innerText) };
      };
      return { abs: await open('ABS / stability: no trouble codes'), engine: await open('Engine: no trouble codes'), sent: fake.car.sent.length };
    }, (r) => {
      assert.match(r.abs.text, /not live values[^]*Values[^]*Front right wheel sensor\s+CIRCUIT FAULT[^]*about itself[^]*ABCDE[^]*cannot translate: 3[^]*1A81: 41 42 43 44 45\n1A8C: 53 45 52 49 41\n21A7: 12 34/);
      assert.doesNotMatch(r.abs.text, /SERIA/); // only as it came, under the warning
      assert.doesNotMatch(r.abs.text, /21A8|2100|\n13:/);
      assert.equal(r.abs.alerts.length, 1);
      assert.match(r.engine.text, /Nothing else is saved about this module/);
      assert.equal(r.sent, 0);
    }),

    page('the question about the car can be skipped, and does not come back', async () => {
      q('terms').close();
      await until(() => !q('myCar').hidden);
      q('check').click();
      await press(q('carName').querySelector('button[type=button]'));
      const status = q('status').textContent;
      await press(q('check'));
      return { status, again: q('carName').open };
    }, (r) => { assert.match(r.status, /^Codes read/); assert.equal(r.again, false); }, '?name'),

    page('the page downloads little, and explanations only when a code needs them', async () => {
      const loaded = () => performance.getEntriesByType('resource').map((e) => ({ name: new URL(e.name).pathname, size: e.decodedBodySize }))
        .filter((e) => !e.name.startsWith('/test/'));
      const start = loaded();
      fake.car.codes = {};
      localStorage.setItem('obdurate-modules', '["7E0"]');
      await press(q('check'));
      await until(() => document.querySelector('.explain'));
      const codes = () => loaded().filter((e) => e.name.startsWith('/codes/'));
      const first = codes();
      row('Engine'); // opens it
      const box = document.querySelector('.explain');
      box.open = true;
      box.querySelector('details').open = true;
      await until(() => /Original sources/.test(box.innerText));
      return { start, first, more: codes().slice(first.length) };
    }, (r) => {
      const size = (list) => list.reduce((sum, e) => sum + e.size, 0);
      assert.deepEqual(r.start.filter((e) => e.name.startsWith('/codes/')), []);
      // The guides may have begun to load: they follow as soon as the page is ready.
      // So do two parts of the app.
      const later = ['/cars/guides/common.json', '/note.js', '/page/my-car.js', '/page/inside.js', '/page/cleared.js', '/page/agent.js'];
      const start = r.start.filter((e) => !later.includes(e.name));
      assert.ok(later.slice(1).every((name) => fs.statSync(path.join(root, name)).size < 5000));
      assert.deepEqual(start.map((e) => e.name).filter((n) => n.startsWith('/cars/')).sort(), ['/cars/common.json', '/cars/index.json']);
      assert.ok(size(start) > 50000 && size(start) < 195000, `the page loads ${size(start)} bytes`);
      assert.ok(fs.statSync(path.join(root, 'cars/guides/common.json')).size < 50000);
      assert.deepEqual(r.first.map((e) => e.name).sort(), ['/codes/index.json', '/codes/short/P01.json']);
      assert.ok(size(r.first) < 90000, `an explanation loads ${size(r.first)} bytes`);
      assert.deepEqual(r.more.map((e) => e.name), ['/codes/details/P017.json']);
      assert.ok(size(r.more) < 40000);
    }),

    page('the browser blocks outside scripts, inline code and sending data to other sites', async () => {
      const blocked = [];
      document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.effectiveDirective));
      const sent = await fetch('https://example.com/', { mode: 'no-cors' }).then(() => 'sent', () => 'blocked');
      for (const [tag, data] of [['script', { src: 'https://example.com/x.js' }], ['script', { textContent: 'window.inline = 1' }], ['img', { src: 'https://example.com/x.png' }], ['style', { textContent: 'p{}' }]]) {
        document.body.append(Object.assign(document.createElement(tag), data));
      }
      let code = 'blocked';
      try { code = (0, eval)('1'); } // eslint-disable-line no-eval
      catch (e) { /* as it should be */ }
      await until(() => blocked.length >= 6);
      q('terms').querySelector('button').click();
      return { sent, code, inline: window.inline, blocked: [...new Set(blocked)].sort(), early: window.violations, closed: !q('terms').open, font: getComputedStyle(document.body).fontSize };
    }, (r) => {
      assert.deepEqual([r.sent, r.code, r.inline, r.closed, r.font], ['blocked', 'blocked', undefined, true, '17px']);
      assert.deepEqual(r.blocked, ['connect-src', 'img-src', 'script-src', 'script-src-elem', 'style-src-elem']);
      assert.deepEqual(r.early, []);
    }),

    page('in French nothing stays in English, and saved data does', async () => {
      const texts = async (name) => (await fetch(name)).json();
      const own = Object.assign({}, ...await Promise.all(['lang/fr.json', 'cars/fr/common.json', 'cars/fr/toyota.json', 'cars/guides/fr/common.json', 'cars/guides/fr/toyota.json'].map(texts)));
      q('language').value = 'fr';
      q('language').dispatchEvent(new Event('change'));
      await until(() => document.documentElement.lang === 'fr');
      fake.car.codes = { '7B0': [0x54, 0x05] };
      fake.car.abs = { '21BE': [0x80, 0, 0, 0], '211F': [0x40] };
      localStorage.setItem('obdurate-modules', '["7B0"]');
      await press(q('check'));
      q('now').click();
      await until(() => q('nowRows').rows.length > 5 && /PANNE/.test(q('nowRows').textContent));
      await press(q('now'));
      const guide = q('guide');
      [...row('ABS').querySelectorAll('button')][0].click();
      const seen = [];
      const look = () => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement.closest('script, #log, #gate')) seen.push(n.textContent.trim());
      };
      look();
      const button = (label) => [...guide.querySelectorAll('button')].find((b) => b.textContent === label);
      button('Lire dans la voiture').click();
      await until(() => /lu dans la voiture/.test(guide.textContent));
      button('Oui').click();
      look();
      const status = q('status').textContent;
      await press(row('ABS').querySelector('button.clear'));
      return { left: seen.filter((x) => own[x] && own[x] !== x), guide: guide.innerText, status, asked, cleared: q('status').textContent,
        saved: JSON.stringify(saved().guides), codes: row('ABS').innerText, kept: localStorage.getItem('obdurate-language') };
    }, (r) => {
      assert.deepEqual(r.left, []);
      assert.match(r.guide, /Capteur de vitesse de la roue avant droite[^]*PANNE DE CIRCUIT[^]*À discuter avec un expert[^]*pourriez poser au garage/);
      assert.equal(r.status, 'Prêt.');
      assert.match(r.asked[0], /^Effacer tous les codes[^]*C1405[^]*ne la répare pas/);
      assert.match(r.cleared, /codes effacés/);
      assert.match(r.codes, /Disparu/);
      assert.match(r.saved, /Front right wheel speed sensor[^]*CIRCUIT FAULT/);
      assert.equal(r.kept, '"fr"');
    }),

    page('the page is translated without making HTML of a translation', async () => {
      const read = async (code) => (await fetch(`/lang/${code}.json`)).json();
      const [french, source] = [await read('fr'), new DOMParser().parseFromString(await (await fetch('/index.html')).text(), 'text/html')];
      const tidy = (html) => html.replace(/\s+/g, ' ').trim();
      const wanted = [...source.querySelectorAll('[data-t]:not(#status)')].map((e) => tidy(e.innerHTML));
      const shown = () => [...document.querySelectorAll('[data-t]:not(#status)')].map((e) => tidy(e.innerHTML));
      const english = shown();
      const change = async (code) => { q('language').value = code; q('language').dispatchEvent(new Event('change')); await until(() => document.documentElement.lang === code); };
      await change('fr');
      const inFrench = shown();
      await change('en');
      const back = shown();
      // A translation with markup that the English text does not have.
      const box = Object.assign(document.createElement('div'), { innerHTML: '<p data-t>Read <a href="LICENSE">this</a> &amp; <strong>that</strong></p>' });
      use('fr', { 'Read <a href="LICENSE">this</a> &amp; <strong>that</strong>': '<strong>Cela</strong> &amp; <a href="https://example.com/">ceci</a><img src="x">' });
      const fakePage = { documentElement: {}, querySelectorAll: (s) => box.querySelectorAll(s) };
      translatePage(fakePage);
      return { wanted, english, inFrench, back, french: wanted.map((x) => french[x]), odd: { text: box.textContent, tags: [...box.querySelectorAll('p *')].map((e) => e.localName) } };
    }, (r) => {
      assert.ok(r.wanted.length > 50 && r.wanted.some((x) => x.includes('<a href')) && r.wanted.some((x) => x.includes('&amp;')));
      assert.deepEqual(r.english, r.wanted);
      assert.deepEqual(r.inFrench, r.french);
      assert.deepEqual(r.back, r.wanted);
      assert.deepEqual(r.odd, { text: 'Cela & <a href="https://example.com/">ceci</a><img src="x">', tags: ['strong'] });
    }),

    page('progress and Stop stay in sight wherever the page is, and leave when the job ends', async () => {
      q('terms').close();
      const inSight = (id) => { const r = q(id).getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1; };
      const idle = { status: inSight('status'), stop: inSight('stop'), text: q('status').textContent };
      const seen = [];
      const look = () => ['status', 'bar', 'stop'].forEach((id) => { if (!inSight(id)) seen.push(`${id} at ${scrollY}`); });
      q('live').click();
      await until(() => /Tap Stop/.test(q('status').textContent) && q('values').rows.length > 3);
      for (const y of [0, 800, document.documentElement.scrollHeight]) { scrollTo(0, y); look(); }
      await press(q('stop'));
      scrollTo(0, 0);
      await press(q('check'));
      await until(() => scrollY > 0);
      const codes = q('codes').getBoundingClientRect().top;
      return { codes, idle, hidden: seen, after: [inSight('status'), inSight('stop')], tall: q('job').offsetHeight / innerHeight };
    }, (r) => {
      assert.deepEqual(r.idle, { status: true, stop: false, text: 'Ready.' });
      assert.deepEqual(r.hidden, []);
      assert.deepEqual(r.after, [true, false]);
      assert.ok(r.tall <= 0.5);
      assert.ok(r.codes >= -1 && r.codes < 50, `the codes are at ${r.codes} after a check`);
    }),

    page('in another language a guide comes with its texts, after the page, or not at all', async () => {
      const files = () => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((n) => /^\/cars\/.*(fr|guides)/.test(n)).sort();
      const start = files();
      q('fast').click();
      await until(() => q('fastChoices').querySelector('button'));
      const choices = q('fastChoices').innerText;
      const real = window.fetch;
      window.fetch = (url) => (String(url).includes('guides/fr/toyota') ? Promise.reject(new Error('offline')) : real(url));
      fake.car.codes = { '7B0': [0x54, 0x05] };
      localStorage.setItem('obdurate-modules', '["7B0"]');
      await press(q('check'));
      const labels = () => [...row('ABS').querySelectorAll('button')].map((b) => b.textContent);
      const without = { state: document.documentElement.dataset.guides, labels: labels() };
      window.fetch = real;
      await press(q('check'));
      row('ABS').querySelector('button').click();
      return { start, choices, without, labels: labels(), guide: q('guide').innerText };
    }, (r) => {
      assert.deepEqual(r.start, ['/cars/fr/common.json', '/cars/fr/honda.json', '/cars/fr/mazda.json', '/cars/fr/subaru.json', '/cars/fr/toyota.json', '/cars/guides/common.json', '/cars/guides/fr/common.json']);
      const french = JSON.parse(fs.readFileSync(path.join(root, 'cars/guides/fr/common.json'), 'utf8'));
      const symptoms = JSON.parse(fs.readFileSync(path.join(root, 'cars/guides/common.json'), 'utf8')).map((g) => g.symptom).filter(Boolean);
      for (const symptom of symptoms) assert.ok(r.choices.includes(french[symptom]), symptom);
      assert.equal(r.without.state, 'missing');
      assert.equal(r.labels.length, r.without.labels.length + 1);
      assert.match(r.guide, /roue avant droite/);
    }, '?language=fr'),

    page('the risks of driving come before every recording', async () => {
      answer = false;
      await press(q('live'));
      const refused = { status: q('status').textContent, samples: q('values').rows.length, asked: [...asked] };
      answer = true;
      await startRecording();
      await press(q('stop'));
      await startRecording();
      await press(q('stop'));
      return { refused, asked };
    }, (r) => {
      assert.deepEqual([r.refused.status, r.refused.samples], ['Nothing was recorded.', 0]);
      assert.match(r.refused.asked[0], /own risk[^]*do not touch it until you have parked/);
      assert.equal(r.asked.length, 3);
    }),

    page('the warnings do not depend on the car: always on the page, before every scan, and without a known speed', async () => {
      answer = false;
      await press(q('scan'));
      const scan = [asked.length, q('status').textContent, fake.car.sent.length];
      fake.car.moving = null;
      await press(q('live'));
      return { scan, asked, always: q('always').innerText, seen: q('always').offsetHeight > 0 };
    }, (r) => {
      assert.deepEqual(r.scan, [1, 'Scan not started.', 0]);
      assert.match(r.asked[0], /brakes and airbag[^]*freeze, restart[^]*own risk/);
      assert.match(r.asked[1], /record a drive/);
      assert.ok(r.seen && /own risk[^]*Only an expert/.test(r.always));
    }),

    page('no question appears when the car already moves, but a warning does', async () => {
      fake.car.moving = true;
      await startRecording();
      await until(() => /own risk/.test(q('notice').textContent));
      await press(q('stop'));
      return asked;
    }, (asked) => assert.deepEqual(asked, [])),

    page('the airbag wait can be skipped', async () => {
      fake.car.codes = { 780: [0x90, 0] };
      localStorage.setItem('obdurate-modules', '["780"]');
      await press(q('check'));
      const hidden = q('skip').hidden;
      row('Airbag').querySelector('button.clear').click();
      await until(() => !q('skip').hidden);
      await press(q('skip'));
      return { hidden, after: q('skip').hidden, asked, status: q('status').textContent };
    }, (r) => {
      assert.deepEqual([r.hidden, r.after], [true, true]);
      assert.match(r.asked[1], /The wait was skipped\./);
      assert.match(r.status, /Airbag: cleared\./);
    }),

    page('the status panel updates, counts changes, and is marked old when stopped', async () => {
      q('now').click();
      const label = q('now').textContent;
      const line = (name) => [...q('nowRows').rows].find((r) => r.innerText.startsWith(name));
      await until(() => line('Brake fluid') && line('Battery'));
      fake.car.abs['21BE'] = [0x40, 0, 0, 0];
      await until(() => /FAULT/.test(line('Front left').innerText));
      const fault = { text: line('Front left').innerText, alert: line('Front left').className };
      const live = q('nowTime').textContent;
      fake.device.gatt.disconnect();
      await until(() => /No reading/.test(line('Front left').innerText));
      await until(() => /FAULT/.test(line('Front left').innerText));
      const again = line('Front left').innerText;
      await press(q('now'));
      await until(() => !/Stop/.test(q('now').textContent));
      return { label, fault, again, live, rows: q('nowRows').innerText, old: q('nowRows').className, time: q('nowTime').textContent };
    }, (r) => {
      assert.equal(r.label, 'Stop watching');
      assert.match(r.fault.text, /CIRCUIT FAULT\s*changed 1 time, last /);
      assert.equal(r.fault.alert, 'alert');
      assert.match(r.again, /changed 1 time,/);
      assert.match(r.live, /^Live\./);
      assert.match(r.rows, /ABS warning light\s+Off[^]*Parking brake\s+Released/);
      assert.equal(r.old, 'old');
      assert.match(r.time, /^Not live\./);
    }),

    page('a guide: reads the car, watches a wire test, and ends in a question for the workshop', async () => {
      const copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => copied.push(text) } });
      fake.car.codes = { '7B0': [0x54, 0x05] };
      fake.car.abs['21BE'] = [0x80, 0, 0, 0];
      localStorage.setItem('obdurate-modules', '["7B0"]');
      const guide = q('guide');
      const tap = (label) => [...guide.querySelectorAll('button')].find((b) => b.textContent.startsWith(label)).click();
      await press(q('check'));
      const listed = row('ABS').innerText;
      [...row('ABS').querySelectorAll('button')].find((b) => /What could be checked/.test(b.textContent)).click();
      tap('Read it');
      await until(() => /damaged, loose/.test(guide.innerText));
      const path = guide.innerText;
      tap('Yes');
      const visible = guide.innerText;
      tap('Back');
      tap('No');
      tap('Start watching');
      await until(() => /Now: CIRCUIT FAULT/.test(guide.innerText));
      fake.car.abs['21BE'] = [0, 0, 0, 0];
      await until(() => /changed 1 time/.test(guide.innerText));
      tap('Done');
      await until(() => /bad contact/.test(guide.innerText));
      tap('Write a note');
      await until(() => q('noteText').value);
      q('noteCopy').click();
      await until(() => copied.length);
      return { listed, path, visible, result: guide.innerText, copied: copied[0], saved: saved().guides, writes: fake.car.sent.filter((c) => !isReadOnly(c)) };
    }, (r) => {
      assert.match(r.listed, /C1405 Stored[^]*Front right wheel speed sensor\. The circuit/);
      assert.match(r.path, /right now\? Yes \(read from the car: CIRCUIT FAULT\)/);
      assert.match(r.visible, /visible damage[^]*To discuss with an expert[^]*could ask the workshop[^]*Source: Toyota/);
      assert.match(r.result, /not a recommendation/);
      assert.match(r.copied, /C1405[^]*read from the car: changed 1 time[^]*Question: /);
      assert.doesNotMatch(r.copied, /TESTVIN/);
      assert.equal(r.saved.length, 1);
      assert.deepEqual([r.saved[0].path.length, r.saved[0].path[2].by], [3, 'car']);
      assert.deepEqual(r.writes, []);
    }),

    page('a guide can compare a number, and links to its source', async () => {
      fake.car.codes = { '7E0': [0x04, 0x20] };
      localStorage.setItem('obdurate-modules', '["7E0"]');
      await press(q('check'));
      const tap = (label) => [...q('guide').querySelectorAll('button')].find((b) => b.textContent.startsWith(label)).click();
      [...row('Engine').querySelectorAll('button')].concat([...document.querySelectorAll('#codes button')]).find((b) => /Catalytic/.test(b.textContent)).click();
      tap('No');
      tap('Read it');
      await until(() => /exhaust leak/.test(q('guide').innerText));
      const low = q('guide').innerText;
      tap('Yes');
      return { low, end: q('guide').innerText, link: q('guide').querySelector('a').href };
    }, (r) => {
      assert.match(r.low, /above 10 %\)\? No \(read from the car: -79\.7 %\)/);
      assert.match(r.end, /exhaust leaks[^]*No mechanic has reviewed/);
      assert.match(r.link, /^https:/);
    }),

    page('fast diagnostic: from what happened to a possible cause, the codes and a note', async () => {
      fake.car.codes = { '7E0': [0x04, 0x20] };
      localStorage.setItem('obdurate-modules', '["7E0"]');
      const hidden = q('fastPanel').hidden;
      q('fast').click();
      const choices = [...q('fastChoices').children].map((b) => b.textContent);
      const tap = (label, where = q('guide')) => [...where.querySelectorAll('button')].find((b) => b.textContent.startsWith(label)).click();
      tap('It does not start', q('fastChoices'));
      tap('No'); // does not turn over
      tap('Yes'); // clicks
      tap('Yes'); // loose clamp
      const sent = fake.car.sent.length;
      const result = q('guide').innerText;
      tap('Write a note');
      await until(() => q('noteText').value);
      const before = q('noteText').value;
      q('noteClose').click();
      tap('Check codes now');
      await finished();
      await until(() => row('Engine'));
      tap('Write a note');
      await until(() => /P0420/.test(q('noteText').value));
      const path = saved().guides[0].path.length;
      tap('Something else', q('fastChoices'));
      return { hidden, choices, sent, result, before, path, after: q('noteText').value, closed: q('fastPanel').hidden, usable: !q('scan').disabled, asked };
    }, (r) => {
      assert.ok(r.hidden && r.closed && r.usable);
      assert.equal(r.choices.length, 4);
      assert.equal(r.sent, 0, 'the questions need no car');
      assert.match(r.result, /battery clamp may be the cause[^]*You decide what is best or safe[^]*Only such an expert[^]*No mechanic has reviewed/);
      assert.match(r.before, /No trouble codes are listed here[^]*The car does not start\n[^]*clean and tighten them/);
      assert.match(r.after, /reports these trouble codes[^]*P0420[^]*The car does not start\n/);
      assert.equal(r.path, 3);
      assert.deepEqual(r.asked, []);
    }),

    page('a result names other causes and gaps, and too many unknown answers give none', async () => {
      const tap = (label, where = q('guide')) => [...where.querySelectorAll('button')].find((b) => b.textContent.startsWith(label)).click();
      const walk = (...answers) => {
        q('fast').click();
        if (q('fastPanel').hidden) q('fast').click();
        tap('It does not start', q('fastChoices'));
        answers.forEach((a) => tap(a));
        return q('guide').innerText;
      };
      const clear = walk('No', 'Yes', 'Yes');
      const vague = walk('I do not', 'I do not', 'I do not', 'I do not', 'I do not');
      return { clear, vague, saved: saved().guides.map((g) => g.result) };
    }, (r) => {
      assert.match(r.clear, /One possibility, not a diagnosis:[^]*clamp may be the cause[^]*could also be: a weak battery[^]*Not checked here: the battery under load[^]*your answers \(3\)[^]*could ask the workshop/);
      assert.doesNotMatch(r.clear, /confidence/i);
      assert.match(r.vague, /Too many answers[^]*could also be[^]*“I do not know” \(5\)/);
      assert.doesNotMatch(r.vague, /One possibility|point to a weak battery|could ask the workshop/);
      assert.deepEqual([!!r.saved[0], r.saved[1]], [true, null]);
    }),

    page('a guide goes on without a reading from the car', async () => {
      fake.car.codes = { '7B0': [0x54, 0x05] };
      fake.car.abs = {};
      localStorage.setItem('obdurate-modules', '["7B0"]');
      await press(q('check'));
      [...row('ABS').querySelectorAll('button')].find((b) => /What could be checked/.test(b.textContent)).click();
      const tap = (label) => [...q('guide').querySelectorAll('button')].find((b) => b.textContent.startsWith(label)).click();
      tap('Read it');
      await until(() => /no reading/.test(q('guide').innerText));
      tap('I do not know');
      return q('guide').innerText;
    }, (text) => assert.match(text, /damaged, loose/)),

    page('the make follows from the VIN, and the user can choose another', async () => {
      const name = () => q('codes').rows[0].innerText;
      fake.car.vin = '1FTESTVIN00000000';
      localStorage.setItem('obdurate-modules', '["7C4"]');
      await press(q('check'));
      const unknown = codesText();
      q('make').value = 'Toyota';
      q('make').dispatchEvent(new Event('change'));
      await until(() => /Air conditioning/.test(codesText())); // its file is downloaded first
      const chosen = codesText();
      return { unknown, chosen, choices: q('make').textContent, first: name() };
    }, (r) => {
      assert.match(r.unknown, /Module 7C4/);
      assert.match(r.chosen, /Air conditioning/);
      assert.match(r.choices, /Automatic[^]*Toyota[^]*Other/);
    }),

    page('a recording survives a lost connection', async () => {
      await startRecording();
      await until(() => /Rear left wheel speed/.test(q('values').innerText));
      const values = q('values').innerText;
      await until(() => !q('notice').hidden);
      const driving = q('notice').textContent;
      fake.device.gatt.disconnect();
      await until(() => /lost/.test(q('status').textContent));
      const before = saved().live.length;
      await until(() => /Tap Stop/.test(q('status').textContent));
      await new Promise((r) => setTimeout(r, 500));
      await press(q('stop'));
      return { values, driving, notice: q('notice').hidden, before, after: saved().live.length, status: q('status').textContent };
    }, (r) => {
      assert.match(r.values, /Rear left wheel sensor\s+No fault reported[^]*Rear left wheel speed\s+32 km\/h/);
      assert.match(r.driving, /do not watch or touch/);
      assert.equal(r.notice, true);
      assert.ok(r.before > 0 && r.after > r.before);
      assert.match(r.status, /^Recording saved\..*Check codes/);
    }),

    page('names and local times reach the file', async () => {
      const files = [];
      const names = [];
      const createURL = URL.createObjectURL;
      URL.createObjectURL = (file) => { files.push(file); return createURL.call(URL, file); };
      HTMLAnchorElement.prototype.click = function () { names.push(this.download); };
      const name = (text) => {
        q('name').value = text;
        for (const type of ['input', 'change']) q('name').dispatchEvent(new Event(type));
      };
      name('Cold start #1');
      await startRecording();
      await press(q('stop'));
      name('Highway');
      await startRecording();
      await press(q('stop'));
      q('download').click();
      q('vinChoice').querySelector('button').click();
      const file = JSON.parse(await files[0].text());
      q('fresh').click();
      await untilStored(() => /New session/.test(q('status').textContent));
      return { names, recordings: file.recordings, saved: file.saved, left: q('name').value, live: saved().live.length };
    }, (r) => {
      assert.match(r.names[0], /^obdurate-Highway-\d{4}(-\d\d){5}\.json$/);
      assert.deepEqual(r.recordings.map((x) => x.name), ['Cold start #1', 'Highway']);
      assert.ok(r.recordings.every((x) => x.started.local && x.ended.local));
      assert.match(r.saved.local, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
      assert.deepEqual([r.left, r.live], ['', 0]);
    }),

    page('the note for the workshop can be changed, sent in another language, and has the VIN only on request', async () => {
      const mails = [];
      const shared = [];
      HTMLAnchorElement.prototype.click = function () { mails.push(this.href); };
      Object.defineProperty(navigator, 'share', { value: async (data) => shared.push(data) });
      const hidden = q('writeNote').hidden;
      fake.car.codes = {};
      localStorage.setItem('obdurate-modules', '["7E0"]');
      await press(q('check'));
      q('writeNote').click();
      await until(() => q('noteText').value);
      const text = q('noteText').value;
      const set = (id, value) => { q(id).value = value; q(id).dispatchEvent(new Event('change')); };
      q('noteText').value += ' My words.';
      answer = false;
      set('noteLanguage', 'pt');
      const refused = { language: q('noteLanguage').value, text: q('noteText').value };
      q('noteVin').click();
      const withVin = q('noteText').value;
      q('noteVin').click();
      const without = q('noteText').value;
      answer = true;
      set('noteLanguage', 'pt');
      await until(() => /Agradeço/.test(q('noteText').value));
      q('noteEmail').click();
      q('noteShare').click();
      await until(() => shared.length);
      return { hidden, text, refused, withVin, without, asked, mail: mails[0], shared: shared[0].text, page: q('check').textContent };
    }, (r) => {
      assert.equal(r.hidden, true);
      assert.match(r.text, /Car: Toyota[^]*P0171: System too lean[^]*Before any repair[^]*written estimate/);
      assert.doesNotMatch(r.text, /VIN/);
      assert.deepEqual([r.refused.language, r.refused.text], ['en', `${r.text} My words.`]);
      assert.equal(r.withVin, `${r.refused.text}\n\nVIN: JTTESTVIN00000000`);
      assert.equal(r.without, r.refused.text);
      assert.equal(r.asked.length, 2);
      const mail = decodeURIComponent(r.mail);
      assert.match(mail, /^mailto:\?subject=Códigos de falha do meu carro&body=Olá,\r\n/);
      assert.equal(mail.split('body=')[1].replace(/\r/g, ''), r.shared);
      assert.doesNotMatch(r.shared, /Before|Stored|VIN|\{/);
      assert.equal(r.page, 'Check codes');
    }),

    page('a recent clearing is pointed out, and unknown values are said to be unknown', async () => {
      await press(q('wasCleared'));
      const old = q('cleared').innerText;
      fake.car.since = { '0101': [0, 0x07, 0xe5, 0x21], '0131': [0, 12] };
      await press(q('wasCleared'));
      const recent = { text: q('cleared').innerText, open: [...q('cleared').querySelectorAll('.alert')].length };
      q('language').value = 'fr';
      q('language').dispatchEvent(new Event('change'));
      await until(() => /inspection|effac/.test(q('cleared').innerText));
      return { old, recent, french: q('cleared').innerText, kept: saved().values };
    }, (r) => {
      assert.match(r.old, /found no sign[^]*proves nothing[^]*1,000 km \(621 mi\)[^]*40[^]*20 h 0 min[^]*Misfire\s+finished/);
      assert.doesNotMatch(r.old, /not finished/);
      assert.match(r.recent.text, /not long ago[^]*12 km \(7 mi\)[^]*Warm starts since then\s+The car does not say[^]*Catalytic converter\s+not finished/);
      assert.equal(r.recent.open, 2);
      assert.doesNotMatch(r.french, /since|finished|The car/);
      assert.deepEqual(r.kept.map((x) => x.raw['0131']), [[3, 232], [0, 12]]);
    }),

    page('sessions: a new one keeps the old, which opens again; notes and files work', async () => {
      const type = (id, text) => { q(id).value = text; for (const e of ['input', 'change']) q(id).dispatchEvent(new Event(e)); };
      const openFile = async (state) => {
        const files = new DataTransfer();
        files.items.add(new File([typeof state === 'string' ? state : JSON.stringify(state)], 'x.json'));
        q('openFile').files = files.files;
        q('status').textContent = '';
        q('openFile').dispatchEvent(new Event('change'));
        await untilStored(() => q('status').textContent);
        return q('status').textContent;
      };
      const button = (text) => [...q('sessions').querySelectorAll('button')].find((b) => b.textContent === text);
      type('name', 'First');
      type('notes', 'Rattles');
      await pressStored(q('check'));
      q('fresh').click();
      await untilStored(() => q('sessions').rows.length === 1);
      const fresh = { list: q('sessions').innerText, notes: q('notes').value, checks: saved().checks.length };
      await openFile('nonsense');
      const refused = q('status').textContent;
      const file = { app: 'obdurate', version: 1, started: '2026-01-02T00:00:00.000Z', name: 'Old file', live: [], events: [],
        entries: [{ t: 1, target: '7C4', cmd: '13', lines: ['7CC 04 53 01 94 12'] }], vin: 'removed', maker: 'Toyota' };
      const opened = { status: await openFile(file), name: q('name').value, codes: codesText(), list: q('sessions').innerText };
      await pressStored(q('check'));
      const other = { notice: q('notice').textContent, checks: saved().checks.length, rows: q('sessions').rows.length };
      await untilStored(() => button('Open'));
      [...q('sessions').rows].find((r) => /First/.test(r.innerText)).querySelector('button').click();
      await untilStored(() => q('name').value === 'First');
      const again = { notes: q('notes').value, codes: codesText() };
      const rows = q('sessions').rows.length;
      await untilStored(() => !/First/.test(q('sessions').innerText));
      button('Delete').click();
      await untilStored(() => q('sessions').rows.length < rows || !button('Delete'));
      return { fresh, refused, opened, other, again, asked, before: rows, left: q('sessions').rows.length };
    }, (r) => {
      assert.match(r.fresh.list, /First[^]*P0171/);
      assert.deepEqual([r.fresh.notes, r.fresh.checks], ['', 1]);
      assert.match(r.refused, /not a file from obdurate/);
      assert.deepEqual([r.opened.status, r.opened.name], ['File opened.', 'Old file']);
      assert.match(r.opened.codes, /Air conditioning[^]*B1412/);
      assert.match(r.other.notice, /another car, or the opened file has no VIN/);
      assert.equal(r.other.checks, 1);
      assert.equal(r.again.notes, 'Rattles');
      assert.match(r.again.codes, /P0171/);
      assert.match(r.asked.at(-1), /cannot be undone/);
      assert.equal(r.left, r.before - 1);
    }),

    page('an agent in the browser gets the report with only the start of the VIN, code explanations, and nothing that changes the car', async () => {
      await until(() => !q('agentNote').hidden);
      await press(q('check'));
      const tool = (name) => window.offered.find((x) => x.name === name);
      return {
        names: window.offered.map((x) => x.name), readOnly: window.offered.every((x) => x.annotations.readOnlyHint),
        vin: saved().vin, report: await tool('get_car_report').execute({}),
        code: await tool('explain_trouble_code').execute({ code: ' p0420 ' }),
        own: await tool('explain_trouble_code').execute({ code: 'B1801' }),
        ownAlias: await tool('explain_trouble_code').execute({ code: 'B1801', module: '784' }),
        guide: await tool('explain_trouble_code').execute({ code: 'C1405', module: '7B0' }),
        unknown: await tool('explain_trouble_code').execute({ code: 'P1ABC' }),
        bad: await tool('explain_trouble_code').execute({ code: '../x' }).catch((e) => e.message),
      };
    }, ({ names, readOnly, vin, report, code, own, ownAlias, guide, unknown, bad }) => {
      assert.deepEqual(names, ['get_car_report', 'explain_trouble_code']);
      assert.ok(readOnly && vin);
      assert.match(report, /Trouble codes:\n- /);
      assert.ok(!report.includes(vin));
      assert.ok(code.title && code.text && code.sources.length);
      assert.equal(code.from, 'OBDex');
      assert.match(code.causes[0].ratingByOBDex, /^(high|medium|low)$/);
      assert.equal(own.from, 'obdurate');
      assert.equal(own.maker, 'Toyota');
      assert.match(own.title, /Driver airbag/);
      assert.equal(ownAlias.from, 'obdurate');
      assert.match(ownAlias.title, /Driver airbag/);
      assert.equal(guide.from, 'obdurate');
      assert.match(guide.title, /^Front right wheel speed sensor/);
      assert.equal(unknown.known, false);
      assert.match(bad, /Not a trouble code/);
    }),

    page('a make-specific code on a second address translates without loading OBDex', async () => {
      fake.car.engine = { '03': [], '07': [], '0A': [] };
      fake.car.codes = { 784: [0x98, 0x01] };
      localStorage.setItem('obdurate-modules', '["784"]');
      await press(q('check'));
      const en = row('Airbag').innerText;
      q('language').value = 'fr';
      q('language').dispatchEvent(new Event('change'));
      await until(() => /coupure dans le circuit/.test(codesText()));
      const fr = row('Coussins gonflables').innerText;
      const loadedCodes = performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((n) => n.startsWith('/codes/'));
      return { en, fr, loadedCodes, explains: document.querySelectorAll('.explain').length };
    }, (r) => {
      assert.match(r.en, /B1801[^]*Driver airbag: break in the circuit/);
      assert.match(r.fr, /B1801[^]*coupure dans le circuit/);
      assert.deepEqual(r.loadedCodes, []);
      assert.equal(r.explains, 0);
    }),

    page('Toyota moreCodes overrides OBDex and marks English-only multi-meaning lists in French', async () => {
      fake.car.engine = { '03': [], '07': [], '0A': [] };
      fake.car.codes = { '7B0': [0x42, 0x05], '7A1': [0x55, 0x44] };
      localStorage.setItem('obdurate-modules', '["7B0","7A1"]');
      await press(q('check'));
      const absText = row('ABS / stability').innerText;
      const loadedCodes = performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((n) => n.startsWith('/codes/'));
      q('language').value = 'fr';
      q('language').dispatchEvent(new Event('change'));
      await until(() => /Selon le modèle/.test(codesText()));
      const epsRow = row('Direction assistée');
      const epsList = epsRow.querySelector('ul.meanings');
      return { absText, loadedCodes, epsText: epsRow.innerText, epsLang: epsList && epsList.lang, explains: document.querySelectorAll('.explain').length };
    }, (r) => {
      assert.match(r.absText, /C0205[^]*Front Speed Sensor LH Circuit/);
      assert.doesNotMatch(r.absText, /Stop Lamp Switch/);
      assert.deepEqual(r.loadedCodes, []);
      assert.equal(r.explains, 0);
      assert.match(r.epsText, /Selon le modèle, ce code peut signifier :[^]*High Engine\/Pseudo Engine Revolution Signal[^]*High Pseudo Engine Revolution Signal/);
      assert.equal(r.epsLang, 'en');
    }),
    page('the text for an AI has the readings and the language, and the VIN only if the user wants it', async () => {
      const copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => copied.push(text) } });
      fake.car.vin = 'JTTESTFAK00001234';
      q('notes').value = 'my VIN is JTTESTFAK00001234';
      q('notes').dispatchEvent(new Event('input'));
      q('language').value = 'pt';
      q('language').dispatchEvent(new Event('change'));
      await until(() => document.documentElement.lang === 'pt');
      await press(q('check'));
      await press(q('wasCleared'));
      q('copyAi').click();
      await until(() => copied.length);
      const ticked = q('aiNoVin').checked && q('aiNoSerials').checked;
      q('aiNoVin').click();
      q('copyAi').click();
      await until(() => copied.length > 1);
      return { text: copied[0], ticked, all: copied[1], status: q('status').textContent };
    }, ({ text, ticked, all, status }) => {
      assert.ok(ticked);
      assert.match(all, /\nVIN: JTTESTFAK00001234\n[^]*my VIN is JTTESTFAK00001234/);
      assert.match(status, /identificar o seu carro/);
      assert.match(text, /Answer in Português\.[^]*Make: Toyota\nStart of the VIN, for the model: JTTESTFAK00\n[^]*my VIN is \*{17}[^]*P0171 \(System too lean[^]*Driven since: 1000 km/);
      assert.doesNotMatch(text, /1234/);
    }),

    page('codes shown for one car are never cleared in another', async () => {
      await pressStored(q('check'));
      fake.car.vin = 'JTTESTFAK00001234';
      await pressStored(row('Air conditioning').querySelector('button.clear'));
      await untilStored(() => /Nothing was cleared/.test(q('status').textContent));
      const other = { status: q('status').textContent, checks: saved().checks.length };
      q('check').click();
      other.asked = q('carName').open; // it is another car, so its name is asked
      await pressStored(q('carName').querySelector('button[type=button]'));
      await pressStored(row('Air conditioning').querySelector('button.clear'));
      return { other, status: q('status').textContent, sent: fake.car.sent.filter((c) => c === '14' || c === '04') };
    }, (r) => {
      assert.match(r.other.status, /Nothing was cleared: this is not the car/);
      assert.equal(r.other.checks, 0);
      assert.equal(r.other.asked, true);
      assert.match(r.status, /cleared\./);
      assert.deepEqual(r.sent, ['14']);
    }),

    page('when the car cannot be confirmed, clearing asks first', async () => {
      await press(q('check'));
      fake.car.vin = '';
      const answers = [true, false, true, true, true];
      window.confirm = (text) => { asked.push(text); return answers.shift(); };
      await press(row('Engine').querySelector('button.clear'));
      const refused = { status: q('status').textContent, sent: fake.car.sent.includes('04') };
      await press(row('Engine').querySelector('button.clear'));
      return { asked, refused, sent: fake.car.sent.includes('04') };
    }, (r) => {
      assert.match(r.asked[1], /could not confirm that this is the car[^]*Continue anyway/);
      assert.deepEqual(r.refused, { status: 'Nothing was cleared.', sent: false });
      assert.equal(r.sent, true);
    }),

    page('a file that identifies the car asks first, and leaves that out unless the user unticks it', async () => {
      const files = [];
      const copied = [];
      URL.createObjectURL = (file) => { files.push(file); return '#'; };
      HTMLAnchorElement.prototype.click = () => {};
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => copied.push(text) } });
      fake.car.vin = 'JTTESTFAK00001234';
      q('download').click();
      const empty = { open: q('vinChoice').open, files: files.length };
      for (const n of '0123456789ABC') fake.car.replies[`7C4 1A8${n}`] = [0x53, 0x4e, 0x37];
      await press(q('scan'));
      const [noVin, noSerials] = q('vinChoice').querySelectorAll('input');
      const tap = (label) => [...q('vinChoice').querySelectorAll('button')].find((b) => b.textContent.startsWith(label)).click();
      q('download').click();
      const first = { open: q('vinChoice').open, files: files.length, text: q('vinChoice').innerText, focus: document.activeElement.textContent };
      tap('Cancel');
      const cancelled = { open: q('vinChoice').open, files: files.length };
      q('download').click();
      tap('Continue');
      q('copy').click();
      tap('Continue');
      q('download').click();
      noVin.click();
      tap('Continue');
      q('download').click();
      const again = [noVin.checked, noSerials.checked];
      noSerials.click();
      tap('Continue');
      await until(() => copied.length);
      const vin = (text) => vinOf(JSON.parse(text).entries);
      const serial = async (file) => JSON.parse(await file.text()).entries.find((e) => e.target === '7C4' && e.cmd === '1A8C').lines.join();
      return { again, serials: await Promise.all(files.slice(1).map(serial)), last: vin(await files[3].text()), empty, first, cancelled, open: q('vinChoice').open, vins: [vin(await files[1].text()), vin(copied[0]), vin(await files[2].text())],
        maker: JSON.parse(copied[0]).maker, kept: vinOf(saved().entries) };
    }, (r) => {
      assert.deepEqual(r.empty, { open: false, files: 1 });
      assert.deepEqual([r.first.open, r.first.files, r.first.focus], [true, 1, 'Continue']);
      assert.match(r.first.text, /Do not give them to strangers/);
      assert.deepEqual(r.again, [true, true]);
      assert.deepEqual(r.serials.slice(0, 2), ['(removed)', '(removed)']);
      assert.match(r.serials[2], /5A 8C 53 4E 37/);
      assert.equal(r.last, '*'.repeat(17));
      assert.deepEqual([r.cancelled, r.open], [{ open: false, files: 1 }, false]);
      const none = '*'.repeat(17);
      assert.deepEqual(r.vins, [none, none, 'JTTESTFAK00001234']);
      assert.deepEqual([r.maker, r.kept], ['Toyota', 'JTTESTFAK00001234']);
    }),

    page('a scan finishes, and its modules are remembered', async () => {
      await press(q('scan'));
      return { status: q('status').textContent, summary: q('summary').textContent,
        modules: JSON.parse(localStorage.getItem('obdurate-modules')), scanDisabled: q('scan').disabled };
    }, (r) => {
      assert.match(r.status, /^Scan complete/);
      assert.match(r.summary, /stored: P0171/);
      assert.ok(r.modules.includes('7C4') && r.modules.includes('750/40'));
      assert.equal(r.scanDisabled, true);
    }),
  ]);
});
