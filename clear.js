// Clears trouble codes: the only part of the app that changes anything in a car. The one other
// place to read is sendClear in obd-ble.js, which holds the three requests that can be sent.
// `scanner` is a Scanner that is set up (scan.js).
import { msg } from './lang.js';
import { StopScan } from './scan.js';
import { hex, isLong, parseMessages, STANDARD, isAddress, isNewKind } from './messages.js';

const PRECAUTION = 60000; // ms

// The time (ms) with the ignition on before a module is cleared: what the maker requires, or else our own precaution.
const waitBefore = (profile, target) => ({ ms: profile.clearWait[target] || PRECAUTION, required: !!profile.clearWait[target] });

// Shows the countdown. Returns what the user should know if it was skipped.
async function waitFirst(scanner, target, ms) {
  const { maker, moduleNames } = scanner.profile;
  const { required } = waitBefore(scanner.profile, target);
  const module = moduleNames[target] || target;
  const s = ms / 1000;
  const waited = await scanner.countdown(ms, msg('Ignition on: waiting before clearing ({module})', { module }), required
    ? msg('{maker} requires {s} seconds with the ignition on before this module is cleared.', { maker, s })
    : msg("This gives the car's modules time to start. It is our own precaution: we do not know what the car maker requires."));
  scanner.progress(msg('Checking once more before clearing ({module})', { module }), 1);
  if (waited) return [];
  return [required
    ? msg('The wait was skipped. {maker} requires {s} seconds with the ignition on before this module is cleared.', { maker, s })
    : msg('The wait was skipped. If the ignition was turned on a moment ago, modules may still be starting.')];
}

// What the user should know before clearing this module's codes.
async function clearProblems(scanner, target) {
  const { maker, matches } = scanner.profile;
  const problems = [];
  const moving = await scanner.moving();
  if (moving) problems.push(msg('The car is moving. Clearing can restart a safety system while you need it.'));
  if (moving === null) problems.push(msg('The car did not confirm that it is standing still.'));
  const running = await scanner.nonzero('0C', 4);
  if (running) problems.push(msg('The engine is running. Codes should be cleared with the ignition on and the engine off.'));
  if (running === null) problems.push(msg('The car did not confirm that the engine is off.'));
  if (target === STANDARD) { // the same in every make, so the make does not matter
    problems.push(msg('This also resets the emissions self-tests. An inspection can fail until they have run again, and a fault can stay hidden until then.'));
    problems.push(msg('It erases what the engine saved about the moment of the fault (freeze frame), which can help to find the cause. A full scan saves it first.'));
    return problems;
  }
  const vin = await scanner.vin();
  if (!maker) {
    problems.push(msg('The app does not know this make of car. This could be any module, even the airbag, and some need a wait with the ignition on first.'));
  } else if (!vin || !matches(vin)) {
    problems.push(vin
      ? msg('This does not look like a {maker}. Module names may be wrong, and this could be a different module, even the airbag.', { maker })
      : msg('Could not confirm that this is a {maker}. Module names may be wrong, and this could be a different module, even the airbag.', { maker }));
  }
  if (target === '7E0') problems.push(msg('Clearing the engine can also reset its emissions self-tests. An inspection can fail until they have run again.'));
  return problems;
}

// Clears one module's codes, or the standard engine codes (7DF): codes are read and saved first, the user is warned
// about anything unusual, and the result is judged by reading again.
async function clearCodes(scanner, target, { clearWait = waitBefore(scanner.profile, target).ms } = {}) {
  const { secondAddress } = scanner.profile;
  if (typeof target !== 'string' || !isAddress(target)) throw new Error('Pick one module');
  const at = scanner.locate(target);
  if (!at) throw new StopScan('This module is not in the connected car.');
  if (secondAddress[target]) throw new Error(`Clear module ${secondAddress[target]} instead`);
  const accepted = new Set();
  const review = async (problems) => {
    const fresh = problems.filter((p) => !accepted.has(String(p)));
    if (fresh.length && !await scanner.warn(fresh)) throw new StopScan('Nothing was cleared.');
    fresh.forEach((p) => accepted.add(String(p)));
  };
  await review(await clearProblems(scanner, target));
  if (clearWait) {
    const early = await waitFirst(scanner, target, clearWait);
    await review([...early, ...await clearProblems(scanner, target)]);
  }
  // Permanent codes cannot be cleared: the car removes them after its own tests.
  const standard = target === STANDARD;
  const clearable = (check) => (standard && check.kinds ? [...new Set([...check.kinds.stored, ...check.kinds.pending])] : check.codes[target]);
  const before = await scanner.readCodes([target]);
  const isNew = !standard && (isLong(at) || isNewKind(before.raw[target]));
  if (!before.codes[target]) await review([msg('This module did not give a list of its codes, so they cannot be saved first.')]);
  else if (!clearable(before).length) await review([msg('This module has no codes now, so there should be nothing to clear.')]);
  await scanner.select(at);
  if (scanner.stopped) throw new StopScan('Nothing was cleared.'); // the last moment to stop
  const record = { ...before, clear: target, warnings: [...accepted], reply: [] };
  scanner.state.checks.push(record);
  scanner.save();

  try {
    record.reply = await scanner.link.sendClear({ standard, isNew });
  } catch (e) {
    record.error = String((e && e.message) || e);
    scanner.save();
    throw new StopScan('No clear answer from the adapter. Tap Check codes to see what happened.');
  }
  record.accepted = parseMessages(record.reply, target.includes('/')).some(({ data }) => data[0] === (standard ? 0x44 : 0x54));
  scanner.save();
  await scanner.wait(2000);
  const after = await scanner.readCodes([target]);
  // Every list that was readable before must be readable again to prove a clear.
  const readable = (check, cmd) => check.raw[target][cmd].some((m) => m.startsWith(hex(parseInt(cmd.slice(0, 2), 16) + 0x40)));
  if (Object.keys(before.raw[target]).some((cmd) => readable(before, cmd) && !readable(after, cmd))) {
    after.unknown = [target];
    delete after.codes[target];
    delete after.active[target];
    delete after.kinds;
  }
  scanner.state.checks.push(after);
  scanner.save();
  return { accepted: record.accepted, before: before.codes[target], after: clearable(after), active: after.active[target],
    ...(after.kinds && { permanent: after.kinds.permanent }) };
}

export { clearCodes, clearProblems, waitBefore };
