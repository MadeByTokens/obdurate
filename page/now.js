// "What the car says now": the button that starts and stops the live rows (panel.js).
import { t } from '../lang.js';
import { watchValues } from '../live.js';
import { createPanel } from './panel.js';

function createNow({ button, rows, time }, { car, status, drivingNotice }) {
  let watching = false;
  button.addEventListener('click', async () => {
    if (watching) { car.stop(); return; }
    watching = true;
    const panel = createPanel(rows, time);
    const finished = car.run(async (s) => {
      status(t('Watching. Values update by themselves.'));
      await watchValues(s, panel.show, { onSpeed: drivingNotice });
      status(t('Stopped watching.'));
    });
    button.disabled = false; // it also stops
    button.textContent = t('Stop watching');
    await finished;
    watching = false;
    button.textContent = t('Show warnings and sensors');
    panel.stop();
  });
  return { clear() { rows.textContent = ''; time.hidden = true; } };
}

export { createNow };
