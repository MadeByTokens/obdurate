// Connects the buttons to the scanner. The parts of the page are in the other files here.
import { errorText } from '../obd-ble.js';
import { t, translator, currentLanguage } from '../lang.js';
import { vinOf } from '../messages.js';
import { watchValues } from '../live.js';
import { hasContent } from '../session.js';
import { replay } from '../guides.js';
import { READS, clearedReport } from '../cleared.js';
import { passGate } from './gate.js';
import { createStore } from './store.js';
import { codeHistory, otherModules, showCodes } from './codes.js';
import { createLiveTable } from './live-table.js';
import { createGuide } from './guide.js';
import { createFast } from './fast.js';
import { createNote } from './note.js';
import { createSharing } from './sharing.js';
import { createArchive } from './archive.js';
import { createSessions } from './sessions.js';
import { createReader, createOffline } from './offline.js';
import { showCredits } from './credits.js';
import { createLanguage } from './language.js';
import { createMake } from './make.js';
import { createNow } from './now.js';
import { summaryText } from './summary.js';
import { createCar, carDataProblem } from './car.js';
import { createClear } from './clear.js';
import { createRecording } from './record.js';
import { createCodeTexts } from '../code-texts.js';
import { loadGarage } from '../cars.js';
import { aiText } from '../ai.js';

async function start() {
  const $ = (id) => document.getElementById(id);
  const status = (text) => { if ($('status').textContent !== text) $('status').textContent = text; };
  const notice = (text) => { if ($('notice').textContent !== text) $('notice').textContent = text; $('notice').hidden = !text; };

  await passGate({ page: document.body, loading: $('gateLoading'), form: $('gateForm'), input: $('gateWords'), note: $('gateNote') }, window.localStorage);

  // The notice comes next: it must not wait for anything else.
  const showTerms = () => {
    if ($('terms').showModal) $('terms').showModal();
    else alert([...$('terms').querySelectorAll('p')].map((p) => p.textContent).join('\n\n')); // iOS before 15.4
  };
  $('showTerms').addEventListener('click', showTerms);
  showTerms();

  // The demo has its own car and keeps nothing, so it cannot mix with real data.
  const isDemo = new URLSearchParams(location.search).has('demo');
  let bluetooth = navigator.bluetooth;
  const memory = {};
  const store = createStore(isDemo ? { getItem: (key) => memory[key] || (key === 'obdurate-language' ? localStorage.getItem(key) : null), setItem: (key, text) => { memory[key] = text; } } : localStorage);
  if (isDemo) store.state.demo = true;
  $('demo').hidden = !isDemo;
  $('tryDemo').hidden = isDemo;
  let logLines = [];
  let logTimer = null;
  function log(text) {
    logLines.push(text);
    if (logLines.length > 200) logLines = logLines.slice(-150);
    // Commands and replies are already stored as entries; keep the rest as events.
    if (!/^[<>] /.test(text)) store.state.events.push(`${new Date().toISOString()} ${text}`);
    if (!logTimer) logTimer = setTimeout(() => { logTimer = null; $('log').textContent = logLines.join('\n'); }, 300);
  }

  const reader = createReader();
  const readJson = reader.read;
  const codeTexts = createCodeTexts(reader.readCodes);
  const language = createLanguage({ select: $('language'), others: [$('noteLanguage')] }, { read: readJson, store, status, log, onChange: showAgain });
  let garage;
  try {
    const cars = loadGarage(language.readCar);
    cars.catch(() => {}); // reported below; the language comes first
    await language.start();
    garage = await cars;
    if (isDemo) {
      const { createDemo } = await import('../demo-car.js');
      bluetooth = createDemo().bluetooth;
    }
  } catch (e) {
    status(t(carDataProblem(e).said));
    return;
  }

  // The seconds left and the reason, while the app waits before clearing.
  const showCountdown = (waiting) => {
    $('countdown').hidden = $('skip').hidden = !waiting;
    $('job').classList.toggle('waiting', !!waiting);
    if (!waiting) return;
    $('seconds').textContent = `${waiting.seconds} s`;
    if ($('why').textContent !== waiting.why) $('why').textContent = waiting.why; // read aloud once
  };

  // A question that the user must answer before the app goes on.
  const ask = (paragraphs) => confirm(paragraphs.join('\n\n'));
  const car = createCar({
    bluetooth, wakeLock: navigator.wakeLock, store, garage, ask, status, notice, log,
    startNew: (options) => sessions.startNew(options),
    onBusy: busy,
    onProgress(text, part, waiting) {
      status(`${text}…`);
      $('bar').value = part;
      showCountdown(waiting);
    },
    onSave: save,
    onEnd() {
      showCountdown(null);
      save();
      refreshCodes();
    },
  });
  try { await car.loadProfile(); } catch (e) {
    status(t(carDataProblem(e).said));
    return;
  }
  let shown = null; // the code history on the page
  let myCar = null; // the form for the name of the car, when it has been loaded

  function save() {
    summary();
    if (!store.save()) $('summary').textContent += ` ${t('Warning: phone storage is full. Share the file before closing this page.')}`;
  }

  function summary() {
    $('summary').textContent = summaryText(store.state, nameOf);
    $('scan').textContent = store.state.entries.length && !store.state.finished ? t('Continue scan') : t('Start scan');
    $('scan').disabled = car.isAsking || !!store.state.finished;
    $('searchRow').hidden = !store.knownModules() || !!store.state.entries.length;
    $('fresh').hidden = !hasContent(store.state);
    $('sessionsPart').hidden = isDemo;
  }

  // The codes are shown at once; their explanations follow when they have been loaded.
  function refreshCodes() {
    const history = codeHistory(store.state, car.profile);
    const show = () => showCodes($('codes'), history, otherModules(store.state, car.profile), {
      car: { ...store.carName(), make: (store.carName() || {}).make || car.profile.maker },
      disabled: car.isAsking,
      onClear: createClear({ car, nameOf, ask, status }),
      onGuide: (entry) => guide.open(entry),
      explain: codeTexts.explain,
      details: codeTexts.details,
      inside: (box, target) => import('./inside.js').then(({ showInside }) => showInside(box, { entries: store.state.entries, profile: car.profile, target }))
        .catch(() => { box.textContent = t('Could not load it. Check the internet connection.'); }),
    });
    show();
    if (myCar) myCar.show();
    shown = history;
    $('writeNote').hidden = !history.length;
    codeTexts.load(history.flatMap((m) => m.lines.map((l) => l.code)))
      .then((isNew) => { if (isNew && shown === history) show(); })
      .catch((e) => log(`Explanations not loaded: ${errorText(e)}`));
    if (isStarted) loadGuides();
  }

  // The guides load right after the start, so that they are there if the signal is lost later.
  let isStarted = false;
  async function loadGuides() {
    const { dataset } = document.documentElement; // the tests wait for this
    dataset.guides = 'loading';
    let isNew;
    try { isNew = await car.profile.loadGuides(); } catch (e) {
      dataset.guides = 'missing';
      log(`Guides not loaded: ${errorText(e)}`);
      return false;
    }
    dataset.guides = 'ready';
    if (!isNew) return true;
    refreshCodes();
    fast.refresh();
    return true;
  }

  const nameOf = (id) => t(car.profile.moduleNames[id] || id);

  function busy(on) {
    for (const b of $('codes').querySelectorAll('button')) b.disabled = on;
    for (const id of ['live', 'fresh', 'scan', 'check', 'wasCleared', 'now', 'language', 'openFile', 'reload']) $(id).disabled = on;
    for (const b of $('sessions').querySelectorAll('button')) b.disabled = on;
    $('stop').disabled = !on;
    $('job').classList.toggle('running', on);
  }

  // For the guides: the same, but a problem is thrown so that the guide can show it.
  const runOrThrow = async (job) => {
    const problem = await car.run(job);
    if (problem) throw new Error(problem);
  };
  const guide = createGuide($('guide'), {
    async read(id) {
      let row = null;
      await runOrThrow(async (s) => { row = s.profile.item(id) ? await s.read(id) : null; status(t('Ready.')); });
      return row;
    },
    watch: (id, onRow) => runOrThrow(async (s) => {
      if (!s.profile.item(id)) return;
      status(t('Watching for the guide.'));
      await watchValues(s, onRow, { id, onSpeed: drivingNotice });
      status(t('Ready.'));
    }),
    stop: () => $('stop').click(),
    onNote: () => note.open(),
    onCheck: () => readCodes(),
    save(record) {
      const guides = store.state.guides ||= [];
      if (!guides.includes(record)) guides.push(record);
      save();
    },
  });

  // The note can be in another language than the page.
  const note = createNote($('note'), {
    get language() { return currentLanguage(); },
    vin: () => vinOf(store.state.entries) || store.car.vin,
    async write(code) {
      await loadGuides();
      const history = codeHistory(store.state, car.profile);
      const [texts] = await Promise.all([language.textsOf(code), codeTexts.load(history.flatMap((m) => m.lines.map((l) => l.code)))]);
      const { workshopNote } = await import('../note.js');
      return workshopNote({
        history, language: code, t: translator(texts), maker: car.profile.maker, demo: isDemo,
        runs: (store.state.guides || []).map((record) => replay(record, car.profile.guides)).filter(Boolean),
        explain: codeTexts.explain,
      });
    },
  });
  $('writeNote').addEventListener('click', () => note.open());

  const drivingNotice = (speed) => notice(speed > 5 ? t('Driving: do not watch or touch the phone. It goes on by itself, at your own risk. If the car behaves strangely, park safely and unplug the adapter.') : '');

  const now = createNow({ button: $('now'), rows: $('nowRows'), time: $('nowTime') }, { car, status, drivingNotice });

  const checkCodes = () => car.run(async (s) => {
    const { codes, unknown } = await s.checkCodes(store.knownModules());
    const n = Object.values(codes).flat().length;
    const missing = unknown.length ? ` ${t('Could not read codes from: {modules}.', { modules: unknown.map(nameOf).join(', ') })}` : '';
    status((n ? t('Codes read. See the list above.') : t('No codes found in the modules that answered. This does not prove that the car is free of faults or safe to drive.')) + missing);
  });
  // When it is done, the page moves to the codes.
  const readCodes = async () => {
    if (!await checkCodes() && $('codes').rows.length) $('codes').scrollIntoView();
  };
  const nameFirst = (go) => () => { if (myCar && !isDemo) myCar.first(go); else go(); };
  $('check').addEventListener('click', nameFirst(readCodes));
  const fast = createFast({ open: $('fast'), panel: $('fastPanel'), choices: $('fastChoices'), close: $('fastClose') }, {
    guides: () => car.profile.guides,
    async onOpen() { if (!await loadGuides()) status(t('Not everything could be downloaded. Check the internet connection and try again.')); },
    onGuide: (entry) => guide.open(entry),
    onCheck: readCodes,
    onAll: () => $('check').scrollIntoView(),
  });

  let cleared = null; // the last report on the page
  $('wasCleared').addEventListener('click', () => car.run(async (s) => {
    const { showCleared } = await import('./cleared.js');
    cleared = clearedReport(await s.engineValues(READS, 'since cleared'));
    showCleared($('cleared'), cleared);
    status(t('Ready.'));
  }));

  $('scan').addEventListener('click', nameFirst(() => {
    if (!ask([t('A full scan sends thousands of questions to every module, including the brakes and airbag.'),
      t('Keep the car parked until it ends. A module could freeze, restart or turn on a warning light. If that happens, stop the scan, unplug the adapter, and switch the ignition off and on. If it stays, ask a workshop. You decide, at your own risk.'), t('Continue anyway?')])) { status(t('Scan not started.')); return; }
    car.run(async (s) => {
      await s.full($('search').checked ? null : store.knownModules());
      store.rememberModules();
      $('bar').value = 1;
      status(t('Scan complete. Now record live values, or save the file.'));
    });
  }));

  $('live').addEventListener('click', createRecording({
    car, store, ask, status, log, drivingNotice,
    isStatus: (text) => $('status').textContent === text,
    showRows: () => createLiveTable($('values'), car.profile),
  }));

  $('stop').addEventListener('click', () => { car.stop(); });

  $('skip').addEventListener('click', () => { car.skip(); });

  $('fresh').addEventListener('click', () => {
    sessions.startNew().then((isNew) => { if (isNew) status(t('New session. The one before is in the list of earlier sessions.')); });
  });

  // Shows the current session, after another one was opened or begun.
  async function showSession() {
    await car.loadProfile();
    $('name').value = store.state.name || '';
    $('notes').value = store.state.notes || '';
    cleared = null;
    $('cleared').hidden = true;
    $('note').hidden = true;
    guide.close();
    $('values').textContent = '';
    summary();
    if (!car.isAsking) refreshCodes();
  }
  const sessions = createSessions({ list: $('sessions'), file: $('openFile') }, {
    archive: isDemo ? { list: async () => [], put: async () => {} } : createArchive(window.indexedDB), store, status, onChange: showSession,
  });

  $('notes').value = store.state.notes || '';
  $('notes').addEventListener('input', () => { store.state.notes = $('notes').value; });
  $('notes').addEventListener('change', save);
  $('name').value = store.state.name || '';
  $('name').addEventListener('input', () => { store.state.name = $('name').value.trim(); });
  $('name').addEventListener('change', save);

  const vins = () => [vinOf(store.state.entries), store.state.vin === 'removed' ? null : store.state.vin, store.car.vin];
  const textForAi = () => aiText({
    state: store.state, vins: vins(), history: codeHistory(store.state, car.profile), profile: car.profile,
    runs: (store.state.guides || []).map((record) => replay(record, car.profile.guides)).filter(Boolean),
    answerIn: $('language').selectedOptions[0] ? $('language').selectedOptions[0].textContent : 'English',
    explain: codeTexts.explain, withVin: !$('aiNoVin').checked, withSerials: !$('aiNoSerials').checked,
  });
  // Most browsers have nothing for agents, so they do not load this.
  if (document.modelContext) import('./agent.js').then(({ agentTools, offerTools }) => offerTools(document.modelContext, agentTools({
    read: textForAi,
    async explain(code) {
      const [, details] = await Promise.all([codeTexts.load([code]), codeTexts.details(code)]);
      const known = codeTexts.explain(code);
      // An agent has to see whose words these are, above all the ratings.
      return known && { code, from: 'OBDex', title: known.title, causes: known.causes.map((c) => ({ cause: c.text, ratingByOBDex: c.rating })), ...details };
    },
  }))).then((offered) => { $('agentNote').hidden = !offered; }).catch((e) => log(`Agent tools not offered: ${errorText(e)}`));
  $('copyAi').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(textForAi());
      status($('aiNoVin').checked && $('aiNoSerials').checked ? t('Copied, without your VIN. Paste it into the AI you use.')
        : t('Copied. You chose to include what can identify your car: paste it only where you want that to be known.'));
    } catch (e) { status(t('Copy failed. Use Share or Download.')); }
  });

  createSharing({ dialog: $('vinChoice'), share: $('share'), download: $('download'), copy: $('copy') }, {
    read: () => ({ state: store.state, vins: vins(), maker: car.profile.maker }),
    status,
  });

  createOffline({ button: $('getReady'), note: $('offlineNote'), newVersion: $('newVersion') }, { reader, log });
  $('reload').addEventListener('click', () => { save(); location.reload(); });

  const make = createMake($('make'), { makers: garage.makers, store, car, status, onChange: refreshCodes });

  // Everything that was written in the language before.
  function showAgain() {
    make.refresh();
    now.clear();
    $('values').textContent = '';
    status(t('Ready.'));
    summary();
    refreshCodes();
    guide.refresh();
    fast.refresh();
    sessions.show();
    if (cleared) import('./cleared.js').then(({ showCleared }) => showCleared($('cleared'), cleared));
    credits();
  }

  const credits = () => readJson('credits').then((list) => showCredits($('credits'), list)).catch((e) => log(`Credits not loaded: ${errorText(e)}`));
  credits();
  summary();
  refreshCodes();
  sessions.show();
  status(bluetooth ? t('Ready.') : t('This browser has no Web Bluetooth. Open this page in WebBLE, or try the demo car.'));
  document.documentElement.dataset.ready = 'yes';
  isStarted = true;
  loadGuides();
  // These would make the start slower. They come right after it, in case the signal is lost later.
  for (const file of ['../note.js', './inside.js', './cleared.js']) import(file).catch(() => {}); // tried again when it is needed
  import('./my-car.js').then(({ createMyCar }) => {
    myCar = createMyCar({ dialog: $('carName'), button: $('myCar') }, { store, makers: garage.makers, onChange: refreshCodes });
    myCar.show();
  }).catch((e) => log(`Form not loaded: ${errorText(e)}`));
}
start();
