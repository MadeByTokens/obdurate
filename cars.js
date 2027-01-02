// Turns the data in cars/*.json into the car profile that the scanner and the page use.
// The format is described in cars/README.md. No page or Bluetooth access here.
// Recordings store engine values by their number only ("0C"), others as "module request".
const keyOf = (v) => (v.read.startsWith('01') ? v.read.slice(2) : `${v.module} ${v.read}`);
const own = (object, key) => (object && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : null);
const baseName = (name) => (name ? name.replace(/\s*[,(].*$/, '') || name : null);

function findModuleKey(raw, second, names) {
  for (const candidate of [raw, raw.toUpperCase()]) {
    if (own(second, candidate) || own(names, candidate)) return candidate;
  }
  if (!names) return null;
  const lower = raw.toLowerCase();
  const found = Object.entries(names).find(([, n]) => n.toLowerCase() === lower);
  return found ? found[0] : null;
}

// Resolves a module address or name to its canonical id, name, and base name.
function canonicalModule(target, profile = null) {
  const raw = typeof target === 'string' ? target.trim() : '';
  if (!raw) return { id: null, name: null, base: null };
  const second = profile && profile.secondAddress;
  const names = profile && profile.moduleNames;
  const key = findModuleKey(raw, second, names);
  const id = (key && own(second, key)) || key || raw;
  const name = own(names, id) || null;
  return { id, name, base: baseName(name) };
}

// Bits count from 0, the highest bit of the first byte.
const bit = (bytes, n) => !!((bytes[n >> 3] >> (7 - (n & 7))) & 1);

// One value out of a reply's data bytes, or null if the reply does not fit.
function decode(v, bytes) {
  if (!bytes || (v.size && ![v.size].flat().includes(bytes.length))) return null;
  if (v.bits) {
    const value = v.bits.some((n) => bit(bytes, n));
    return { id: v.id, name: v.name, value, text: value ? v.on : v.off, alert: value && !!v.alert, isState: true };
  }
  const from = v.byte || 0;
  if (bytes.length < from + v.length) return null;
  const raw = bytes.slice(from, from + v.length).reduce((sum, b) => sum * 256 + b, 0);
  if (v.ignore && v.ignore.includes(raw)) return null; // how the module says "not known"
  const number = v.signed && bytes[from] > 127 ? raw - 256 ** v.length : raw;
  const value = number * v.scale + (v.offset || 0);
  return { id: v.id, name: v.name, value, text: `${value.toFixed(v.decimals || 0).replace(/^-(?=[0.]+$)/, '')} ${v.unit}`.trim(), alert: false, isState: false };
}

// Values that come in the same reply are asked for once.
function group(values) {
  const items = new Map();
  for (const v of values) {
    const key = keyOf(v);
    if (!items.has(key)) items.set(key, { target: v.module, cmd: v.read, key, often: false, isLong: false, values: [] });
    items.get(key).values.push(v);
    items.get(key).often ||= !!v.often;
    // One frame has room for 7 bytes, the echo of the request included.
    items.get(key).isLong ||= Math.max(...[v.size || (v.byte || 0) + v.length].flat()) + v.read.length / 2 > 7;
  }
  return [...items.values()];
}

// A car file can name a second one with `more`, for data under another license.
const withMore = (car, more) => ({ ...car, modules: { ...more.modules, ...car.modules }, values: [...car.values, ...more.values] });
// A car file can also name `moreCodes`, for bulk English-only trouble code texts.
const withMoreCodes = (car, extra) => ({ ...car, extraCodes: { codes: extra.codes || {}, moduleCodes: extra.moduleCodes || {} } });

// car is null for a make that has no file yet: then only the common data is known.
// `guides` is a list, or the name of a file with one, which loadGuides reads.
function buildProfile(common, car = null, read = null) {
  const modules = { ...common.modules, ...(car && car.modules) };
  const values = [...common.values, ...(car ? car.values : [])];
  const pick = (name, get) => Object.fromEntries(Object.entries(modules).filter(([, m]) => m[name]).map(([id, m]) => [id, get(m)]));
  const items = group(values);
  const guides = [common.guides, ...(car ? [car.guides] : [])];
  let loading = null;
  return {
    maker: car ? car.maker : null,
    matches: (vin) => !!car && car.vin.some((start) => vin.startsWith(start)),
    moduleNames: pick('name', (m) => m.name),
    // Codes of a module with a second address are cleared at the main one.
    secondAddress: pick('sameAs', (m) => m.sameAs),
    // Time (ms) a module needs with the ignition on before its codes are cleared.
    clearWait: pick('clearWait', (m) => m.clearWait * 1000),
    status: group(values.filter((v) => v.panel)),
    live: group(values.filter((v) => v.record)),
    item: (id) => group(values.filter((v) => v.id === id))[0],
    decode: (key, bytes) => items.filter((i) => i.key === key).flatMap((i) => i.values)
      .map((v) => decode(v, bytes)).filter(Boolean),
    codes: (car && car.codes) || {},
    moduleCodes: (car && car.moduleCodes) || {},
    extraCodes: (car && car.extraCodes) || { codes: {}, moduleCodes: {} },
    guides: guides.filter(Array.isArray).flat(),
    // True if this brought new guides.
    async loadGuides() {
      if (loading) { await loading; return false; }
      const files = guides.filter((g) => typeof g === 'string');
      loading = Promise.all(files.map(read)).then((lists) => { this.guides = [...this.guides, ...lists.flat()]; });
      try { await loading; } catch (e) { loading = null; throw e; }
      return files.length > 0;
    },
  };
}

// All known makes: `index` has their names and VINs, `cars` the files loaded so far. A make's
// file is downloaded by `prepare`, which must come before `get` or `forVin` needs it. Both
// fall back to the common data, but only for a make that the app does not have.
function createGarage(common, index, cars = {}, read = null) {
  const unknown = buildProfile(common, null, read);
  const profiles = {};
  const add = (name, car) => { profiles[name] = buildProfile(common, { ...index[name], ...car }, read); };
  for (const [name, car] of Object.entries(cars)) add(name, car);
  const named = (maker) => Object.keys(index).find((name) => index[name].maker === maker);
  const ofVin = (vin) => Object.keys(index).find((name) => vin && index[name].vin.some((start) => vin.startsWith(start)));
  const profileOf = (name) => {
    if (!name) return unknown;
    if (!profiles[name]) throw new Error(`cars/${name}.json is not loaded`);
    return profiles[name];
  };
  return {
    makers: Object.values(index).map((car) => car.maker),
    makerOf: (vin) => (ofVin(vin) ? index[ofVin(vin)].maker : null),
    get: (maker) => profileOf(named(maker)),
    forVin: (vin) => profileOf(ofVin(vin)),
    async prepare({ maker = null, vin = null }) {
      const name = maker ? named(maker) : ofVin(vin);
      if (!name || profiles[name]) return;
      const car = await read(name);
      const [more, moreCodes] = await Promise.all([
        car.more ? read(car.more) : null,
        car.moreCodes ? read(car.moreCodes) : null,
      ]);
      const withData = more ? withMore(car, more) : car;
      add(name, moreCodes ? withMoreCodes(withData, moreCodes) : withData);
    },
  };
}

async function loadGarage(read) {
  const [common, index] = await Promise.all([read('common'), read('index')]);
  return createGarage(common, index, {}, read);
}

export { buildProfile, canonicalModule, withMore, withMoreCodes, createGarage, loadGarage, decode };
