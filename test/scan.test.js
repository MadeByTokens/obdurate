import { describe, test } from 'node:test';
import assert from 'node:assert';
import { carFile, json } from './texts.js';
import { ObdLink, isReadOnly } from '../obd-ble.js';
import { Scanner } from '../scan.js';
import { parseMessages, parseCodes, moduleCodes } from '../messages.js';
import { clearCodes, waitBefore } from '../clear.js';
import { watchValues, recordValues } from '../live.js';
import { createGarage } from '../cars.js';
import { createFake } from '../demo-car.js';
const garage = createGarage(carFile('common'), json('cars/index.json'),
  Object.fromEntries(Object.keys(json('cars/index.json')).map((name) => [name, carFile(name)])));
const profile = garage.get('Toyota');

// Without the countdown, which has its own tests.
const clearNow = (s, target) => clearCodes(s, target, { clearWait: 0 });
const newState = () => ({ entries: [], live: [], events: [], checks: [] });
async function connect(fake) {
  Object.defineProperty(globalThis.navigator, 'bluetooth', { value: fake.bluetooth, configurable: true });
  const link = new ObdLink();
  await link.connect();
  await link.discover();
  assert.ok(await link.openChannel());
  return link;
}
async function start(fake, state, options) {
  const scanner = new Scanner(await connect(fake), state, { profile, ...options });
  await scanner.setup();
  return scanner;
}

// Several tests wait for real timeouts, so they run side by side.
describe('scanner', { concurrency: true }, () => {
  test('only read-only commands pass', () => {
    for (const c of ['04', '14FF00', '14FFFFFF', '140000', '2E0101', '3101FF00', '1003', '1101', '2701', '3E00', '30', '3B01', '0801',
      'ATPP2CSV81', 'ATZ', 'ATSH123', 'STSBR9600', 'VTI', '', '01\r04']) {
      assert.equal(isReadOnly(c), false, c);
    }
    for (const c of ['0100', '010C1', '03', '1902FF', '2101', '22F190', 'ATSH750', 'ATCEA', 'ATCEA40']) {
      assert.equal(isReadOnly(c), true, c);
    }
  });

  test('link refuses to send a clear-codes command', async () => {
    const fake = createFake();
    const link = await connect(fake);
    await assert.rejects(link.send('04'), /Blocked/);
    assert.deepEqual(fake.car.sent, []);
  });

  test('nothing on a link gives access to the adapter, except send and sendClear', async () => {
    const link = await connect(createFake());
    // A new name here must not be able to send a command that is not on the list.
    assert.deepEqual(Object.getOwnPropertyNames(ObdLink.prototype).sort(), ['connect', 'constructor', 'disconnect', 'discover', 'fail',
      'isConnected', 'isOpen', 'openChannel', 'probeChannel', 'receive', 'reconnect', 'resync', 'send', 'sendClear']);
    assert.deepEqual(Object.keys(link).sort(), ['bluetooth', 'buffer', 'log', 'onDisconnect', 'onValue', 'pending']);
    assert.equal(link.isOpen, true);
    assert.equal(await link.discover(), undefined);
    link.disconnect();
    assert.equal(link.isOpen, false);
  });

  test('sendClear sends one of the three requests, whatever it is given', async () => {
    const fake = createFake();
    const link = await connect(fake);
    for (const options of [undefined, { isNew: true }, { standard: true }, { standard: '2E1234', command: '2E1234' }]) {
      await link.sendClear(options).catch(() => {});
    }
    assert.deepEqual(fake.car.sent, ['14', '14FFFFFF', '04', '04']);
  });

  test('multi-frame messages are joined, also when two modules interleave', () => {
    const m = parseMessages(['7E8 10 0A 49 02 01 41 42 43', '7E9 03 7F 09 11', '7E8 21 44 45 46 47 00 00 00', 'NO DATA']);
    assert.deepEqual(m.find((x) => x.id === '7E8').data, [0x49, 2, 1, 65, 66, 67, 68, 69, 70, 71]);
    assert.equal(m.length, 2);
    assert.deepEqual(parseMessages(['758 40 02 61 00'], true), [{ id: '758', data: [0x61, 0] }]);
  });

  test('trouble codes', () => {
    assert.deepEqual(parseCodes([{ id: '7E8', data: [0x43, 2, 0x01, 0x71, 0xc1, 0x00] }]), ['P0171', 'U0100']);
  });

  test('full scan finds codes, VIN and every module, and sends only reads', async () => {
    const fake = createFake();
    const state = newState();
    await (await start(fake, state)).full();
    assert.deepEqual(state.codes.stored, ['P0171']);
    assert.deepEqual(state.modules, ['7B0', '7C4', '7E0', '750/40']);
    const vin = parseMessages(state.entries.find((e) => e.cmd === '0902').lines)[0].data.slice(3);
    assert.equal(String.fromCharCode(...vin), 'JTTESTVIN00000000');
    assert.equal(state.entries.filter((e) => e.target === '750/40' && e.cmd.startsWith('21')).length, 256);
    const body = state.entries.find((e) => e.target === '750/40' && e.cmd === '2101');
    assert.equal(parseMessages(body.lines, true)[0].data.length, 22);
    assert.ok(state.finished);
    assert.ok(fake.car.sent.every(isReadOnly));
    console.log(`commands sent: ${fake.car.sent.length}, file: ${JSON.stringify(state).length} bytes`);
  });

  test('a dropped connection keeps the data, and continuing does not repeat it', async () => {
    const fake = createFake();
    const state = newState();
    fake.car.dropAfter = 300;
    const first = await start(fake, state);
    await assert.rejects(first.full(), /disconnected/);
    const good = state.entries.filter((e) => !e.error).length;
    assert.ok(good > 50);
    await (await start(fake, state)).full();
    const keys = state.entries.filter((e) => !e.error).map((e) => `${e.target} ${e.cmd}`);
    assert.equal(new Set(keys).size, keys.length);
    assert.deepEqual(state.modules, ['7B0', '7C4', '7E0', '750/40']);
  });

  test('ignition switched off: false "no data" answers are dropped', async () => {
    const fake = createFake();
    const state = newState();
    const s = await start(fake, state);
    await s.standard();
    const kept = state.entries.length;
    fake.car.on = false;
    await assert.rejects(s.discover(), /ignition/);
    assert.equal(state.entries.length, kept);
  });

  test('one unanswered command does not end the scan', async () => {
    const fake = createFake();
    const state = newState();
    const s = await start(fake, state);
    fake.car.hang = '0902';
    await s.standard();
    assert.equal(state.entries.filter((e) => e.error).length, 1);
    assert.ok(state.pids.includes('0C'));
  });

  test('unknown Bluetooth IDs can be probed', async () => {
    const fake = createFake({ service: 'abcd', notify: 'aaa1', write: 'aaa2' });
    Object.defineProperty(globalThis.navigator, 'bluetooth', { value: fake.bluetooth, configurable: true });
    const link = new ObdLink();
    await link.connect();
    await link.discover();
    assert.equal(await link.openChannel(), null);
    assert.equal(await link.probeChannel(), true);
    assert.deepEqual(await link.send('ATRV'), ['12.4V']);
  });

  test('live recording, with and without reply counts', async () => {
    for (const noCount of [false, true]) {
      const fake = createFake();
      fake.car.noCount = noCount;
      const state = newState();
      const s = await start(fake, state);
      let n = 0;
      await recordValues(s, () => { if (++n === 60) s.stop(); });
      assert.equal(state.live.length, 60);
      assert.equal(state.live.find((x) => x[1] === '05')[2], '1AF8');
      assert.equal(state.live.find((x) => x[1] === '7B0 21BE')[2], '00000000');
    }
  });

  test('recording survives a lost connection and an engine start', async () => {
    const fake = createFake();
    const state = newState();
    let lost = false;
    const s = await start(fake, state, { onProgress: (name) => { lost ||= /Connection lost/.test(name); } });
    let n = 0;
    await recordValues(s, () => {
      n += 1;
      if (n === 20) fake.device.gatt.disconnect();
      if (n === 40) { fake.car.on = false; setTimeout(() => { fake.car.on = true; }, 4000); }
      if (n === 80) s.stop();
    }, { pause: 50 });
    assert.equal(state.live.length, 80);
    assert.ok(lost);
  });

  test('recording gives up when the car stays off', async () => {
    const fake = createFake();
    const s = await start(fake, newState());
    let n = 0;
    await assert.rejects(recordValues(s, () => { if (++n === 5) fake.car.on = false; }, { pause: 10, giveUp: 1000 }), /stopped and saved/);
  });

  test('a module that only knows the newer way to list codes is read, and cleared in the newer way', async () => {
    const fake = createFake();
    fake.car.refuseCodes = true;
    fake.car.replies = { '7C4 19020D': [0x94, 0x12, 0x11, 0x2f, 0x94, 0x21, 0x11, 0x28] };
    const s = await start(fake, newState(), { warn: () => true });
    const check = await s.checkCodes(['7C4']);
    assert.deepEqual([check.codes['7C4'], check.active['7C4'], check.unknown], [['B1412', 'B1421'], ['B1412'], []]);
    const result = await clearNow(s, '7C4');
    assert.deepEqual([result.accepted, result.before, result.after], [true, ['B1412', 'B1421'], []]);
    assert.deepEqual(fake.car.sent.filter((c) => !isReadOnly(c)), ['14FFFFFF']);
  });

  describe('a car with long addresses', () => {
    const honda = garage.get('Honda');
    const longCar = () => {
      const fake = createFake();
      Object.assign(fake.car, { vin: 'JHMTESTVN00000000', long: { DA28: [[0x44, 0x01, 0x11, 0x2f], [0x44, 0x02, 0x11, 0x28], [0x44, 0x03, 0x11, 0x50]], DA60: [] },
        replies: { 'DA10 222663': [...Array(34).fill(0), 0, 2, ...Array(18).fill(0xff)] } });
      return fake;
    };

    test('modules and codes are found, and codes never tested do not count', async () => {
      const fake = longCar();
      const s = await start(fake, newState(), { profile: honda });
      const check = await s.checkCodes(null);
      assert.deepEqual(check.codes, { '7DF': ['P0171'], DA10: [], DA28: ['C0401', 'C0402'], DA60: [] });
      assert.deepEqual(check.active.DA28, ['C0401']);
      assert.equal(await s.vin(), 'JHMTESTVN00000000');
      assert.equal(garage.forVin(await s.vin()), honda);
      assert.ok(fake.car.sent.every(isReadOnly));
    });

    test('codes are cleared in the newer way, in one module only, and a present fault comes back', async () => {
      const fake = longCar();
      const s = await start(fake, newState(), { profile: honda, warn: () => true });
      await assert.rejects(clearNow(s, '7B0'), /not in the connected car/);
      const result = await clearNow(s, 'DA28');
      assert.deepEqual([result.accepted, result.before, result.after], [true, ['C0401', 'C0402'], ['C0401']]);
      const at = fake.car.sent.indexOf('14FFFFFF');
      assert.equal(fake.car.sent.slice(0, at).filter((c) => c.startsWith('ATSH')).at(-1), 'ATSHDA28F1');
      assert.deepEqual(fake.car.sent.filter((c) => !isReadOnly(c)), ['14FFFFFF']);
      assert.deepEqual((await clearNow(s, '7DF')).after, []);
    });

    test('a full scan keeps the codes, and live values come from the engine', async () => {
      const fake = longCar();
      const state = newState();
      const s = await start(fake, state, { profile: honda });
      await s.full(['DA10', 'DA28']);
      assert.ok(state.finished);
      assert.deepEqual(moduleCodes(state.entries).DA28.codes, ['C0401', 'C0402']);
      let n = 0;
      await recordValues(s, (key) => { if (key === 'DA10 222663' && ++n === 2) s.stop(); });
      assert.ok(state.live.some((x) => x[1] === '0C'));
      assert.deepEqual(honda.decode('DA10 222663', state.live.find((x) => x[1] === 'DA10 222663')[2].match(/../g).map((b) => parseInt(b, 16))).map((v) => [v.name, v.value]), [['Misfire count, cylinder 1', 2]]);
    });

    test('a module of another kind of car is not asked', async () => {
      const fake = longCar();
      const s = await start(fake, newState(), { profile });
      const n = fake.car.sent.length;
      assert.equal(await s.read('wheel.fault.FL'), null);
      assert.equal(fake.car.sent.length, n);
    });
  });

  test('a scanner without a car profile is refused', () => {
    assert.throws(() => new Scanner({}, newState()), /car profile/);
  });

  test('status: warnings, missing answers and changes', async () => {
    const fake = createFake();
    fake.car.abs = { '211D': [0x60], '211F': [0x40], '21BE': [0x40, 0, 0, 0] };
    const state = newState();
    const s = await start(fake, state);
    const rows = {};
    let n = 0;
    await watchValues(s, (r) => {
      (rows[r.name] ||= []).push(r);
      if (++n === 40) fake.car.abs['21BE'] = [0, 0, 0, 0];
      if (n === 80) s.stop();
    });
    const first = (name) => [rows[name][0].text, rows[name][0].alert];
    assert.deepEqual(first('Brake fluid switch'), ['LOW', true]);
    assert.deepEqual(first('Parking brake'), ['Applied', false]);
    assert.deepEqual(first('Front left wheel sensor'), ['CIRCUIT FAULT', true]);
    assert.deepEqual(first('Front right wheel sensor'), ['No fault reported', false]);
    assert.deepEqual(first('ABS warning light'), [null, false]);
    assert.deepEqual(first('Battery at the plug'), ['12.4 V', false]);
    assert.equal(rows['Front left wheel sensor'].at(-1).alert, false);
    assert.deepEqual(state.live.filter((x) => x[1] === '7B0 21BE').map((x) => x[2]), ['40000000', '00000000']);
    assert.ok(!rows.Car);
    assert.ok(fake.car.sent.every(isReadOnly));
  });

  test('status: a value the car does not have is not shown, and soon not asked for', async () => {
    const fake = createFake();
    fake.car.replies = { '7C0 2113': [0x7d], '7E0 2145': [1, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0] }; // the second takes two frames
    const s = await start(fake, newState());
    const rows = {};
    let rounds = 0;
    await watchValues(s, ({ name, text }) => { rows[name] = text; if (name === 'Battery at the plug' && ++rounds === 6) s.stop(); });
    assert.equal(rows['12 V battery, at the instrument panel'], '12.5 V');
    assert.ok(!Object.keys(rows).some((name) => /Hybrid|cylinder 5/.test(name)));
    assert.equal(rows['Misfire count, cylinder 3'], '3');
    assert.equal(fake.car.sent.filter((c) => c.startsWith('221819')).length, 2);
  });

  test('recording keeps replies that take more than one frame', async () => {
    const fake = createFake();
    fake.car.replies = { '7E0 2145': [1, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0] };
    const state = newState();
    const s = await start(fake, state);
    let n = 0;
    await recordValues(s, (key) => { if (key === '7E0 2145' && ++n === 2) s.stop(); });
    assert.equal(state.live.find((x) => x[1] === '7E0 2145')[2], '0100000000030000000000');
  });

  test('status: a lost connection blanks every value, and it recovers', async () => {
    const fake = createFake();
    fake.car.vin = '1FTESTVIN00000000';
    const s = await start(fake, newState());
    const texts = [];
    let n = 0;
    await watchValues(s, ({ name, text }) => {
      n += 1;
      if (name === 'Parking brake' || name === 'Car') texts.push(text);
      if (n === 30) fake.device.gatt.disconnect();
      if (name === 'Parking brake' && texts.includes(null) && text === 'Released') s.stop();
    }, { pause: 50 });
    assert.match(String(texts[0]), /not look like a Toyota/);
    assert.ok(texts.includes(null));
    assert.equal(texts.at(-1), 'Released');
  });

  test('one value: read once, or watched until it changes', async () => {
    const fake = createFake();
    fake.car.abs = { '21BE': [0x80, 0, 0, 0] };
    const s = await start(fake, newState());
    assert.equal((await s.read('wheel.fault.FR')).text, 'CIRCUIT FAULT');
    assert.equal((await s.read('wheel.fault.FL')).value, false);
    assert.equal(await s.read('light.abs'), null);
    const seen = [];
    let n = 0;
    await watchValues(s, (r) => {
      seen.push(`${r.name}: ${r.text}`);
      if (++n === 5) fake.car.abs['21BE'] = [0, 0, 0, 0];
      if (n === 12) s.stop();
    }, { id: 'wheel.fault.FR' });
    assert.deepEqual([...new Set(seen)], ['Front right wheel sensor: CIRCUIT FAULT', 'Front right wheel sensor: No fault reported']);
  });

  test('a make without a file: general values only, and a warning before clearing', async () => {
    const fake = createFake();
    const rows = [];
    const s = await start(fake, newState(), { profile: garage.forVin('1FTESTVIN00000000'), warn: (p) => { rows.push(...p); return false; } });
    await assert.rejects(clearNow(s, '7C4'), /Nothing was cleared/);
    assert.match(String(rows[0]), /does not know this make/);
    let n = 0;
    await watchValues(s, (r) => { rows.push(r.name); if (++n === 4) s.stop(); });
    assert.deepEqual([...new Set(rows.slice(1))], ['Car', 'Battery at the plug']);
    assert.ok(fake.car.sent.every(isReadOnly));
  });

  test('airbag codes: past and active are told apart, and the wait can be stopped', async () => {
    const fake = createFake();
    fake.car.codes['780'] = [0x90, 0x00];
    fake.car.past['780'] = true;
    const s = await start(fake, newState());
    const check = await s.checkCodes(['780', '7C4']);
    assert.deepEqual(check.codes['780'], ['B1000']);
    assert.deepEqual(check.active, { '7DF': null, '780': [], '7C4': null });
    assert.deepEqual((await clearCodes(s, '780', { clearWait: 100 })).after, []);
    setTimeout(() => s.stop(), 100);
    await assert.rejects(clearCodes(s, '780'), /Stopped/);
  });

  test('modules that list their items are asked only for those', async () => {
    const fake = createFake();
    const state = newState();
    await (await start(fake, state)).module('7E0', 'Engine');
    const asked = state.entries.filter((e) => e.cmd.startsWith('21')).map((e) => e.cmd);
    assert.ok(asked.includes('2101') && asked.includes('21E1'));
    assert.equal(asked.length, 10); // 8 lists + 2 items
  });

  test('clearing: saved first, only that module, verified', async () => {
    const fake = createFake();
    const state = newState();
    const s = await start(fake, state);
    const result = await clearNow(s, '7C4');
    assert.deepEqual(result, { accepted: true, before: ['B1412', 'B1421'], after: [], active: null });
    assert.deepEqual(state.checks[0].codes['7C4'], ['B1412', 'B1421']);
    assert.deepEqual(fake.car.sent.filter((c) => !isReadOnly(c)), ['14']);
    assert.deepEqual((await s.checkCodes(['7C4'])).codes, { '7DF': ['P0171'], '7C4': [] });
  });

  test('standard engine codes: kinds are told apart, and clearing uses 04 after a warning', async () => {
    const fake = createFake();
    fake.car.engine = { '03': [0x01, 0x71], '07': [0x04, 0x42], '0A': [0x01, 0x71] };
    const state = newState();
    const told = [];
    const s = await start(fake, state, { warn: (problems) => { told.push(...problems.map(String)); return true; } });
    assert.deepEqual((await s.checkCodes([])).kinds, { stored: ['P0171'], pending: ['P0442'], permanent: ['P0171'] });
    const result = await clearNow(s, '7DF');
    assert.deepEqual(result, { accepted: true, before: ['P0171', 'P0442'], after: [], active: null, permanent: ['P0171'] });
    assert.equal(told.length, 2);
    assert.match(told.join(' '), /emissions self-tests.*freeze frame/);
    assert.deepEqual(fake.car.sent.filter((c) => !isReadOnly(c)), ['04']);
    assert.equal(state.checks.length, 3);
    await clearNow(s, '7DF');
    assert.match(told.at(-1), /no codes now/);
  });

  test('standard engine codes: without a yes nothing is sent, and a refusal is not a clear', async () => {
    const fake = createFake();
    await assert.rejects(clearNow(await start(fake, newState()), '7DF'), /Nothing was cleared/);
    assert.ok(fake.car.sent.every(isReadOnly));
    fake.car.refuseClear = true;
    const result = await clearNow(await start(fake, newState(), { warn: () => true }), '7DF');
    assert.deepEqual([result.accepted, result.after], [false, ['P0171']]);
  });

  test('clearing an active fault reports that it came back', async () => {
    const fake = createFake();
    fake.car.active = true;
    const result = await clearNow(await start(fake, newState()), '7C4');
    assert.equal(result.accepted, true);
    assert.deepEqual(result.after, ['B1412', 'B1421']);
  });

  test('warnings: the user is told, and can go on', async () => {
    const fake = createFake();
    const state = newState();
    const told = [];
    const s = await start(fake, state, { warn: (problems) => { told.push(problems); return true; } });
    fake.car.moving = true;
    fake.car.vin = '1FTESTVIN00000000';
    assert.deepEqual((await clearNow(s, '7C4')).after, []);
    assert.equal(told.length, 1);
    assert.match(told[0].join(' '), /car is moving.*engine is running.*not look like a Toyota/);
    assert.deepEqual(state.checks[0].warnings, told[0].map(String));
  });

  test('a parked Toyota with the engine off gives no warning', async () => {
    const fake = createFake();
    const s = await start(fake, newState(), { warn: () => assert.fail('warned') });
    assert.deepEqual((await clearNow(s, '7C4')).after, []);
  });

  test('the wait can be skipped, and a module without codes cleared, after a warning', async () => {
    const fake = createFake();
    fake.car.codes['780'] = [];
    const told = [];
    const s = await start(fake, newState(), { warn: (problems) => { told.push(...problems); return true; } });
    setTimeout(() => s.skip(), 100);
    assert.equal((await clearCodes(s, '780')).accepted, true);
    assert.equal(told.length, 2);
    assert.match(told.join(' '), /wait was skipped. Toyota requires 60 seconds.*no codes now/);
  });

  test('every module gets a countdown with its reason, and nothing is cleared before it ends', async () => {
    const fake = createFake();
    const seen = [];
    const told = [];
    const s = await start(fake, newState(), { warn: (problems) => { told.push(...problems.map(String)); return true; } });
    s.progress = (label) => { if (s.waiting) seen.push({ ...s.waiting, label: String(label), sent: fake.car.sent.includes('14') }); };
    setTimeout(() => s.skip(), 300);
    await clearCodes(s, '7C4');
    assert.deepEqual([seen[0].seconds, seen[0].sent, s.waiting], [60, false, null]);
    assert.match(String(seen[0].why), /our own precaution/);
    assert.match(told.join(' '), /wait was skipped. If the ignition was turned on a moment ago/);
    assert.deepEqual(waitBefore(profile, '780'), { ms: 60000, required: true });
    assert.deepEqual(waitBefore(profile, '7DF'), { ms: 60000, required: false });
  });

  test('a stop while the codes are read once more, just before the clear, still wins', async () => {
    const fake = createFake();
    const state = newState();
    const s = await start(fake, state);
    const { select } = s;
    let reads = 0;
    s.select = async function (target) {
      await select.call(this, target);
      if (target === '7C4' && ++reads) this.stop(); // the question is already on its way
    };
    await assert.rejects(clearNow(s, '7C4'), /Stopped|Nothing was cleared/);
    const late = await start(fake, state);
    const readCodes = late.readCodes.bind(late);
    late.readCodes = async (list) => { const check = await readCodes(list); late.stop(); return check; };
    await assert.rejects(clearNow(late, '7C4'), /Nothing was cleared/);
    assert.ok(reads > 0 && fake.car.sent.every(isReadOnly));
    assert.ok(state.checks.every((c) => !c.clear));
  });

  test('driving off during the airbag wait is noticed', async () => {
    const fake = createFake();
    fake.car.codes['780'] = [0x90, 0x00];
    const s = await start(fake, newState());
    setTimeout(() => { fake.car.moving = true; }, 200);
    await assert.rejects(clearCodes(s, '780', { clearWait: 500 }), /Nothing was cleared/);
    assert.ok(fake.car.sent.every(isReadOnly));
  });

  test('a full scan while moving asks first, and driving off shows a message', async () => {
    const fake = createFake();
    fake.car.moving = true;
    await assert.rejects((await start(fake, newState())).full([]), /Scan not started/);
    fake.car.moving = false;
    const notices = [];
    const s = await start(fake, newState(), { onNotice: (text) => { notices.push(text); fake.car.moving = true; } });
    await s.full(['7E0', '7B0']);
    assert.equal(notices[0], '');
    assert.match(String(notices[1]), /car is moving/);
  });

  test('by default nothing is cleared while moving or engine running', async () => {
    const fake = createFake();
    const s = await start(fake, newState());
    fake.car.moving = true;
    await assert.rejects(clearNow(s, '7C4'), /Nothing was cleared/);
    await assert.rejects(clearNow(s, '7DF'), /Nothing was cleared/);
    await assert.rejects(clearNow(s, '7FFF'), /Pick one module/);
    await assert.rejects(clearNow(s, '784'), /Clear module 780/);
    await assert.rejects(s.link.send('14'), /Blocked/);
    assert.ok(fake.car.sent.every(isReadOnly));
  });

  test('a known module list skips the search', async () => {
    const fake = createFake();
    const state = newState();
    await (await start(fake, state)).full(['7E0', '7B0']);
    assert.ok(state.finished);
    assert.ok(!fake.car.sent.includes('ATSH700'));
  });

  test('a cut-off speed reply does not count as standing still', async () => {
    assert.deepEqual(parseMessages(['7E8 03 41 0D']), []);
    const fake = createFake();
    const s = await start(fake, newState());
    fake.car.cutSpeed = true;
    await assert.rejects(clearNow(s, '7C4'), /Nothing was cleared/);
    assert.ok(fake.car.sent.every(isReadOnly));
  });

  test('a module that refuses to list codes is unknown, not free of codes', async () => {
    const fake = createFake();
    const s = await start(fake, newState());
    fake.car.refuseCodes = true;
    const check = await s.checkCodes(['7C4']);
    assert.deepEqual(check.unknown, ['7C4']);
    assert.ok(!('7C4' in check.codes));
    await assert.rejects(clearNow(s, '7C4'), /Nothing was cleared/);
    assert.ok(fake.car.sent.every(isReadOnly));
  });

  test('a clear is not confirmed when the codes cannot be read again', async () => {
    const fake = createFake();
    fake.car.refuseAfterClear = true;
    const result = await clearNow(await start(fake, newState()), '7C4');
    assert.equal(result.after, undefined);
  });
});
