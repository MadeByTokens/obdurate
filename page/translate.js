// Puts the page itself in the language in use: elements marked with data-t, by their
// English content, and the attributes named in data-t-attr.
import { t, currentLanguage } from '../lang.js';

const english = new WeakMap(); // element: its English text, or { source, tags }
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plain = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The content as it is written in index.html, which is the key in lang/*.json, and the empty
// elements in it by their opening tag, such as <strong>.
function readMarkup(element) {
  const tags = new Map();
  const write = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return escape(node.data);
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const name = node.localName;
    const tag = `<${name}${[...node.attributes].map((a) => ` ${a.name}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('')}>`;
    tags.set(tag, node.cloneNode(false));
    return `${tag}${[...node.childNodes].map(write).join('')}</${name}>`;
  };
  const source = [...element.childNodes].map(write).join('').replace(/\s+/g, ' ').trim();
  return { source, tags };
}

// Fills the element with a translation. Only copies of its own English elements are used, so a
// translation cannot bring in others, or another address for a link: that would show as text.
function fillIn(element, text, tags) {
  element.textContent = '';
  let at = element;
  for (const part of text.split(/(<[^>]+>)/)) {
    if (tags.has(part)) {
      const child = tags.get(part).cloneNode(false);
      at.append(child);
      at = child;
    } else if (at !== element && part === `</${at.localName}>`) at = at.parentNode;
    else if (part) at.append(plain(part));
  }
}

function translatePage(document) {
  document.documentElement.lang = currentLanguage();
  for (const element of document.querySelectorAll('[data-t]')) {
    if (!english.has(element)) english.set(element, readMarkup(element));
    const { source, tags } = english.get(element);
    fillIn(element, t(source), tags);
  }
  for (const element of document.querySelectorAll('[data-t-attr]')) {
    const name = element.dataset.tAttr;
    if (!english.has(element)) english.set(element, element.getAttribute(name));
    element.setAttribute(name, t(english.get(element)));
  }
}

export { translatePage };
