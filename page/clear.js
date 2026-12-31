// The question before a module's codes are cleared, and what became of it. clear.js does the clearing.
import { t } from '../lang.js';
import { clearCodes, waitBefore } from '../clear.js';

// clear(target, codes) asks, clears, and tells the result.
const createClear = ({ car, nameOf, ask, status }) => (target, codes) => {
  const name = nameOf(target);
  const { ms, required } = waitBefore(car.profile, target);
  const s = ms / 1000;
  if (!ask([
    t('Clear all stored codes in this module? {module}', { module: name }),
    codes.join(', '),
    t("This erases the module's record of the fault; it does not repair it. It can turn off a warning that you or a mechanic still need, and it can restart a safety system. The car's self-tests may start over, so an inspection can fail until they finish, and learned values may be lost, so the engine or gearbox can feel different for a while. The codes are saved in your file first. The car should be parked, ignition on, engine off. You decide, at your own risk."),
    required ? t('This waits {s} seconds first, as {maker} requires.', { s, maker: car.profile.maker })
      : t("This waits {s} seconds first, to give the car's modules time to start. It is our own precaution: we do not know what the car maker requires.", { s }),
    t('You see a countdown: you can skip it, or tap Stop while it runs to clear nothing.'),
  ])) return;
  car.run(async (scanner) => {
    const r = await clearCodes(scanner, target);
    const stays = (r.permanent || []).length ? ` ${t('Permanent codes stay until the car has tested itself again: {codes}.', { codes: r.permanent.join(', ') })}` : '';
    if (!r.after) status(t('{module}: could not confirm the result. Tap Check codes.', { module: name }));
    else if (!r.after.length && !r.accepted) status(t('{module}: no codes now, but the module did not confirm the clear. Tap Check codes again.', { module: name }));
    else if (!r.after.length) {
      status(required ? t('{module}: cleared. Switch the ignition off and on, wait {s} seconds, then tap Check codes to see what comes back.', { module: name, s })
        : t('{module}: cleared. Switch the ignition off and on, then tap Check codes to see what comes back.', { module: name }) + stays);
    } else if (r.accepted) status(t('{module}: cleared, but {codes} came straight back. The module still reports the fault.', { module: name, codes: r.after.join(', ') }));
    else status(t('{module}: the module did not accept the clear request. Its codes are unchanged; share the file so this can be checked.', { module: name }));
  }, { changes: true });
};

export { createClear };
