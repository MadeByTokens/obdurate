// Writes the note for the workshop: what the car reports, what was checked, and what to ask
// for before paying. No page access here.
import { meaningsOf, report } from './guides.js';


// history: from codeHistory(). runs: guides that were followed. t, language and
// explain(code) give the language of the note. The VIN is never in here.
// Returns { subject, text }.
function workshopNote({ demo = false, history, runs, maker, t, language, explain = () => null }) {
  const codes = history.map(({ name, t: at, lines }) => [
    `${t(name)} (${t('checked {time}', { time: new Date(at).toLocaleString(language) })})`,
    ...lines.map((line) => {
      const { code, state, replacesGeneral } = line;
      const list = meaningsOf(line).map((m) => (line.inEnglish ? String(m) : t(m)));
      const general = replacesGeneral ? null : explain(code);
      const what = list.length > 1 ? `${t('Depending on the model, this code can mean:')} ${list.join(' / ')}`
        : list.length === 1 ? list[0] : general && general.title;
      return `- ${code}${what ? `: ${what}` : ''} [${state.map((s) => t(s)).join('. ')}]`;
    }),
  ].join('\n'));
  // Someone who follows a guide twice means the last time.
  const last = new Map(runs.filter((run) => run.record.path.length).map((run) => [run.record.title, run]));
  const text = [
    ...(demo ? [t('EXAMPLE from the demo car. This is not a real car.')] : []),
    t('Hello,'),
    [...(maker ? [t('Car: {maker}', { maker })] : []), codes.length ? t('My car reports these trouble codes:') : t('My car has a problem. No trouble codes are listed here.')].join('\n'),
    ...codes,
    ...[...last.values()].map((run) => report(run, t)),
    [
      t('Before any repair, please:'),
      ...[
        t('Find the cause first. A code says where to look, not which part to replace.'),
        t('Tell me what you tested and what you measured.'),
        t('Give me a written estimate, and ask me before doing anything that is not in it.'),
        t('Keep the parts you replace, so that I can see them.'),
        t('Read the codes again after the repair and show me the result. Clearing codes alone repairs nothing.'),
      ].map((line) => `- ${line}`),
    ].join('\n'),
    t('Thank you!'),
    t('The codes were read with obdurate, a free app that can be wrong.'),
  ].join('\n\n');
  return { subject: t('Trouble codes of my car'), text };
}

export { workshopNote };
