import test from 'node:test';
import assert from 'node:assert';
import { carFile } from './texts.js';
import { createStore } from '../page/store.js';
import { codeHistory, otherModules, showCodes } from '../page/codes.js';
import { use } from '../lang.js';
import { buildProfile } from '../cars.js';
const profile = buildProfile(carFile('common'), carFile('toyota'));

function fakeStorage(items = {}) {
  return {
    items, full: false,
    getItem: (key) => (key in items ? items[key] : null),
    setItem(key, value) { if (this.full) throw new Error('QuotaExceededError'); items[key] = value; },
  };
}

test('the store keeps a scan between visits', () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  store.state.entries.push({ target: '7E0', cmd: '0100' });
  assert.equal(store.save(), true);
  assert.equal(createStore(storage).state.entries.length, 1);
});

test('damaged and older saves still open', () => {
  assert.deepEqual(createStore(fakeStorage({ 'obdurate-scan': '{broken' })).state.entries, []);
  const damaged = fakeStorage({ 'obdurate-scan': '{"entries":[{"cmd":5}]}' });
  assert.deepEqual(createStore(damaged).state.entries, []);
  assert.match(damaged.items['obdurate-scan-damaged'], /5/);
  const old = JSON.stringify({ entries: [], live: [], events: [] });
  assert.deepEqual(createStore(fakeStorage({ 'obdurate-scan': old })).state.checks, []);
});

test('starting over works with full storage, and keeps checks and modules', () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  Object.assign(store.state, { finished: 'x', modules: ['7E0'], checks: [{ codes: {} }], live: [[1, '0C', '00']] });
  storage.full = true;
  assert.equal(store.save(), false);
  store.startOver();
  assert.deepEqual([store.state.live.length, store.state.checks.length], [0, 1]);
  storage.full = false;
  Object.assign(store.state, { finished: 'x', modules: ['7E0'] });
  store.startOver();
  assert.deepEqual(createStore(storage).knownModules(), ['7E0']);
});

test('code history: gone, active, past, and what can be cleared', () => {
  const check = (t, codes, active) => ({ t, codes, active });
  const history = codeHistory({ started: 0, entries: [], checks: [
    check(1, { '7C4': ['B1412', 'B1421'], '780': ['B1000'], '784': ['B1000'], '7DF': ['P0171'], '7E0': [] }, { '780': [], '7C4': null }),
    check(2, { '7C4': ['B1421'] }, { '7C4': ['B1421'] }),
  ] }, profile);
  const of = (target) => history.find((h) => h.target === target);
  const states = (target) => of(target).lines.map((l) => `${l.code} ${l.state.join('. ')}`);
  assert.deepEqual(states('7C4'), ['B1412 Gone at the last check', 'B1421 PRESENT NOW']);
  assert.deepEqual([of('7C4').t, states('780')[0]], [2, 'B1000 From the past, not present now']);
  assert.match(states('7DF')[0], /P0171 Stored/);
  assert.deepEqual(['7C4', '780', '7DF'].map((t) => of(t).canClear), [true, true, true]);
  assert.deepEqual([of('784'), of('780').ids], [undefined, ['780', '784']]); // one airbag module
  assert.equal(of('7E0'), undefined);
});

test('modules without codes: read, not readable, and not searched for, at the last check', () => {
  const check = (t, codes, more) => ({ t, codes, active: {}, ...more });
  const state = { started: 0, entries: [], checks: [
    check(1, { '7C4': ['B1412'], '7B0': [], '780': [] }),
    check(2, { '7B0': [] }, { unknown: ['7C4', '780'], bodySkipped: true }),
  ] };
  const names = (list) => list.map((m) => String(m.name));
  const look = () => { const o = otherModules(state, profile); return [names(o.clean).length, names(o.unread).length, names(o.waiting), o.bodySkipped]; };
  assert.deepEqual(look(), [1, 1, [], true]);
  const [ac] = codeHistory(state, profile);
  assert.deepEqual([ac.target, ac.unread, ac.codes, ac.t], ['7C4', true, ['B1412'], 1]);
  state.modules = ['7E0'];
  assert.deepEqual(look(), [1, 1, ['Engine'], false]);
});

test('two addresses of one module are one entry, unless they tell different things', () => {
  const look = (...checks) => {
    const state = { started: 0, entries: [], checks: checks.map(([t, codes, unknown]) => ({ t, codes, unknown, active: {} })) };
    const { clean, unread, waiting } = otherModules({ ...state, modules: ['780', '784'] }, profile);
    const ids = (list) => list.map((m) => m.target);
    return [codeHistory(state, profile).map((m) => `${m.target}: ${m.codes}`), ids(clean), ids(unread), ids(waiting)];
  };
  assert.deepEqual(look([1, { 780: ['B1000'], 784: ['B1000'] }]), [['780: B1000'], [], [], []]);
  assert.deepEqual(look([1, { 780: [], 784: [] }]), [[], ['780'], [], []]);
  // Only the main address is read again after a clear: that is the newer answer.
  assert.deepEqual(look([1, { 780: ['B1000'], 784: ['B1000'] }], [2, { 780: [] }]), [['780: '], [], [], []]);
  // Nothing that only one of them tells may disappear.
  assert.deepEqual(look([1, { 780: [], 784: ['B1000'] }]), [['784: B1000'], ['780'], [], []]);
  assert.deepEqual(look([1, { 780: ['B1000'], 784: ['B1000'] }], [2, { 780: [], 784: ['B1000'] }]), [['780: ', '784: B1000'], [], [], []]);
  assert.deepEqual(look([1, { 780: [] }, ['784']]), [[], ['780'], ['784'], []]);
});

test('code history: a full scan made after an older check is the newer one', () => {
  const old = { t: '2026-01-01T00:00:00.000Z', codes: { '7C4': ['B1412'] }, active: { '7C4': null } };
  const entries = [{ t: Date.parse('2026-02-01'), target: '7C4', cmd: '13', lines: ['7CC 02 53 00'] }];
  const [ac] = codeHistory({ started: '2026-02-01T00:00:00.000Z', entries, checks: [old] }, profile);
  assert.deepEqual([ac.codes, String(ac.lines[0].state)], [[], 'Gone at the last check']);
});

test('code history: engine codes by kind; a permanent code alone has not come back', () => {
  const kinds = (stored, pending, permanent) => ({ stored, pending, permanent });
  const checks = [
    { t: 1, clear: '7DF', accepted: true, codes: { '7DF': ['P0171', 'P0442'] }, active: {}, kinds: kinds(['P0171'], ['P0442'], ['P0171']) },
    { t: 2, codes: { '7DF': ['P0171'] }, active: {}, kinds: kinds([], [], ['P0171']) },
  ];
  const state = { started: 0, entries: [], codes: kinds(['P0171'], [], []), checks };
  const look = () => { const [m] = codeHistory(state, profile); return [m.canClear, ...m.lines.map((l) => l.state.join('. '))]; };
  assert.deepEqual(look(), [false, 'Permanent: it cannot be cleared. The car removes it after its own tests have passed', 'Gone at the last check']);
  checks.push({ t: 3, codes: { '7DF': ['P0171', 'P0442'] }, active: {}, kinds: kinds([], ['P0442'], ['P0171']) });
  const [canClear, first, second] = look();
  assert.equal(canClear, true);
  assert.doesNotMatch(first, /CAME BACK/);
  assert.match(second, /CAME BACK.*Pending/);
});

test('code history: a code that returns after a confirmed clear is pointed out', () => {
  const checks = (accepted) => [
    { t: 1, clear: '7B0', accepted, codes: { '7B0': ['C1402', 'C1406'] }, active: { '7B0': null } },
    { t: 2, codes: { '7B0': [] }, active: { '7B0': null } },
    { t: 3, codes: { '7B0': ['C1406'] }, active: { '7B0': null } },
  ];
  const [abs] = codeHistory({ started: 0, entries: [], checks: checks(true) }, profile);
  assert.match(String(abs.lines[1].state[0]), /^CAME BACK after it was cleared/);
  assert.match(String(abs.lines[1].meaning), /^Front left wheel speed sensor/);
  assert.equal(String(abs.lines[0].state), 'Gone at the last check');
  assert.equal(abs.guides.length, 1);
  const [refused] = codeHistory({ started: 0, entries: [], checks: checks(false) }, profile);
  assert.doesNotMatch(String(refused.lines[1].state), /CAME BACK/);
});

test('the name of a car belongs to that car', () => {
  const store = createStore(fakeStorage());
  const name = { make: 'Scion', model: 'xB', year: '2009' };
  store.nameCar(name); // before its first scan
  store.sawCar('A', 'Toyota');
  assert.deepEqual([store.carName(), store.state.car], [name, name]);
  store.startOver();
  assert.deepEqual(store.carName(), name);
  store.use({ ...store.state, car: undefined, vin: 'removed' }); // a file about an unknown car
  assert.equal(store.carName(), null);
  store.startOver({ sameCar: false });
  store.sawCar('B', 'Toyota');
  assert.deepEqual([store.carName(), store.car.asked], [null, false]);
  const other = { make: 'Honda', model: 'Fit', year: '' };
  store.startOver({ sameCar: false });
  store.nameCar(other); // for the car that comes next
  store.sawCar('C', 'Honda');
  assert.deepEqual(store.carName(), other);
});

test('a new session for another car starts without the checks of the old one', () => {
  const store = createStore(fakeStorage());
  const old = store.state;
  old.checks.push({ codes: {} });
  store.startOver();
  assert.equal(store.state.checks.length, 1);
  assert.notEqual(store.state.id, old.id);
  store.startOver({ sameCar: false });
  assert.deepEqual(store.state.checks, []);
});

test('another car drops the remembered modules; the same car keeps them', () => {
  const store = createStore(fakeStorage({ 'obdurate-modules': '["7E0"]' }));
  store.sawCar('A', 'Toyota');
  store.sawCar('A', 'Toyota');
  assert.deepEqual(store.knownModules(), ['7E0']);
  store.sawCar('B', null);
  assert.equal(store.knownModules(), null);
});

test('codeHistory resolves moduleCodes, multi-meaning entries, and replacesGeneral flags', () => {
  const rich = {
    ...profile,
    moduleCodes: {
      'ABS / stability': { C1541: 'ABS meaning', C0205: 'Front left wheel speed sensor' },
      'Power steering': { C1541: ['EPS meaning A', 'EPS meaning B'] },
    },
  };
  const history = codeHistory({
    started: 0, entries: [], checks: [
      { t: 1, codes: { '7B0': ['C1541', 'C0205', 'C1405'], '7A1': ['C1541'], '7DF': ['P0171'] }, active: {} },
    ],
  }, rich);
  const by = (target, code) => history.find((m) => m.target === target).lines.find((l) => l.code === code);
  assert.deepEqual([by('7B0', 'C1541').meaning, by('7B0', 'C1541').replacesGeneral], ['ABS meaning', true]);
  assert.deepEqual([by('7B0', 'C0205').meaning, by('7B0', 'C0205').replacesGeneral], ['Front left wheel speed sensor', true]);
  assert.deepEqual([by('7A1', 'C1541').meaning, by('7A1', 'C1541').meanings, by('7A1', 'C1541').replacesGeneral], [
    ['EPS meaning A', 'EPS meaning B'], ['EPS meaning A', 'EPS meaning B'], true,
  ]);
  assert.equal(by('7B0', 'C1405').replacesGeneral, false);
  assert.match(String(by('7DF', 'P0171').meaning), /^System too lean/);
  assert.equal(by('7DF', 'P0171').replacesGeneral, false);
});

test('showCodes renders multiple meanings and suppresses OBDex for make-overridden codes', () => {
  const makeNode = (tag) => {
    const node = {
      tag, textContent: '', className: '', dataset: {}, children: [],
      appendChild(child) { this.children.push(child); return child; },
      append(...items) { this.children.push(...items); },
      addEventListener() {},
      querySelectorAll() { return []; },
      insertRow() { return { insertCell() { return makeNode('td'); } }; },
    };
    return node;
  };
  const table = {
    textContent: '', rows: [],
    querySelectorAll() { return []; },
    insertRow() { const cell = makeNode('td'); this.rows.push(cell); return { insertCell: () => cell }; },
  };
  const findAll = (node, pred, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (pred(node)) out.push(node);
    for (const child of node.children || []) findAll(child, pred, out);
    return out;
  };
  const allText = (node) => (typeof node === 'string' ? node
    : [node.textContent || '', ...(node.children || []).map(allText)].join(' '));
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: makeNode };
  try {
    const history = [
      {
        target: '7B0', name: 'ABS / stability', t: 1, codes: ['C0205', 'C1541'],
        lines: [
          { code: 'C0205', meaning: 'Front left wheel speed sensor', meanings: ['Front left wheel speed sensor'], replacesGeneral: true, state: ['Stored'], short: null, bad: false },
          { code: 'C1541', meaning: ['Meaning A', 'Meaning B'], meanings: ['Meaning A', 'Meaning B'], replacesGeneral: true, state: ['Stored'], short: null, bad: false },
        ],
        guides: [], canClear: false,
      },
      {
        target: '7DF', name: 'Engine (standard codes)', t: 1, codes: ['P0171'],
        lines: [{ code: 'P0171', meaning: null, meanings: [], replacesGeneral: false, state: ['Stored'], short: null, bad: false }],
        guides: [], canClear: false,
      },
    ];
    const explain = (code) => (code === 'C0205' ? { title: 'Stop Lamp Switch Circuit', causes: [{ rating: 'high', text: 'Bad switch' }] }
      : code === 'P0171' ? { title: 'System too lean', causes: [{ rating: 'high', text: 'Vacuum leak' }] } : null);
    showCodes(table, history, { clean: [], unread: [], waiting: [], bodySkipped: false }, {
      car: { make: 'Toyota', model: '', year: '' }, disabled: false, onClear() {}, onGuide() {}, inside() {}, explain, details: async () => null,
    });
    const text = table.rows.map(allText).join('\n');
    assert.match(text, /Front left wheel speed sensor/);
    assert.doesNotMatch(text, /Stop Lamp Switch Circuit/);
    assert.match(text, /Depending on the model, this code can mean:/);
    assert.match(text, /Meaning A.*Meaning B/);
    assert.match(text, /System too lean/);
    const lists = table.rows.flatMap((r) => findAll(r, (n) => n.tag === 'ul' && n.className === 'meanings'));
    assert.equal(lists.length, 1);
    assert.deepEqual(lists[0].children.map((li) => li.textContent), ['Meaning A', 'Meaning B']);
    const explains = table.rows.flatMap((r) => findAll(r, (n) => n.className === 'explain'));
    assert.equal(explains.length, 1);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('showCodes marks inEnglish meanings with lang=en and skips translation', () => {
  const makeNode = (tag) => ({
    tag, textContent: '', className: '', dataset: {}, children: [],
    appendChild(child) { this.children.push(child); return child; },
    append(...items) { this.children.push(...items); },
    addEventListener() {},
    querySelectorAll() { return []; },
    insertRow() { return { insertCell() { return makeNode('td'); } }; },
  });
  const table = {
    textContent: '', rows: [],
    querySelectorAll() { return []; },
    insertRow() { const cell = makeNode('td'); this.rows.push(cell); return { insertCell: () => cell }; },
  };
  const findAll = (node, pred, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (pred(node)) out.push(node);
    for (const child of node.children || []) findAll(child, pred, out);
    return out;
  };
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: makeNode };
  try {
    use('fr', {
      'Depending on the model, this code can mean:': 'Selon le modèle, ce code peut signifier :',
      'Single English text': 'NE DOIT PAS TRADUIRE',
      'Multi A': 'NE DOIT PAS TRADUIRE A',
    });
    const history = [{
      target: '7A1', name: 'Power steering', t: 1, codes: ['C1541', 'C1544'],
      lines: [
        { code: 'C1541', meaning: 'Single English text', meanings: ['Single English text'], replacesGeneral: true, inEnglish: true, state: ['Stored'], short: null, bad: false },
        { code: 'C1544', meaning: ['Multi A', 'Multi B'], meanings: ['Multi A', 'Multi B'], replacesGeneral: true, inEnglish: true, state: ['Stored'], short: null, bad: false },
      ],
      guides: [], canClear: false,
    }];
    showCodes(table, history, { clean: [], unread: [], waiting: [], bodySkipped: false }, {
      car: { make: 'Toyota', model: '', year: '' }, disabled: false, onClear() {}, onGuide() {}, inside() {}, explain: () => null, details: async () => null,
    });
    const single = table.rows.flatMap((r) => findAll(r, (n) => n.tag === 'div' && n.textContent === 'Single English text'));
    assert.equal(single.length, 1);
    assert.equal(single[0].lang, 'en');
    const intro = table.rows.flatMap((r) => findAll(r, (n) => n.tag === 'div' && n.textContent === 'Selon le modèle, ce code peut signifier :'));
    assert.equal(intro.length, 1);
    const list = table.rows.flatMap((r) => findAll(r, (n) => n.tag === 'ul' && n.className === 'meanings'));
    assert.equal(list.length, 1);
    assert.equal(list[0].lang, 'en');
    assert.deepEqual(list[0].children.map((li) => li.textContent), ['Multi A', 'Multi B']);
  } finally {
    use('en');
    globalThis.document = previousDocument;
  }
});
