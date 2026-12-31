// "Was it cleared recently?": what the engine itself says about its last clearing, from the
// standard values 01 (self-tests), 30, 31 and 4E (since the codes were cleared). No page
// access here.
import { msg } from './lang.js';

const READS = ['0101', '0130', '0131', '014E'];
// Our own limits for "recent". Below them a new fault may not have had time to show.
const RECENT = { km: 100, starts: 5 };

// Self-tests that run all the time, by their bit in the second byte; and those that need
// the right conditions, by their bit in the third, for petrol and for diesel engines.
const ALWAYS = [msg('Misfire'), msg('Fuel system'), msg('Components')];
const PETROL = [msg('Catalytic converter'), msg('Heated catalytic converter'), msg('Fuel vapour system (EVAP)'), msg('Secondary air'),
  null, msg('Oxygen sensors'), msg('Oxygen sensor heaters'), msg('Exhaust gas recirculation or valve timing')];
const DIESEL = [msg('Catalytic converter'), msg('NOx treatment'), null, msg('Boost pressure'),
  null, msg('Exhaust gas sensors'), msg('Particulate filter'), msg('Exhaust gas recirculation or valve timing')];

const bit = (byte, n) => !!((byte >> n) & 1);

// [{ name, done }], for the tests this car has
function selfTests([, b, c, d]) {
  const names = bit(b, 3) ? DIESEL : PETROL;
  return [
    ...ALWAYS.map((name, n) => ({ name, has: bit(b, n), done: !bit(b, n + 4) })),
    ...names.map((name, n) => ({ name: name || msg('Other test'), has: bit(c, n), done: !bit(d, n) })),
  ].filter((x) => x.has).map(({ name, done }) => ({ name, done }));
}

// raw: { '0131': [bytes] }; a value the car did not give is missing.
// Returns { verdict, text, km, starts, minutes, tests }; unknown values are null.
function clearedReport(raw) {
  const number = (cmd, length) => (raw[cmd] && raw[cmd].length === length ? raw[cmd].reduce((sum, b) => sum * 256 + b, 0) : null);
  const [starts, km, minutes] = [number('0130', 1), number('0131', 2), number('014E', 2)];
  const tests = raw['0101'] && raw['0101'].length === 4 ? selfTests(raw['0101']) : null;
  const open = (tests || []).filter((x) => !x.done).length;
  const recent = (km !== null && km < RECENT.km) || (starts !== null && starts < RECENT.starts);
  const [verdict, text] = recent
    ? ['recent', msg('The engine codes were cleared not long ago. This also happens after a repair or when the battery was disconnected. If you are buying this car, you can ask why: a fault may not have had time to come back.')]
    : open ? ['open', msg('Some self-tests have not finished since the last clearing. Until they finish they cannot report a fault, and an emissions inspection may refuse the car.')]
      : km === null && starts === null && !tests ? ['unknown', msg('The engine does not give this information.')]
        : km === null && starts === null ? ['unknown', msg('The engine does not say when it was cleared, but all its self-tests have finished.')]
          : ['old', msg('The app found no sign that the engine codes were cleared recently. This proves nothing about the car.')];
  return { verdict, text, km, starts, minutes, tests };
}

export { READS, clearedReport };
