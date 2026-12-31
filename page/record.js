// Records a drive. The risks come first, every time.
import { t } from '../lang.js';
import { recordValues } from '../live.js';
import { clock } from '../session.js';

// The function it returns starts a recording; showRows() gives a function that shows each sample.
const createRecording = ({ car, store, ask, status, isStatus, log, drivingNotice, showRows }) => () => car.run(async (s) => {
  // Every time, except when the car moves: nobody should have to read and tap while driving.
  // Then drivingNotice warns on the page instead.
  if (await s.moving() !== true) {
    if (!ask([
      t('Do you want to record a drive? Know the risks first.'),
      t('Reading data while driving is at your own risk. A device in the diagnostic port adds traffic to the car\'s network, and some cars have reacted with warning lights or trouble with how they drive.'),
      t('Start now, put the phone away, and do not touch it until you have parked. If the car behaves strangely, park safely and unplug the adapter.'),
      t('Continue anyway?'),
    ])) { status(t('Nothing was recorded.')); return; }
  }
  const RECORDING = t('Recording. Tap Stop when parked.');
  status(RECORDING);
  log('Recording started');
  const recording = { name: store.state.name || '', started: clock(new Date()) };
  (store.state.recordings = store.state.recordings || []).push(recording);
  const show = showRows();
  try {
    await recordValues(s, (key, bytes) => {
      if (!isStatus(RECORDING)) status(RECORDING);
      if (key === '0D') drivingNotice(bytes[0]);
      show(key, bytes);
    });
  } finally {
    recording.ended = clock(new Date());
  }
  status(t('Recording saved. Tap Check codes to see whether any came back. Unplug the adapter when you are done.'));
});

export { createRecording };
