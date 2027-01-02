// Collects every English text that needs a translation: from the code, the page, and each
// car file. `node test/texts.js fr` lists what a language still lacks.
import fs from 'node:fs';
import path from 'node:path';
import { withMore, withMoreCodes } from '../cars.js';
import { guideTexts as guideFile } from '../lang.js';

const root = path.join(import.meta.dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const json = (name) => (fs.existsSync(path.join(root, name)) ? JSON.parse(read(name)) : {});

function appTexts() {
  const files = ['', 'page'].flatMap((dir) => fs.readdirSync(path.join(root, dir))
    .filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f)));
  const found = [];
  for (const file of files.filter((f) => f !== 'lang.js')) {
    for (const [, quoted] of read(file).matchAll(/\b(?:t|msg|StopScan|Failure)\(\s*('(?:[^'\\\n]|\\.)+'|"[^"\n]+")/g)) {
      found.push(quoted.slice(1, -1).replace(/\\'/g, "'"));
    }
  }
  const html = read('index.html');
  for (const [, , text] of html.matchAll(/<(\w+)[^>]* data-t>([^]*?)<\/\1>/g)) found.push(text.replace(/\s+/g, ' ').trim());
  for (const [tag, name] of html.matchAll(/<[^>]* data-t-attr="([\w-]+)"[^>]*>/g)) found.push(tag.match(new RegExp(` ${name}="([^"]*)"`))[1]);
  found.push(...json('credits.json').map((c) => c.use));
  return [...new Set(found)];
}

const tidy = (texts) => [...new Set(texts.filter((x) => x && !/^\d+$/.test(x)))];

function guideTexts(guides) {
  const words = guides.flatMap((g) => {
    const used = new Set(JSON.stringify([g.title, g.steps, Object.values(g.codes).map((c) => c.meaning)]).match(/\{\w+\}/g) || []);
    const inIds = new Set(Object.values(g.steps).flatMap((s) => `${s.read} ${s.watch}`.match(/\{\w+\}/g) || []));
    return Object.values(g.codes).flatMap((c) => [c.meaning, ...Object.entries(c).filter(([k]) => used.has(`{${k}}`) && !inIds.has(`{${k}}`)).map(([, v]) => v)]);
  });
  const steps = guides.flatMap((g) => Object.values(g.steps)
    .flatMap((s) => ['ask', 'help', 'warn', 'result', 'others', 'next', 'shop', 'source'].map((k) => s[k])));
  return tidy([...guides.flatMap((g) => [g.title, g.symptom, g.unchecked]), ...words, ...steps]);
}

const codeStrings = (map) => Object.values(map || {}).flat();
const carTexts = (car) => tidy([
  ...Object.values(car.modules).map((m) => m.name),
  ...car.values.flatMap((v) => [v.name, v.on, v.off]),
  ...codeStrings(car.codes),
  ...Object.values(car.moduleCodes || {}).flatMap(codeStrings),
]);

// A car file together with the one it names in `more`.
function carFile(name) {
  const car = { ...json('cars/index.json')[name], ...json(`cars/${name}.json`) };
  if (typeof car.guides === 'string') car.guides = json(`cars/${car.guides}.json`);
  const withData = car.more ? withMore(car, json(`cars/${car.more}.json`)) : car;
  return car.moreCodes ? withMoreCodes(withData, json(`cars/${car.moreCodes}.json`)) : withData;
}

// [{ file, texts }]: which texts belong in which file of a language
const needed = (language) => [
  { file: `lang/${language}.json`, texts: appTexts() },
  ...['common', ...Object.keys(json('cars/index.json'))].flatMap((name) => {
    const { guides } = json(`cars/${name}.json`);
    const car = { file: `cars/${language}/${name}.json`, texts: carTexts(carFile(name)) };
    if (typeof guides === 'string') return [car, { file: `${guideFile(guides, language)}.json`, texts: guideTexts(json(`cars/${guides}.json`)) }];
    return [{ ...car, texts: [...new Set([...car.texts, ...guideTexts(guides)])] }];
  }),
];

if (process.argv[1] === import.meta.filename) {
  for (const { file, texts } of needed(process.argv[2])) {
    const have = json(file);
    console.log(file, JSON.stringify(texts.filter((x) => !have[x]), null, 1));
  }
}
export { carTexts, needed, json, carFile, root };
