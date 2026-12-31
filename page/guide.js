// Shows one guide at a time: a question, the ways to answer it, and what follows.
import { msg, t } from '../lang.js';
import { startGuide, changed, NOT_ENOUGH } from '../guides.js';
import * as element from './element.js';

const labels = () => ({ yes: t('Yes'), no: t('No'), unknown: t('I do not know') });
const noReading = () => t('The car gave no reading. Answer it yourself, or choose "I do not know".');

function beep() {
  try {
    const audio = beep.audio ||= new AudioContext();
    const tone = audio.createOscillator();
    tone.connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.15);
  } catch (e) { /* no sound here */ }
}

// read(id) resolves to a row or null. watch(id, onRow) resolves when stopped by stop().
// Both reject with a message for the user. save(record) keeps the answers.
// onNote() opens the note for the workshop. onCheck() reads the codes.
function createGuide(section, { read, watch, stop, save, onNote, onCheck }) {
  let run = null;
  const add = (...what) => element.add(section, ...what);
  const close = () => { run = null; section.hidden = true; };
  const button = (text, action) => element.addButton(section, text, action);
  const go = (answer, by, seen) => { run.answer(answer, by, seen); save(run.record); show(); };

  async function readNow({ read: id, above }, message) {
    section.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    message.textContent = t('Reading from the car…');
    const asking = run;
    try {
      const row = await read(id);
      if (run !== asking) return;
      if (row) { go((above === undefined ? row.value : row.value > above) ? 'yes' : 'no', 'car', row.text); return; }
      show(noReading());
    } catch (e) { if (run === asking) show(String(e.message || e)); }
  }

  async function watchNow(id, message) {
    let last = null;
    let changes = 0;
    section.querySelectorAll('button').forEach((b) => b.remove());
    message.setAttribute('role', 'status');
    message.textContent = t('Connecting…');
    const done = button(t('Done'), () => { done.disabled = true; stop(); });
    const asking = run;
    let problem = null;
    try {
      await watch(id, ({ text }) => {
        if (text !== null && last !== null && text !== last) { changes += 1; beep(); }
        if (text !== null) last = text;
        message.textContent = t('Now: {reading} ({changes})', { reading: text === null ? msg('No reading') : text, changes: changed(changes) });
      });
    } catch (e) { problem = String(e.message || e); }
    if (run !== asking) return;
    if (last === null) show(problem || noReading());
    else if (problem && !changes) show(`${problem} ${t('No change was seen until then.')}`);
    else go(changes ? 'yes' : 'no', 'car', changed(changes));
  }

  function show(note = '') {
    const s = run.step();
    const text = (key) => t(run.text(key));
    section.textContent = '';
    section.hidden = false;
    add('h2', t(run.label));
    if (run.record.path.length) {
      const list = add('ol', '', 'path');
      for (const p of run.path()) {
        const item = element.add(list, 'li', `${t(p.question)} `);
        element.add(item, 'strong', labels()[p.answer]);
        if (p.by === 'car') item.append(` ${t('(read from the car: {seen})', { seen: p.seen })}`);
      }
    }
    if (s.result) {
      const enough = run.isEnough();
      if (enough) add('p', t('One possibility, not a diagnosis:'), 'possible');
      add('p', enough ? text('result') : t(NOT_ENOUGH), 'result');
      add('p', t('It could also be: {others}', { others: run.text('others') }));
      add('p', t('Not checked here: {unchecked}', { unchecked: run.unchecked() }));
      add('p', t(run.basis()));
      add('p', t('To discuss with an expert: {next}', { next: run.text('next') }));
      if (enough) add('p', t('A question you could ask the workshop: “{request}”', { request: run.text('shop') }));
      add('p', t('This is not a recommendation. You decide what is best or safe, together with an expert who has examined the car. Only such an expert can say whether it is safe to drive.'), 'warn');
      add('small', t('Source: {source} Other causes from: {from}. This is a hint, not proof. No mechanic has reviewed this guide yet.', { source: run.text('source'), from: run.othersFrom }));
      if (s.link) {
        section.append(' ');
        Object.assign(add('a', t('Read the source')), { href: s.link, target: '_blank', rel: 'noopener noreferrer' });
      }
      add('br', '');
      if (!run.record.codes.length) button(t('Check codes now, before anyone clears them'), onCheck);
      button(t('Write a note for the workshop'), onNote);
    } else {
      add('p', text('ask'), 'result');
      if (s.help) add('p', text('help'));
      if (s.warn) add('p', t('Careful: {warning}', { warning: run.text('warn') }), 'warn');
      add('small', t('Only do a check that you know how to do. If in doubt, leave it to an expert and choose “I do not know”.'));
      const message = add('p', note);
      if (s.read) button(t('Read it from the car'), () => readNow(s, message));
      if (s.watch) button(t('Start watching'), () => watchNow(s.watch, message));
      for (const [answer, label] of Object.entries(labels())) button(label, () => go(answer));
    }
    if (run.record.path.length) button(t('Back'), () => { run.back(); save(run.record); show(); });
    button(t('Close'), close);
  }

  return {
    open(entry) { run = startGuide(entry); show(); section.scrollIntoView(); },
    close,
    refresh() { if (run) show(); }, // in another language
  };
}

export { createGuide };
