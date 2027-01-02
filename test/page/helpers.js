// Runs inside the page, before the app: a simulated car and shortcuts for the scenarios, which
// are global names there.
import { createFake } from '../../demo-car.js';
import { ENTRY_WORDS, isReadOnly } from '../../obd-ble.js';
import { use } from '../../lang.js';
import { vinOf } from '../../messages.js';
import { translatePage } from '../../page/translate.js';

const fake = createFake();
// ?gate opens the page like a first visit.
if (!new URLSearchParams(location.search).has('gate')) localStorage.setItem('obdurate-gate', ENTRY_WORDS);
// Only ?name asks which car it is, like a first visit.
if (!new URLSearchParams(location.search).has('name') && !localStorage.getItem('obdurate-car')) localStorage.setItem('obdurate-car', '{"asked":true}');
// ?language=fr opens the page in the language chosen on an earlier visit.
if (new URLSearchParams(location.search).has('language')) localStorage.setItem('obdurate-language', JSON.stringify(new URLSearchParams(location.search).get('language')));
Object.defineProperty(navigator, 'bluetooth', { value: fake.bluetooth });
// No copy for offline use: test/offline.test.js tests that with a real browser.
Object.defineProperty(navigator, 'serviceWorker', { value: undefined });
// A browser that offers pages' tools to AI agents (WebMCP).
window.offered = [];
Object.defineProperty(document, 'modelContext', { value: { registerTool: async (tool) => { window.offered.push(tool); } } });
const q = (id) => document.getElementById(id);
const until = async (check) => { while (!check()) await new Promise((r) => setTimeout(r, 20)); };
// For anything in the database, which works in real time: the simulated clock stands still
// during a request, so it cannot run out first.
const untilStored = async (check) => { while (!check()) { await fetch('/index.html'); await new Promise((r) => setTimeout(r, 5)); } };
const finished = () => until(() => q('stop').disabled && document.documentElement.dataset.guides !== 'loading');
const asked = [];
window.answer = true; // to every question; scenarios change it
window.confirm = (text) => { asked.push(text); return window.answer; };
const saved = () => JSON.parse(localStorage.getItem('obdurate-scan'));
// The modules are folded, and innerText leaves out what is folded: these open them first.
const unfold = (part) => { for (const d of part.querySelectorAll('details.module')) d.open = true; return part; };
const row = (name) => { const r = [...q('codes').rows].find((x) => x.innerText.startsWith(name)); return r && unfold(r); };
const unfoldCodes = () => unfold(q('codes'));
const codesText = () => unfoldCodes().innerText;
const press = async (element) => { element.click(); await finished(); };
// The same for a tap that also puts a session in the database.
const pressStored = async (element) => { element.click(); await untilStored(() => q('stop').disabled); await finished(); };
const startRecording = async () => {
  q('live').click();
  await until(() => /Tap Stop/.test(q('status').textContent) && q('values').rows.length > 3);
};
// A scenario returns plain data; the test reads it from the page.
function scenario(run) {
  addEventListener('load', async () => {
    let result;
    await until(() => !q('gateForm').hidden || document.documentElement.dataset.ready || /Could not load/.test(q('status').textContent));
    await until(() => document.documentElement.dataset.guides !== 'loading');
    try { result = { value: await run() }; } catch (e) { result = { error: String(e.stack || e) }; }
    const out = document.createElement('script');
    out.type = 'application/json';
    out.id = 'result';
    out.textContent = encodeURIComponent(JSON.stringify(result));
    document.body.append(out);
  });
}

Object.assign(window, { fake, q, until, untilStored, finished, asked, saved, row, codesText, unfoldCodes, press, pressStored, startRecording, scenario, isReadOnly, use, vinOf, translatePage });
