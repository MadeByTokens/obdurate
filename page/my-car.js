// The make, model and year of the car, as the user calls them. They are only for the searches.
import { t } from '../lang.js';

// makers: suggestions for the make. onChange() redraws what uses the name of the car.
function createMyCar({ dialog, button }, { store, makers, onChange }) {
  const inputs = Object.fromEntries([...dialog.querySelectorAll('input')].map((input) => [input.name, input]));
  const skip = dialog.querySelector('button[type=button]');
  let next = null; // what the user wanted to do when the form came up

  dialog.querySelector('datalist').append(...makers.map((maker) => new Option(maker, maker)));

  function open(after = null) {
    next = after;
    const name = store.carName() || {};
    for (const [key, input] of Object.entries(inputs)) input.value = name[key] || '';
    skip.textContent = after ? t('Skip') : t('Cancel');
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); // iOS before 15.4
  }
  function close() {
    if (dialog.close) dialog.close(); else dialog.removeAttribute('open');
    const go = next;
    next = null;
    if (go) go(); // still within the tap, which the browser wants for Bluetooth
  }

  dialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    store.nameCar(Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value.trim()])));
    onChange();
    close();
  });
  skip.addEventListener('click', () => { if (next) store.skipName(); close(); });
  button.addEventListener('click', () => open());

  return {
    show() {
      const name = store.carName();
      button.textContent = name ? t('Car: {car} (change)', { car: [name.year, name.make, name.model].filter(Boolean).join(' ') }) : t('Add the make, model and year of your car');
      button.hidden = false;
    },
    // Asks once for each car, then goes on. The user may skip it. Not while a file about another
    // car is open: the answer would be taken for the car of that file.
    first(go) { if (store.carName() || store.car.asked || !store.isOwnCar()) go(); else open(go); },
  };
}

export { createMyCar };
