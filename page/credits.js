// The list of projects whose work is used here, from credits.json.
import { t } from '../lang.js';
import { add } from './element.js';

function showCredits(list, credits) {
  list.textContent = '';
  for (const { name, url, license, licenseFile, use } of credits) {
    const item = add(list, 'li');
    const link = (text, href) => Object.assign(add(item, 'a', text), { href });
    link(name, url);
    item.append(' (');
    if (licenseFile) link(license, licenseFile); else item.append(license);
    item.append(`): ${t(use)}`);
  }
}

export { showCredits };
