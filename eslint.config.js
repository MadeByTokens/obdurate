// Only rules that find mistakes or risks. `npm run lint` needs `npm ci` once; the app itself
// uses nothing from it.
const names = (text) => Object.fromEntries(text.split(/\s+/).map((name) => [name, 'readonly']));
const both = names('globalThis console setTimeout clearTimeout URL TextEncoder TextDecoder structuredClone fetch Response');
const page = names('window document navigator location localStorage indexedDB alert confirm performance AudioContext Option Blob File Event EventTarget CustomEvent getComputedStyle addEventListener URLSearchParams caches');
const node = names('require module process __dirname Buffer');

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none' }],
  'no-var': 'error',
  'prefer-const': 'error',
  eqeqeq: 'error',
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-dupe-keys': 'error',
  'no-unreachable': 'error',
  'no-fallthrough': 'error',
  'no-self-assign': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-unsafe-finally': 'error',
  'valid-typeof': 'error',
};
// Functions stay small enough to read. The numbers can go down, not up.
const small = { complexity: ['error', 20], 'max-depth': ['error', 4] };
// What only one file may do, so that this file is the only one to check for it.
const props = (names, message, object) => names.split(' ').map((property) => ({ ...(object && { object }), property, message }));
const HTML = [...props('innerHTML outerHTML insertAdjacentHTML', 'Text from a car, a file or a user must never become HTML. Use textContent.'), ...props('write', 'Use textContent.', 'document')];
const CLEAR = props('sendClear', 'Only clear.js clears codes: it saves them and warns first.');
const ADAPTER = props('gatt requestDevice writeValue writeValueWithResponse writeValueWithoutResponse', 'Only obd-ble.js talks to the adapter: it has the list of allowed commands.');
const SEND = props('sendBeacon', 'The app sends nothing to the internet.');
const forbid = (...lists) => ({ 'no-restricted-properties': ['error', ...lists.flat()] });
// Older iPhones (before iOS 16.4) stop at a regular expression that looks behind.
const lookbehind = { selector: 'Literal[regex.pattern=/\\(\\?<[=!]/]', message: 'Older iPhones cannot read (?<= or (?<!.' };
// The files outside page/ work without a page, so that they can be tested and reused alone.
const noPage = [
  { selector: 'Identifier[name="globalThis"]', message: 'This file works without a page. Take what you need as an argument.' },
  { selector: 'ImportDeclaration[source.value=/page\\//]', message: 'Files outside page/ must not need those in page/.' },
  { selector: 'ImportExpression', message: 'Import at the top, so that the page can list the file.' },
];
const core = names('console setTimeout clearTimeout URL TextEncoder TextDecoder structuredClone');

const module = { ecmaVersion: 2022, sourceType: 'module' };
export default [
  { ignores: ['node_modules/', 'gitignored_stuff/'] },
  { files: ['*.js', 'page/*.js'], rules: { ...rules, ...small, ...forbid(HTML, CLEAR, ADAPTER, SEND), 'no-restricted-syntax': ['error', lookbehind] } },
  { files: ['*.js'], ignores: ['sw.js', 'demo-car.js', 'eslint.config.js'], languageOptions: { ...module, globals: core }, rules: { 'no-restricted-syntax': ['error', lookbehind, ...noPage] } },
  { files: ['page/*.js'], languageOptions: { ...module, globals: { ...core, ...page } } },
  { files: ['obd-ble.js', 'session.js'], languageOptions: { globals: names('navigator') } }, // for the Bluetooth default and the browser's name
  { files: ['page/offline.js', 'sw.js'], languageOptions: { ...module, globals: { ...both, ...page } } }, // the only ones that download
  { files: ['sw.js'], languageOptions: { sourceType: 'script' } }, // browsers want it so
  { files: ['clear.js'], rules: forbid(HTML, ADAPTER, SEND) },
  { files: ['obd-ble.js'], rules: forbid(HTML, CLEAR, SEND) },
  { files: ['page/translate.js'], languageOptions: { globals: names('Node') } },
  // The simulated car is a long list of answers, and plays the adapter's part.
  { files: ['demo-car.js'], languageOptions: { ...module, globals: { ...core, ...names('Event EventTarget') } }, rules: { complexity: 'off', ...forbid(HTML, CLEAR, SEND) } },
  { files: ['eslint.config.js', 'test/**/*.js', 'tools/*.js'], languageOptions: { ...module, globals: { ...both, ...page, ...node, WebSocket: 'readonly' } }, rules },
  // The scenarios run in the page, with the shortcuts of test/page/helpers.js.
  { files: ['test/page.test.js'], languageOptions: { globals: { ...names('innerHeight scrollTo scrollY q fake until untilStored finished asked saved row codesText unfoldCodes press pressStored startRecording isReadOnly use vinOf translatePage HTMLAnchorElement NodeFilter DataTransfer DOMParser'), answer: 'writable' } } },
  { files: ['test/page/before.js'], languageOptions: { sourceType: 'script' } },
];
