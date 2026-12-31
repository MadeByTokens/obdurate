// Share, Download and Copy. When something in the file identifies the car, the user is told and chooses.
import { t } from '../lang.js';
import { errorText } from '../obd-ble.js';
import { clock, fileName } from '../session.js';
import { withoutSerials, withoutVin } from '../vin.js';

// read() gives { state, vins, maker }; status(text) shows a message.
function createSharing({ dialog, share, download, copy }, { read, status }) {
  const [go, cancel] = dialog.querySelectorAll('button');
  const [noVin, noSerials] = dialog.querySelectorAll('input');
  const close = () => { if (dialog.close) dialog.close(); else dialog.removeAttribute('open'); };
  cancel.addEventListener('click', close);

  // The action runs inside the tap on a button: phones only allow sharing there.
  function choose(action) {
    const { state, vins, maker } = read();
    const found = [[noVin, withoutVin(state, vins).found], [noSerials, withoutSerials(state).found]];
    if (!found.some(([, isThere]) => isThere)) { action(state); return; }
    // Ticked every time, so that nothing gets out by a choice made earlier.
    for (const [box, isThere] of found) { box.checked = isThere; box.closest('p').hidden = !isThere; }
    go.onclick = () => {
      close();
      const kept = noSerials.checked ? withoutSerials(state).state : state;
      action(noVin.checked ? { ...withoutVin(kept, vins).state, vin: 'removed', maker } : kept);
    };
    if (dialog.showModal) dialog.showModal();
    else { dialog.setAttribute('open', ''); dialog.scrollIntoView(); } // iOS before 15.4
  }

  const contents = (state, now) => JSON.stringify({ ...state, saved: clock(now) });
  const makeFile = (state) => {
    const now = new Date();
    return new File([contents(state, now)], fileName(state.name, now), { type: 'application/json' });
  };

  share.addEventListener('click', () => choose(async (state) => {
    const data = { files: [makeFile(state)] };
    if (!navigator.canShare || !navigator.canShare(data)) {
      status(t('Sharing is not available here. Use Download or Copy.'));
      return;
    }
    try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') status(t('Share failed: {error}', { error: errorText(e) })); }
  }));

  download.addEventListener('click', () => choose((state) => {
    const a = document.createElement('a');
    const file = makeFile(state);
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }));

  copy.addEventListener('click', () => choose(async (state) => {
    try {
      await navigator.clipboard.writeText(contents(state, new Date()));
      status(t('Copied.'));
    } catch (e) { status(t('Copy failed. Use Share or Download.')); }
  }));
}

export { createSharing };
