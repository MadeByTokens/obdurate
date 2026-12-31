// The conversation with the car: opens the adapter, finds out whether this is the car on the page,
// and runs one job at a time. No page access here: what the user sees and answers is passed in.
import { ObdLink, errorText } from '../obd-ble.js';
import { t, Failure } from '../lang.js';
import { Scanner } from '../scan.js';
import { vinOf } from '../messages.js';

const carDataProblem = (e) => new Failure('Could not load the car data ({error}). Check the internet connection and reload this page.', { error: errorText(e) });

// ask(paragraphs) returns the user's answer. startNew({ sameCar }) begins another
// session, and resolves to false if the user does not want that. onEnd() follows every job.
function createCar({ bluetooth, wakeLock = null, store, garage, ask, status, notice, log, startNew, onBusy, onProgress, onSave, onEnd }) {
  let profile = null; // what the app knows about this make (cars.js)
  let link = null;
  let scanner = null; // while a job asks the car
  let running = false;
  let lasting = ''; // a notice that stays when the job ends

  // Until the car itself is asked: the user's choice, the car seen last, or the saved scan.
  async function loadProfile() {
    const vin = vinOf(store.state.entries);
    const maker = store.car.choice || (store.state.vin === 'removed' ? store.state.maker : vin ? garage.makerOf(vin) : store.car.maker);
    await garage.prepare({ maker });
    profile = garage.get(maker);
  }

  async function open() {
    if (link && link.isOpen) return;
    link = new ObdLink({ bluetooth, onLog: log, onDisconnect: () => log('Disconnected') });
    status(t('Choose the adapter in the list…'));
    await link.connect();
    status(t('Reading Bluetooth services…'));
    await link.discover();
    let ok = await link.openChannel();
    if (ok) {
      try { await link.send('ATI'); } catch (e) { log(`Known channel failed: ${errorText(e)}`); ok = null; }
    }
    if (!ok && ask([t('This adapter uses unknown Bluetooth IDs. Try sending a version request to each of its channels to find the right one? A device that is not an OBD adapter may react in an unknown way.')])) {
      ok = await link.probeChannel();
    }
    if (!ok) throw new Failure('No working serial channel. Share the file so the IDs can be added.');
  }

  // Is this the car on the page? Resolves to 'same', 'other', or 'unknown' without a VIN.
  async function recognise(s) {
    const vin = await s.vin();
    // Without a VIN, keep the car seen last; clearing warns about this.
    const before = store.state.vin || vinOf(store.state.entries) || (store.state.checks.length ? store.car.vin : null);
    const isOther = !!before && vin !== before && (!!vin || before === 'removed');
    if (isOther) {
      // A session is about one car, so this one begins its own.
      if (!await startNew({ sameCar: false })) throw new Failure('Stopped.');
      s.use(store.state);
      onBusy(true);
      lasting = t('This is another car, or the opened file has no VIN. A new session was started; the other one is in the list.');
      notice(lasting);
    }
    const answer = isOther ? 'other' : before && vin === before ? 'same' : 'unknown';
    if (!vin) return answer;
    store.state.vin = vin;
    if (store.car.choice) { store.sawCar(vin, garage.makerOf(vin)); return answer; }
    try { await garage.prepare({ vin }); } catch (e) {
      // Without its file the app would miss what it knows about this make, such as the airbag's wait.
      throw carDataProblem(e);
    }
    profile = garage.forVin(vin);
    s.profile = profile;
    store.sawCar(vin, profile.maker);
    return answer;
  }

  // Resolves to null, or to the reason why the job stopped early.
  // changes: the job clears codes, which the user agreed to for the car on the page only.
  async function run(job, { changes = false } = {}) {
    const refuse = (reason) => { status(reason); return reason; };
    if (!bluetooth) return refuse(t('This browser has no Web Bluetooth. Open this page in WebBLE, or try the demo car.'));
    if (running) return refuse(t('Something else is still running. Tap Stop first.'));
    running = true;
    lasting = '';
    let problem = null;
    onBusy(true);
    let lock = null;
    try {
      await open();
      if (wakeLock) lock = await wakeLock.request('screen').catch(() => null);
      scanner = new Scanner(link, store.state, {
        profile,
        onNotice: (text) => notice(t(text)),
        warn: (problems) => ask([t('Please check first:'), ...problems.map((p) => `• ${t(p)}`), t('Continue anyway?')]),
        onSave,
        onProgress: (name, part) => onProgress(t(name), part, scanner.waiting && { ...scanner.waiting, why: t(scanner.waiting.why) }),
      });
      status(t('Asking the car…'));
      await scanner.setup();
      const car = await recognise(scanner);
      if (changes && car === 'unknown' && !ask([t('Please check first:'),
        t('The app could not confirm that this is the car whose codes are shown.'), t('Continue anyway?')])) throw new Failure('Nothing was cleared.');
      if (changes && car === 'other') throw new Failure('Nothing was cleared: this is not the car whose codes were shown. Tap Check codes to read this one.');
      await job(scanner);
    } catch (e) {
      log(`Stopped: ${errorText(e)}`);
      problem = t((e && e.said) || errorText(e));
      status(problem);
    } finally {
      scanner = null;
      running = false;
      notice(lasting);
      if (lock) lock.release().catch(() => {});
      onBusy(false);
      onEnd();
    }
    return problem;
  }

  return {
    get profile() { return profile; },
    get isAsking() { return !!scanner; },
    loadProfile,
    run,
    stop() { if (scanner) scanner.stop(); else if (link) link.disconnect(); },
    skip() { if (scanner) scanner.skip(); },
  };
}

export { createCar, carDataProblem };
