// What is kept on the phone between visits. No page access here.
import { newSession, upgrade, isSession } from '../session.js';
import { vinOf } from '../messages.js';

const SCAN = 'obdurate-scan';
const MODULES = 'obdurate-modules';
const CAR = 'obdurate-car';
const LANGUAGE = 'obdurate-language';


function createStore(storage) {
  const read = (key) => { try { return JSON.parse(storage.getItem(key)); } catch (e) { return null; } };
  // false when the phone's storage is full.
  const write = (key, value) => { try { storage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } };
  // It may be from an older version. A damaged one is put aside, so that the page still opens.
  const saved = () => {
    const state = read(SCAN);
    if (state && isSession(state)) return upgrade(state);
    if (state) write(`${SCAN}-damaged`, state);
    return newSession();
  };
  const store = {
    state: saved(),

    save: () => write(SCAN, store.state),

    // The modules a car has do not change, so later scans can skip the search.
    knownModules: () => store.state.modules || read(MODULES),
    rememberModules() {
      const { finished, modules } = store.state;
      if (finished && modules) write(MODULES, modules);
    },

    // The make chosen by the user ('' = automatic, 'other' = none of the list), and the
    // car seen last. Another car has other modules, so the remembered ones are dropped.
    car: { choice: '', vin: null, maker: null, ...read(CAR) },
    choose(choice) { store.car.choice = choice; write(CAR, store.car); },
    sawCar(vin, maker) {
      if (store.car.vin && store.car.vin !== vin) {
        write(MODULES, null);
        // A name given since the last visit to a car is for this one.
        if (!store.car.isNewName) Object.assign(store.car, { name: null, asked: false });
      }
      Object.assign(store.car, { vin, maker, isNewName: false });
      if (store.car.name) store.state.car ||= store.car.name;
      write(CAR, store.car);
    },

    // What the user calls the car of this session: { make, model, year }, or null. An opened
    // file can be about another car than the one seen last.
    isOwnCar() {
      const vin = store.state.vin || vinOf(store.state.entries);
      return !vin || vin === store.car.vin;
    },
    carName: () => store.state.car || (store.isOwnCar() && store.car.name) || null,
    nameCar(given) {
      const name = Object.values(given).some(Boolean) ? given : null;
      if (store.isOwnCar()) {
        Object.assign(store.car, { name, asked: true, isNewName: true });
        write(CAR, store.car);
      }
      if (name) store.state.car = name; else delete store.state.car;
      store.save();
    },
    skipName() { store.car.asked = true; write(CAR, store.car); },

    // null until the user chooses one: then the phone's language counts.
    language: read(LANGUAGE),
    chooseLanguage(code) { store.language = code; write(LANGUAGE, code); },

    // Another session becomes the current one.
    use(state) {
      store.state = state;
      store.save();
    },

    // A new session. For the same car it keeps the history of code checks.
    startOver({ sameCar = true } = {}) {
      if (sameCar) store.rememberModules();
      store.use({ ...newSession(), checks: sameCar ? store.state.checks : [], ...(sameCar && store.state.car && { car: store.state.car }), ...(store.state.demo && { demo: true }) });
    },
  };
  return store;
}

export { createStore };
