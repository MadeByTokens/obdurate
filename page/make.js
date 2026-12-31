// The list of car makes: automatic, one the app knows, or none of them.
import { t } from '../lang.js';
import { carDataProblem } from './car.js';

// onChange() redraws the page for the other make.
function createMake(select, { makers, store, car, status, onChange }) {
  const other = new Option(t('Other'), 'other');
  for (const maker of makers) select.add(new Option(maker, maker));
  select.add(other);
  select.value = store.car.choice;
  select.addEventListener('change', async () => {
    const before = store.car.choice;
    store.choose(select.value);
    try {
      await car.loadProfile();
      const { maker } = car.profile;
      status(maker ? t('{maker}: loaded. You can connect to the car later.', { maker }) : t('Ready.'));
    } catch (e) {
      store.choose(before);
      select.value = before;
      status(t(carDataProblem(e).said));
    }
    onChange();
  });
  return { refresh() { other.textContent = t('Other'); } }; // in another language
}

export { createMake };
