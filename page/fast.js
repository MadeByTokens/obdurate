// The fast diagnostic: for someone whose car has just broken down. A few big buttons that
// lead to a guide or to the codes. The full page stays below, for anyone who wants it.
import { t } from '../lang.js';
import { symptomsOf } from '../guides.js';
import { addButton } from './element.js';

// guides(): those of the car on the page. onOpen() makes sure that they are loaded. onCheck() reads the codes. onAll() goes to the full page.
function createFast({ open, panel, choices, close }, { guides, onOpen, onGuide, onCheck, onAll }) {
  const button = (text, action) => addButton(choices, text, action);
  const toggle = (on) => { panel.hidden = !on; open.setAttribute('aria-expanded', on); };
  function show() {
    choices.textContent = '';
    for (const entry of symptomsOf(guides())) button(t(entry.guide.symptom), () => onGuide(entry));
    button(t('A warning light is on, or it lost power'), onCheck);
    button(t('Something else: show me everything'), () => { toggle(false); onAll(); });
  }
  open.addEventListener('click', () => {
    show();
    toggle(panel.hidden);
    if (!panel.hidden) onOpen(); // the guides may still be on their way
  });
  close.addEventListener('click', () => toggle(false));
  return { refresh: show }; // in another language
}

export { createFast };
