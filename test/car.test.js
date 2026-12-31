// page/car.js without a browser: which car is this, and may the job go on?
import { describe, test } from 'node:test';
import assert from 'node:assert';
import { carFile, json } from './texts.js';
import { createStore } from '../page/store.js';
import { createCar } from '../page/car.js';
import { createClear } from '../page/clear.js';
import { createGarage } from '../cars.js';
import { createFake } from '../demo-car.js';
const index = json('cars/index.json');

const TOYOTA = 'JTTESTVIN00000000';
const OTHER = 'JTTESTVIN00000001';

// A page that remembers what it was told, and answers every question with `answer`.
async function open({ answer = true, noFile = false, fake = createFake(), ...more } = {}) {
  const page = { fake, asked: [], told: [], notices: [], busy: [], ended: 0, started: 0, answer };
  const items = {};
  page.store = createStore({ getItem: (key) => (key in items ? items[key] : null), setItem(key, value) { items[key] = value; } });
  const garage = createGarage(carFile('common'), index, {}, async (name) => {
    if (noFile) throw new Error('offline');
    return json(`cars/${name}.json`);
  });
  page.car = createCar({
    bluetooth: fake.bluetooth, store: page.store, garage, log() {},
    ask: (paragraphs) => { page.asked.push(paragraphs.join('\n')); return page.answer; },
    status: (text) => page.told.push(text),
    notice: (text) => page.notices.push(text),
    startNew: async (options) => { page.started += 1; if (page.answer) page.store.startOver(options); return page.answer; },
    onBusy: (on) => page.busy.push(on), onProgress() {}, onSave() {}, onEnd: () => { page.ended += 1; },
    ...more,
  });
  await page.car.loadProfile();
  return page;
}
const clears = ({ fake }) => fake.car.sent.filter((c) => ['04', '14', '14FFFFFF'].includes(c));

describe('car', { concurrency: true }, () => {
  test('a job gets the car, the make follows from its VIN, and the page is told when it ends', async () => {
    const page = await open();
    assert.equal(page.car.profile.maker, null);
    let asking = null;
    assert.equal(await page.car.run(async (s) => { asking = [page.car.isAsking, s.profile.maker]; }), null);
    assert.deepEqual(asking, [true, 'Toyota']);
    assert.equal(page.car.profile.maker, 'Toyota');
    assert.equal(page.store.state.vin, TOYOTA);
    assert.deepEqual([page.busy, page.ended, page.car.isAsking, page.asked], [[true, false], 1, false, []]);
  });

  test('one job at a time, and a problem is told and does not block the next one', async () => {
    const page = await open();
    let second;
    const first = await page.car.run(async () => {
      second = await page.car.run(async () => assert.fail('two jobs at once'));
      throw new Error('broken');
    });
    assert.match(second, /still running/);
    assert.equal(first, 'broken');
    assert.equal(page.told.at(-1), 'broken');
    assert.equal(await page.car.run(async () => {}), null);
    assert.equal(page.ended, 2);
  });

  test('another car begins its own session, and codes chosen for the old one are not cleared', async () => {
    const page = await open();
    await page.car.run(async () => {});
    page.fake.car.vin = OTHER;
    const problem = await page.car.run(async () => assert.fail('must not run'), { changes: true });
    assert.match(problem, /not the car whose codes were shown/);
    assert.equal(page.started, 1);
    assert.match(page.notices.at(-1), /another car/);
    assert.equal(page.store.state.vin, OTHER);
    // The user can refuse the new session: then nothing is asked of that car.
    page.fake.car.vin = TOYOTA;
    page.answer = false;
    assert.equal(await page.car.run(async () => assert.fail('must not run')), 'Stopped.');
    assert.equal(page.store.state.vin, OTHER);
  });

  test('without a VIN the user is warned before a clear, and decides', async () => {
    const page = await open({ answer: false });
    page.fake.car.vin = '';
    let ran = 0;
    assert.equal(await page.car.run(async () => { ran += 1; }), null); // reading needs no question
    assert.deepEqual([ran, page.asked], [1, []]);
    assert.equal(await page.car.run(async () => { ran += 1; }, { changes: true }), 'Nothing was cleared.');
    assert.match(page.asked[0], /could not confirm that this is the car/);
    page.answer = true;
    assert.equal(await page.car.run(async () => { ran += 1; }, { changes: true }), null);
    assert.equal(ran, 2);
  });

  test('without the file of the make nothing is asked or cleared', async () => {
    const page = await open({ noFile: true });
    assert.match(await page.car.run(async () => assert.fail('must not run'), { changes: true }), /Could not load the car data \(offline\)/);
    assert.equal(page.busy.at(-1), false);
  });

  test('an unknown adapter is only tried after a yes', async () => {
    const ids = { service: 'abc0', notify: 'abc1', write: 'abc2' };
    const refused = await open({ answer: false, fake: createFake(ids) });
    assert.match(await refused.car.run(async () => {}), /No working serial channel/);
    assert.deepEqual(refused.fake.car.sent, []);
    assert.match(refused.asked[0], /unknown Bluetooth IDs/);
    const allowed = await open({ fake: createFake(ids) });
    assert.equal(await allowed.car.run(async () => {}), null);
  });

  test('no Bluetooth: the user is told', async () => {
    const page = await open({ bluetooth: undefined });
    assert.match(await page.car.run(async () => {}), /no Web Bluetooth/);
    assert.deepEqual([page.busy, page.ended], [[], 0]);
  });

  test('the screen stays on during a job only', async () => {
    const locks = [];
    const page = await open({ wakeLock: { request: async (kind) => { locks.push(kind); return { release: async () => locks.push('released') }; } } });
    await page.car.run(async () => { assert.deepEqual(locks, ['screen']); });
    assert.deepEqual(locks, ['screen', 'released']);
  });

  test('a clear is explained first; after a no the car is not even asked', async () => {
    const page = await open({ answer: false });
    const clear = createClear({ car: page.car, nameOf: (id) => `Module ${id}`, ask: (p) => { page.asked.push(p.join('\n')); return page.answer; }, status() {} });
    clear('7C4', ['B1412']);
    assert.match(page.asked[0], /Module 7C4\nB1412\n[^]*does not repair it[^]*at your own risk/);
    assert.deepEqual(page.fake.car.sent, []);
    page.answer = true;
    clear('7C4', ['B1412']);
    while (!page.ended) { page.car.skip(); await new Promise((r) => setTimeout(r, 20)); } // no 60 seconds in a test
    assert.deepEqual(clears(page), ['14']);
  });
});
