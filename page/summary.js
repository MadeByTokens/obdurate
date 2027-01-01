// One line about what is saved.
import { t } from '../lang.js';
import { moduleCodes, standardRead } from '../messages.js';

const KINDS = { stored: () => t('stored'), pending: () => t('pending'), permanent: () => t('permanent') };

function summaryText(state, nameOf) {
  const parts = [t('{n} answers and {m} live samples saved.', { n: state.entries.length, m: state.live.length })];
  if (state.codes) {
    const c = Object.entries(state.codes).filter(([, v]) => v.length).map(([k, v]) => `${KINDS[k] ? KINDS[k]() : k}: ${v.join(', ')}`);
    const asked = standardRead(state.entries);
    parts.push(c.length ? t('Trouble codes: {codes}.', { codes: c.join('; ') })
      : asked && !asked.listed ? t('The engine trouble codes could not be read.') : t('No engine trouble codes.'));
  }
  const inModules = Object.entries(moduleCodes(state.entries)).map(([id, v]) => `${nameOf(id)}: ${v.codes.join(', ')}`);
  if (inModules.length) parts.push(t('Module codes in the scan: {codes}.', { codes: inModules.join('; ') }));
  if (state.modules) parts.push(t('{n} modules found.', { n: state.modules.length }));
  parts.push(state.finished ? t('Scan complete.') : t('Scan not complete.'));
  return parts.join(' ');
}

export { summaryText };
