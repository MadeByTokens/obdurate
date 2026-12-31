// Puts new elements on the page. Texts always stay text: nothing here becomes HTML.
function add(parent, tag, text = '', className = '') {
  const element = parent.appendChild(document.createElement(tag));
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function addButton(parent, text, action, className = '') {
  const button = add(parent, 'button', text, className);
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

export { add, addButton };
