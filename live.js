// Live values: shows them, or records them during a drive. `scanner` is a Scanner that is set
// up (scan.js); its stop() ends both.
import { msg } from './lang.js';
import { StopScan } from './scan.js';
import { hex } from './messages.js';

const ENGINE_LIVE = ['04', '05', '06', '07', '0B', '0C', '0D', '0E', '0F', '10', '11', '14', '15',
  '1F', '24', '2C', '2E', '2F', '33', '34', '3C', '42', '43', '44', '45', '46', '47', '49', '4A', '4C', '5C'];

// Names of rows that are not in the car files.
const CAR = String(msg('Car'));
const PLUG = String(msg('Battery at the plug'));

// Tells when the readings may not fit this car.
async function tellMake(scanner, tell) {
  const { maker, matches } = scanner.profile;
  const vin = await scanner.vin();
  if (!maker) tell(CAR, msg('This make is not in the app yet: only general values are shown'), true);
  else if (!vin) tell(CAR, msg('Could not confirm that this is a {maker}: readings may be wrong', { maker }), true);
  else if (!matches(vin)) tell(CAR, msg('Does not look like a {maker}: readings may be wrong', { maker }), true);
}

async function tellVoltage(scanner, tell) {
  const volts = parseFloat((await scanner.link.send('ATRV'))[0]);
  tell(PLUG, volts ? `${volts.toFixed(1)} V` : null);
}

// The rows of watchValues. An item is a request with the values that its reply holds.
function createRows(scanner, onRow, id) {
  const last = {};
  // Values that only some cars have stay hidden until they answer, and are dropped if they do not.
  const misses = {};
  const tell = (name, text, alert = false) => onRow({ name, text, alert, isState: false, t: Date.now() });
  const shown = (item) => item.values.filter((v) => (id ? v.id === id : v.panel));
  const isAbsent = (item) => !last[item.key] && shown(item).every((v) => v.some);
  const blank = (item) => { if (id || !isAbsent(item)) shown(item).forEach((v) => tell(v.name, null)); };
  return {
    tell,
    blank,
    isDropped: (item) => !id && misses[item.key] >= 2,
    // Shows a reply, and saves it if it changed. False if it holds no reading.
    show(item, bytes) {
      const t = Date.now();
      const rows = scanner.profile.decode(item.key, bytes).filter((row) => shown(item).some((v) => v.id === row.id));
      if (!rows.length) {
        if (isAbsent(item)) misses[item.key] = (misses[item.key] || 0) + 1;
        blank(item);
        return false;
      }
      const text = bytes.map((b) => hex(b)).join('');
      if (last[item.key] !== text) scanner.state.live.push([t, item.key, text]);
      last[item.key] = text;
      for (const row of rows) onRow({ ...row, t });
      return true;
    },
  };
}

// The order of the requests: those marked `often` come between all the others.
function orderOf(items, id) {
  if (id) return Array(10).fill(items[0]);
  const often = items.filter((s) => s.often);
  const others = items.filter((s) => !s.often);
  return others.length ? others.flatMap((s) => [...often, s]) : often;
}

// Shows the profile's status values, or only the value `id`, until stop().
// onRow gets { name, text, alert, isState, t }; text is null when there is no reading,
// so an old value is never shown as current. First values and changes are saved
// like recorded ones.
async function watchValues(scanner, onRow, { id = null, onSpeed = () => {}, pause = 1000, giveUp = 180000 } = {}) {
  const items = id ? [scanner.profile.item(id)] : scanner.profile.status;
  const rows = createRows(scanner, onRow, id);
  if (!id) await tellMake(scanner, rows.tell);
  const round = orderOf(items, id);
  const suffix = items.length && await scanner.value(items[0].target, items[0].cmd, '1') ? '1' : '';
  let answered = Date.now();
  const askAll = async () => {
    for (const item of round) {
      if (scanner.stopped) return;
      if (rows.isDropped(item)) continue;
      const bytes = await scanner.value(item.target, item.cmd, item.isLong ? '' : suffix) || [];
      if (rows.show(item, bytes)) answered = Date.now();
    }
  };
  while (!scanner.stopped) {
    try {
      if (!id) await tellVoltage(scanner, rows.tell);
      const speed = await scanner.value('7DF', '010D');
      if (speed) answered = Date.now();
      onSpeed(speed ? speed[0] : null);
      await askAll();
    } catch (e) {
      if (scanner.stopped) break;
      if (!id) rows.tell(PLUG, null);
      items.forEach(rows.blank);
      await scanner.recover(answered + giveUp, pause);
    }
    if (Date.now() - answered > giveUp) throw new StopScan('No answer from the car for a while.');
  }
  scanner.save();
}

// What a recording asks for, in order: { round, read }.
async function planRecording(scanner) {
  const supported = scanner.state.pids || (await scanner.supported('01')).map((p) => hex(p));
  scanner.state.pids = supported;
  const engine = ENGINE_LIVE.filter((p) => supported.includes(p)).map((p) => ({ target: '7E0', cmd: `01${p}`, key: p }));
  if (!engine.length) throw new StopScan('The car reports no live values.');

  // A final "1" tells the adapter to stop waiting after one reply: faster, if it knows that.
  const suffix = await scanner.value(engine[0].target, engine[0].cmd, '1') ? '1' : '';
  const extra = [];
  for (const item of scanner.profile.live) {
    const bytes = await scanner.value(item.target, item.cmd, '');
    if (bytes && scanner.profile.decode(item.key, bytes).length) extra.push(item);
  }
  // The profile's values come round more often than the slower engine values.
  const round = [];
  for (let i = 0; i < engine.length; i += 8) round.push(...extra, ...engine.slice(i, i + 8));
  // A long reply would be cut off by the suffix.
  return { round, read: ({ target, cmd, isLong }) => scanner.value(target, cmd, isLong ? '' : suffix) };
}

// Repeats live values until stop(). Stored as [ms, item, hex data]. Made for driving:
// it rides out engine starts and lost connections without anyone touching the phone.
async function recordValues(scanner, onSample = () => {}, { pause = 1000, giveUp = 180000 } = {}) {
  const { round, read } = await planRecording(scanner);
  let saved = Date.now();
  let answered = Date.now();
  while (!scanner.stopped) {
    for (const item of round) {
      if (scanner.stopped) break;
      let bytes = null;
      try {
        bytes = await read(item);
      } catch (e) {
        if (scanner.stopped) break;
        scanner.save();
        await scanner.recover(answered + giveUp, pause);
      }
      if (bytes) {
        answered = Date.now();
        scanner.state.live.push([answered, item.key, bytes.map((b) => hex(b)).join('')]);
        onSample(item.key, bytes);
      } else if (Date.now() - answered > giveUp) {
        scanner.save();
        throw new StopScan('No answer from the car for a while. Recording stopped and saved.');
      } else if (Date.now() - answered > 3000) {
        scanner.progress(msg('Waiting for the car'), 0);
        await new Promise((resolve) => setTimeout(resolve, pause));
      }
    }
    if (Date.now() - saved > 10000) { scanner.save(); saved = Date.now(); }
  }
  scanner.save();
}

export { watchValues, recordValues };
