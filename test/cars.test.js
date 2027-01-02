import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { checkCar } from './check-car.js';
import { carFile, json } from './texts.js';
import { canonicalModule, createGarage, loadGarage } from '../cars.js';
import { codeInfo, guidesFor, meaningOf, startGuide, symptomsOf } from '../guides.js';

const dir = path.join(import.meta.dirname, '../cars');
const load = (name) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const common = carFile('common');
const makes = Object.keys(load('index'));
const garage = createGarage(common, load('index'), Object.fromEntries(makes.map((make) => [make, carFile(make)])));
const toyota = garage.get('Toyota');
const copy = () => structuredClone({ ...load('index').toyota, ...load('toyota'), guides: load('guides/toyota') });

test('every car file is listed and has no mistakes', () => {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  assert.deepEqual(files.filter((f) => !['index', 'common'].includes(f)), [...makes].sort());
  assert.deepEqual(checkCar(common), []);
  for (const make of makes) assert.deepEqual(checkCar(carFile(make), common), [], make);
});

test('two makes never claim the same VIN', () => {
  const starts = makes.flatMap((make) => load('index')[make].vin.map((vin) => [vin, make]));
  for (const [a, x] of starts) for (const [b, y] of starts) assert.ok(x === y || !a.startsWith(b), `${a} is in ${x} and ${y}`);
});

test('mistakes in a car file are found', () => {
  const broken = [
    [(c) => { c.values[0].read = '14'; }, /not a request the app may send/],
    [(c) => { c.values[0].read = '2F01'; }, /not a request the app may send/],
    [(c) => { c.values[0].bits = [32]; }, /outside the reply/],
    [(c) => { c.values[1].id = c.values[0].id; }, /used twice/],
    [(c) => { c.values[0].module = '7AA'; }, /not listed/],
    [(c) => { c.guides[0].steps.look.yes = 'nowhere'; }, /leads nowhere/],
    [(c) => { delete c.guides[0].steps.look.unknown; }, /"unknown" leads nowhere/],
    [(c) => { c.guides[0].steps.tools.no = 'look'; }, /in circles/],
    [(c) => { c.guides[0].steps.extra = c.guides[0].steps.shop; }, /never be reached/],
    [(c) => { delete c.guides[0].steps.shop.source; }, /no source/],
    [(c) => { c.guides[0].steps.shop.confidence = 'high'; }, /looks like a judgement/],
    [(c) => { delete c.guides[0].steps.shop.others; }, /other causes/],
    [(c) => { delete c.guides[0].unchecked; }, /unchecked/],
    [(c) => { c.guides[0].codes.C1401 = {}; }, /word that C1401 does not give/],
    [(c) => { c.guides[0].codes.C1401.wheel = 'XX'; }, /wheel.fault.XX" does not exist/],
    [(c) => { c.guides[0].codes.X999 = {}; }, /not a trouble code/],
    [(c) => { c.codes.X999 = 'Odd'; }, /"X999" needs to be/],
    [(c) => { c.codes.C1401 = 'Twice'; }, /already has its meaning/],
    [(c) => { c.guides[0].codes = {}; }, /either codes or a symptom/],
    [(c) => { c.guides[0].symptom = 'It is odd'; }, /either codes or a symptom/],
  ];
  for (const [change, expected] of broken) {
    const car = copy();
    change(car);
    assert.match(checkCar(car, common).join('\n'), expected);
  }
});

test('the make follows from the VIN; other makes get only the common data', () => {
  assert.equal(garage.forVin('JTTESTVIN00000000'), toyota);
  const other = garage.forVin('1FTESTVIN00000000');
  assert.equal(other.maker, null);
  assert.equal(garage.forVin(null), other);
  assert.deepEqual([other.moduleNames['7E0'], other.moduleNames['780'], other.status], ['Engine', undefined, []]);
});

test('the file of a make is downloaded only when needed, and never silently missing', async () => {
  const asked = [];
  let online = true;
  const lazy = await loadGarage(async (name) => {
    asked.push(name);
    if (!online) throw new Error('offline');
    return load(name);
  });
  assert.deepEqual(asked, ['common', 'index']);
  assert.equal(lazy.makerOf('JTTESTVIN00000000'), 'Toyota');
  assert.throws(() => lazy.forVin('JTTESTVIN00000000'), /not loaded/);
  online = false;
  await assert.rejects(lazy.prepare({ vin: 'JTTESTVIN00000000' }), /offline/);
  online = true;
  await lazy.prepare({ vin: 'JTTESTVIN00000000' });
  await lazy.prepare({ maker: 'Toyota' });
  assert.equal(lazy.get('Toyota').clearWait['780'], 60000);
  assert.deepEqual(asked.slice(2), ['toyota', 'toyota', 'obdb/toyota', 'codes/toyota']);
  await lazy.prepare({ vin: '1FTESTVIN00000000' });
  assert.equal(lazy.forVin('1FTESTVIN00000000').maker, null);
});

test('values are decoded; a reply of the wrong size gives nothing', () => {
  const text = (key, bytes) => toyota.decode(key, bytes).map((v) => v.text);
  assert.deepEqual(toyota.decode('7B0 21BE', [0x40, 0, 0x04, 0]).map((v) => v.value), [false, true, false, false]);
  assert.equal(toyota.decode('7B0 2103', [0, 0, 0, 50])[3].value, 64);
  assert.deepEqual(text('0C', [0x1a, 0xf8]), ['1726 rpm']);
  assert.deepEqual(text('05', [0]), ['-40 °C']);
  assert.deepEqual(text('7B0 21BE', [0, 0]), []);
  assert.deepEqual(text('0C', [1]), []);
});

test('Toyota power steering and air conditioning: numbers below zero, and states in the last bit', () => {
  const text = (key, bytes) => toyota.decode(key, bytes).map((v) => v.text);
  assert.deepEqual(text('7A1 210B', [0x02, 0x80]), ['12.6 V']);
  assert.deepEqual(text('7A1 2107', [0xff, 0x9c]), ['-1.00 A']);
  assert.deepEqual(text('7A1 210A', [0x02, 0x58]), ['10 °C']);
  assert.deepEqual([text('7A1 2142', [1]), text('7A1 2142', [0])], [['Recorded'], ['Not recorded']]);
  assert.deepEqual([text('7C4 2122', [100]), text('7C4 214C', [0x81, 0xf4])], [['12 °C'], ['5 °C']]);
  assert.deepEqual(text('7C4 2153', [100]), ['1014 kPa']);
  assert.deepEqual(text('7C4 2122', [66]), ['0 °C']);
  assert.deepEqual(text('7B0 211F', [0x80]), ['Released', 'Pressed']);
  assert.deepEqual(text('7A1 210B', [0x02]), []);
});

test('values of some model years: the reply length decides, and "not known" is no reading', () => {
  const values = (key, bytes) => toyota.decode(key, bytes).map((v) => v.text);
  const counts = (size) => values('7E0 2145', Array.from({ length: size }, (_, i) => i));
  assert.deepEqual(counts(13), ['3', '4', '5', '6']);
  assert.deepEqual(counts(15), ['3', '4', '5', '6', '7', '8']);
  assert.equal(counts(19).length, 8);
  assert.deepEqual(counts(14), []);
  assert.deepEqual(values('700 22106C', [0x03, 0xe8]), ['1000 km']);
  assert.deepEqual(values('700 22106C', [0xff, 0xff]), []);
  assert.deepEqual(values('7E0 2137', Array(20).fill(1)), []);
  assert.deepEqual(values('747 221819', [0xb7, 0xea, 0xb7, 0xdb, 0xb7, 0xdb]), ['3.592 V', '3.591 V', '3.591 V']);
  assert.deepEqual(values('701 221627', [0x5a, 0]), ['50 °C']);
});

test('codes without a guide get their meaning from the make, and only from that make', () => {
  assert.equal(meaningOf('B1801', toyota), 'Driver airbag: break in the circuit that fires it.');
  assert.match(String(meaningOf('C1402', toyota)), /^Front left wheel speed sensor/);
  assert.equal(meaningOf('B1234', toyota), null);
  assert.equal(meaningOf('B1801', garage.get('Honda')), null);
});

test('guides: found by code, for the right wheel, and codes of one wheel share a guide', () => {
  const found = guidesFor(['C1402', 'C1405', 'C1406', 'P0999'], toyota.guides);
  assert.deepEqual(found.map((g) => [g.title, g.codes]), [
    ['Front left wheel speed sensor', ['C1402', 'C1406']], ['Front right wheel speed sensor', ['C1405']]]);
  assert.equal(startGuide(found[0]).step().read, 'wheel.fault.FL');
});

test('guides: every combination of answers ends in a result, and going back undoes it', () => {
  for (const guide of toyota.guides) {
    for (const entry of [...guidesFor(Object.keys(guide.codes), [guide]), ...symptomsOf([guide])]) {
      const explore = (answers) => {
        const run = startGuide(entry);
        answers.forEach((a) => run.answer(a));
        assert.ok(answers.length < 20);
        if (run.step().result) {
          assert.equal(run.record.result, answers.filter((a) => a === 'unknown').length * 2 > answers.length ? null : run.step().result);
          assert.throws(() => run.answer('yes'));
          run.back();
          assert.equal(run.record.result, null);
          assert.equal(run.record.path.length, answers.length - 1);
          return 1;
        }
        return ['yes', 'no', 'unknown'].map((a) => explore([...answers, a])).reduce((x, y) => x + y);
      };
      assert.ok(explore([]) > 5);
    }
  }
});

test('no guide gives a verdict or an order: the user decides, together with an expert', () => {
  const orders = /^(replace|repair|clean|close|buy|fix|swap|tighten|add|have|call|park|stop)\b/i;
  const verdicts = /\b(is|are) (bad|broken|the cause|fine|good|due)\b|main suspect|not needed|must be replaced|proves\b/i;
  for (const name of ['common', ...Object.keys(json('cars/index.json'))]) {
    for (const { id, steps } of carFile(name).guides) {
      for (const [step, s] of Object.entries(steps).filter(([, x]) => x.result)) {
        for (const text of [s.next, s.shop]) assert.doesNotMatch(text, orders, `${id} ${step}`);
        assert.doesNotMatch(s.result.replace(/whether .*/, ''), verdicts, `${id} ${step}`);
      }
    }
  }
});

test('neither a guide nor the app itself says how likely a cause is, in any language', () => {
  const rating = {
    en: /\b(often|usually|(more|most|less|un)?likely|rare(ly)?|common(ly)?|typical(ly)?|probabl[ey]|not an expensive)\b/i,
    fr: /\b(souvent|probables?|rare(ment)?|courantes?|fréquentes?|typique(ment)?)\b/i,
    pt: /((?<!tente )muitas vezes|geralmente|mais prováve|\bcomu(m|ns) e\b|causas? comu|\brar[ao]|típic)/i,
  };
  for (const file of ['common', 'toyota']) {
    const english = Object.keys(json(`cars/guides/fr/${file}.json`));
    for (const text of english) assert.doesNotMatch(text.replace('The tank is usually see-through', ''), rating.en);
    for (const language of ['fr', 'pt']) {
      for (const text of Object.values(json(`cars/guides/${language}/${file}.json`))) assert.doesNotMatch(text, rating[language]);
    }
  }
  // Only OBDex rates causes, and the text around its ratings has to name it.
  for (const language of ['fr', 'pt']) {
    for (const [english, own] of Object.entries(json(`lang/${language}.json`))) {
      if (/OBDex's own rating|its own rating/.test(english)) continue;
      assert.doesNotMatch(english, rating.en);
      assert.doesNotMatch(own, rating[language]);
    }
  }
});

test('Mazda: found by its VIN, signed numbers, and "not known" is no reading', () => {
  const mazda = garage.get('Mazda');
  for (const vin of ['JM1', '3MZ', '7MM', 'JMZ', '1YV']) assert.equal(garage.forVin(`${vin}TESTVIN000000`), mazda);
  for (const vin of ['3MY', '7MU']) assert.equal(garage.forVin(`${vin}TESTVIN000000`).maker, null); // Toyotas from Mazda plants
  const text = (key, bytes) => mazda.decode(key, bytes).map((v) => v.text);
  assert.deepEqual(text('7E1 221E1C', [0x03, 0x78]), ['56 °C']);
  assert.deepEqual(text('7E1 221E1C', [0xff, 0x40]), ['-12 °C']);
  assert.deepEqual(text('7E0 220415', [0xff, 0xf8]), ['-8 kPa']);
  assert.deepEqual(text('7E0 221310', [0x2d, 0x17]), ['75 °C']);
  assert.deepEqual(text('720 222A05', [0xa5]), ['227 kPa']);
  assert.deepEqual(text('720 222A05', [0]), []);
  assert.deepEqual(text('726 22402A', [0x33, 0x31]), ['13.1 V']);
  assert.deepEqual(text('726 22402A', [0x88]), []);
  const counts = Array(39).fill(0);
  counts[9] = 4;
  assert.deepEqual(text('7E0 22053B', counts), ['0', '4', '0', '0']);
});

test('canonicalModule resolves variant, second, and unknown addresses safely', () => {
  assert.deepEqual(canonicalModule('7DF', toyota), { id: '7DF', name: 'Engine (standard codes)', base: 'Engine' });
  assert.deepEqual(canonicalModule('7E0', toyota), { id: '7E0', name: 'Engine', base: 'Engine' });
  assert.deepEqual(canonicalModule('700', toyota), { id: '700', name: 'Engine, newer models', base: 'Engine' });
  assert.deepEqual(canonicalModule('7b0', toyota), { id: '7B0', name: 'ABS / stability', base: 'ABS / stability' });
  assert.deepEqual(canonicalModule(' 784 ', toyota), { id: '780', name: 'Airbag', base: 'Airbag' });
  assert.deepEqual(canonicalModule('7C2', toyota), { id: '7C0', name: 'Instrument panel', base: 'Instrument panel' });
  assert.deepEqual(canonicalModule('ABS / stability', toyota), { id: '7B0', name: 'ABS / stability', base: 'ABS / stability' });
  assert.deepEqual(canonicalModule('abs / stability', toyota), { id: '7B0', name: 'ABS / stability', base: 'ABS / stability' });
  assert.deepEqual(canonicalModule('Airbag, second address', toyota), { id: '780', name: 'Airbag', base: 'Airbag' });
  assert.deepEqual(canonicalModule('Engine (standard codes)', toyota), { id: '7DF', name: 'Engine (standard codes)', base: 'Engine' });
  assert.deepEqual(canonicalModule('Engine, newer models', toyota), { id: '700', name: 'Engine, newer models', base: 'Engine' });
  assert.deepEqual(canonicalModule('710', { moduleNames: { 710: 'Engine (diesel), newer models' }, secondAddress: {} }), {
    id: '710', name: 'Engine (diesel), newer models', base: 'Engine',
  });
  assert.deepEqual(canonicalModule('750/40', toyota), { id: '750/40', name: null, base: null });
  assert.deepEqual(canonicalModule(null, toyota), { id: null, name: null, base: null });
  assert.deepEqual(canonicalModule('   ', toyota), { id: null, name: null, base: null });
  assert.deepEqual(canonicalModule('constructor', toyota), { id: 'constructor', name: null, base: null });
});

test('codeInfo and meaningOf are module-aware, multi-meaning-aware, and prototype-safe', () => {
  const car = copy();
  car.moduleCodes = {
    'ABS / stability': { C1541: 'Rear steering angle sensor fault.' },
    'Power steering': { C1541: 'Vehicle speed signal fault.', C1544: ['High engine speed signal.', 'High pseudo engine speed signal.'] },
    Engine: { P1133: ['Air/fuel sensor response.', 'PTO pedal sensor high.'] },
    Airbag: { B1001: 'Airbag unit fault.' },
    '7B0': { C0205: 'Front left wheel speed sensor fault.' },
  };
  car.codes.B1655 = ['Right buckle switch fault.', 'Driver side buckle switch fault.'];
  car.guides = [
    ...car.guides,
    { ...car.guides[0], id: 'override-guide', replacesGeneral: true, codes: { P0420: { wheel: 'FR', place: 'Front right', wheelname: 'front right', meaning: 'Toyota catalyst note.' } } },
  ];
  const profile = garage.get('Toyota');
  const rich = { ...profile, codes: car.codes, moduleCodes: car.moduleCodes, guides: car.guides };

  assert.equal(meaningOf('C1541', rich, '7B0'), 'Rear steering angle sensor fault.');
  assert.equal(meaningOf('C1541', rich, '7A1'), 'Vehicle speed signal fault.');
  assert.equal(meaningOf('C1541', rich, '7C4'), null);
  assert.equal(meaningOf('C1541', rich), null);
  assert.deepEqual(meaningOf('P1133', rich, '7DF'), ['Air/fuel sensor response.', 'PTO pedal sensor high.']);
  assert.deepEqual(meaningOf('P1133', rich, '700'), ['Air/fuel sensor response.', 'PTO pedal sensor high.']);
  assert.equal(meaningOf('B1001', rich, '784'), 'Airbag unit fault.');
  assert.equal(meaningOf('C0205', rich, '7B0'), 'Front left wheel speed sensor fault.');
  assert.equal(meaningOf('C0205', rich, 'ABS / stability'), 'Front left wheel speed sensor fault.');
  assert.equal(meaningOf('C0205', rich, 'abs / stability'), 'Front left wheel speed sensor fault.');
  assert.equal(meaningOf('C1541', rich, '7b0'), 'Rear steering angle sensor fault.');
  assert.equal(meaningOf('B1999', { ...rich, codes: { B1999: [''] } }, '780'), null);
  assert.deepEqual(codeInfo('C1544', rich, '7A1'), {
    meanings: ['High engine speed signal.', 'High pseudo engine speed signal.'],
    source: 'make', module: 'Power steering', replacesGeneral: true,
  });
  assert.deepEqual(codeInfo('B1655', rich, '780'), {
    meanings: ['Right buckle switch fault.', 'Driver side buckle switch fault.'],
    source: 'make', module: null, replacesGeneral: true,
  });
  assert.equal(codeInfo('C1402', rich, '7B0').source, 'guide');
  assert.equal(codeInfo('C1402', rich, '7B0').replacesGeneral, false);
  assert.equal(codeInfo('P0420', rich, '7DF').replacesGeneral, true);
  assert.equal(codeInfo('constructor', rich, '7B0'), null);
  assert.equal(codeInfo('__proto__', rich, '7B0'), null);
  assert.equal(codeInfo('C1541', rich, 'constructor'), null);
});

test('checkCar validates moduleCodes and multi-meaning arrays', () => {
  const valid = copy();
  valid.moduleCodes = {
    'ABS / stability': { C1541: 'Rear steering angle sensor fault.' },
    'Power steering': { C1541: ['Signal fault A.', 'Signal fault B.'] },
    Engine: { P1133: ['Meaning A.', 'Meaning B.'] },
  };
  valid.codes.B1655 = ['Right buckle switch fault.', 'Driver buckle switch fault.'];
  assert.deepEqual(checkCar(valid, common), []);

  const broken = [
    [(c) => { c.moduleCodes = { UnknownMod: { C1541: 'Bad.' } }; }, /module "UnknownMod" is not listed/],
    [(c) => { c.moduleCodes = { Engine: ['bad'] }; }, /needs a map of trouble codes/],
    [(c) => { c.moduleCodes = { Engine: { X999: 'Bad.' } }; }, /"X999" in "Engine"/],
    [(c) => { c.moduleCodes = { Engine: { P1133: ['Only one.'] } }; }, /"P1133" in "Engine"/],
    [(c) => { c.moduleCodes = { Engine: { P1133: ['Dup.', 'Dup.'] } }; }, /"P1133" in "Engine"/],
    [(c) => { c.codes.B1800 = '   '; }, /"B1800" needs to be/],
    [(c) => { c.codes.B1800 = ['Only one.']; }, /"B1800" needs to be/],
    [(c) => { c.moduleCodes = { 'ABS / stability': { C1401: 'Duplicate.' } }; }, /C1401 already has its meaning in a guide/],
    [(c) => { c.moduleCodes = { Airbag: { B1800: 'Duplicate.' } }; }, /B1800 is already in codes/],
    [(c) => { c.moduleCodes = { 784: { B1001: 'Alias.' } }; }, /module "784" is not listed/],
    [(c) => { c.moduleCodes = { 'Airbag, second address': { B1001: 'Alias.' } }; }, /module "Airbag, second address" is not listed/],
    [(c) => { c.codes.P0420 = 'Shadows common guide.'; }, /P0420 already has its meaning in a guide/],
    [(c) => { c.moduleCodes = { Engine: { P0420: 'Shadows common guide.' } }; }, /P0420 already has its meaning in a guide/],
    [(c) => { c.guides[0].replacesGeneral = 'yes'; }, /replacesGeneral must be true or false/],
    [(c) => { c.guides[0].codes.C1401.replacesGeneral = 1; }, /C1401: replacesGeneral must be true or false/],
  ];
  for (const [change, expected] of broken) {
    const car = copy();
    change(car);
    assert.match(checkCar(car, common).join('\n'), expected);
  }
});

test('Toyota moreCodes loads real English-only meanings with proper precedence', () => {
  assert.deepEqual(codeInfo('B1412', toyota, '7C4'), {
    meanings: ['Ambient Temperature Sensor Circuit'],
    source: 'make', module: 'Air conditioning', replacesGeneral: true, inEnglish: true,
  });
  assert.equal(meaningOf('B1421', toyota, '7C4'), 'Solar Sensor Circuit (Passenger Side)');
  assert.equal(meaningOf('B1000', toyota, '780'), 'Airbag ECU Malfunction');
  assert.equal(meaningOf('B1000', toyota, '784'), 'Airbag ECU Malfunction');
  assert.equal(meaningOf('C1541', toyota, '7B0'), 'Open or Short Circuit in Rear Steering Angle Sensor Circuit');
  assert.equal(meaningOf('C1541', toyota, '7A1'), 'Vehicle Speed Signal');
  assert.deepEqual(meaningOf('C1544', toyota, '7A1'), [
    'High Engine/Pseudo Engine Revolution Signal',
    'High Pseudo Engine Revolution Signal',
  ]);
  assert.deepEqual(meaningOf('P1133', toyota, '7DF'), [
    'A/F Sensor Circuit Response (Bank 1 Sensor 1)',
    'Power Take-off Accel Position Sensor Circuit High',
  ]);
  assert.deepEqual(meaningOf('P1133', toyota, '7E0'), meaningOf('P1133', toyota, '700'));
  assert.deepEqual(codeInfo('C0200', toyota, '7B0'), {
    meanings: ['Front Speed Sensor RH Circuit'],
    source: 'make', module: 'ABS / stability', replacesGeneral: true, inEnglish: true,
  });
  assert.equal(meaningOf('C0205', toyota, '7B0'), 'Front Speed Sensor LH Circuit');
  assert.equal(codeInfo('B1801', toyota, '780').inEnglish, undefined);
  assert.equal(codeInfo('B1801', toyota, '784').inEnglish, undefined);
  assert.equal(codeInfo('B1650', toyota, '780').inEnglish, undefined);
  assert.equal(codeInfo('C1404', toyota, '7B0').source, 'guide');
  assert.equal(codeInfo('C1408', toyota, '7B0').source, 'guide');
  assert.equal(codeInfo('P0420', toyota, '7DF').source, 'guide');
  assert.equal(codeInfo('P0171', toyota, '7DF').source, 'guide');
  assert.equal(meaningOf('P0010', toyota, '7DF'), null);
  for (const placeholder of ['B2793', 'B2794', 'P0000']) assert.equal(meaningOf(placeholder, toyota, '7DF'), null);
  assert.equal(meaningOf('B1412', garage.get('Honda'), '7C4'), null);
});

test('checkCar validates extraCodes', () => {
  const broken = [
    [(c) => { c.extraCodes = { codes: {}, moduleCodes: { UnknownMod: { C1541: 'Bad.' } } }; }, /extraCodes\.moduleCodes: module "UnknownMod" is not listed/],
    [(c) => { c.extraCodes = { codes: { X999: 'Bad.' }, moduleCodes: {} }; }, /extraCodes: "X999" needs to be/],
    [(c) => { c.extraCodes = { codes: {}, moduleCodes: { 'ABS / stability': { C1401: 'Dup guide.' } } }; }, /extraCodes\.moduleCodes: C1401 already has its meaning in a guide/],
    [(c) => { c.extraCodes = { codes: { B1800: 'Dup main.' }, moduleCodes: {} }; }, /extraCodes: B1800 is already in codes/],
    [(c) => { c.moduleCodes = { Airbag: { B1000: 'Main.' } }; c.extraCodes = { codes: {}, moduleCodes: { Airbag: { B1000: 'Extra.' } } }; }, /extraCodes\.moduleCodes: B1000 in "Airbag" is already in moduleCodes/],
  ];
  for (const [change, expected] of broken) {
    const car = copy();
    change(car);
    assert.match(checkCar(car, common).join('\n'), expected);
  }
});
