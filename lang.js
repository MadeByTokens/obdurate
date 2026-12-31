// The languages of the app. The English text is the key: a text without a translation is
// shown in English, and everything that gets saved stays in English. No page access here.
//   msg('Module {n}', { n })  a text to show later; as a string it is English
//   t(message or text)        the same in the language in use
//   translator(texts)         a t() for another language than the page's
// How to add a language: lang/README.md
let code = 'en';
let dictionary = new Map();

// Replaces {name} and the like by the values.
const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));

class Message {
  constructor(text, values) { Object.assign(this, { text, values }); }
  toString() { return fill(this.text, this.values); }
  toJSON() { return String(this); }
}
const msg = (text, values) => new Message(text, values);

// Values can be messages or known texts too, such as the name of a module.
function translate(words, message, values) {
  if (message instanceof Message) return translate(words, message.text, message.values);
  const own = values && Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' ? v : translate(words, v)]));
  return fill(words.get(String(message)) || String(message), own);
}
const t = (message, values) => translate(dictionary, message, values);
const translator = (texts) => {
  const words = new Map(Object.entries(texts));
  return (message, values) => translate(words, message, values);
};

// A reading: words are translated, numbers get the decimal sign of the language.
const reading = (text) => (/^-?\d+\.\d+ /.test(text) && 1.5.toLocaleString(code).includes(',') ? text.replace('.', ',') : t(text));

// An error the user will see. `message` is English, `said` can be translated.
class Failure extends Error {
  constructor(text, values) {
    super(fill(text, values));
    this.said = msg(text, values);
  }
}

// The file with a language's texts for a guide file.
const guideTexts = (file, wanted) => `cars/${file.replace('guides/', `guides/${wanted}/`)}`;

// The first of the user's languages that the app has, or English.
const choose = (wanted, available) => wanted.map((w) => w.toLowerCase().split('-')[0]).find((w) => available.includes(w)) || 'en';

// All texts of a language: the app's, those of each car file, and those of the guide files
// in use, such as 'guides/common'.
async function load(read, wanted, guideFiles = []) {
  if (wanted === 'en') return {};
  const names = ['common', ...Object.keys(await read('cars/index'))];
  return Object.assign({}, ...await Promise.all([`lang/${wanted}`, ...names.map((n) => `cars/${wanted}/${n}`), ...guideFiles.map((n) => guideTexts(n, wanted))].map(read)));
}

// The language in use, as a two-letter code.
const currentLanguage = () => code;
function use(name, texts = {}) { code = name; dictionary = new Map(Object.entries(texts)); }
// More texts of a language; they are ignored if it is no longer the one in use.
function add(name, texts) { if (name === code) for (const [english, own] of Object.entries(texts)) dictionary.set(english, own); }

export { fill, msg, t, translator, reading, Failure, choose, load, guideTexts, currentLanguage, use, add };
