// Splits OBDex into small files, so that the page loads only what it needs.
//   node tools/import-codes.js <OBDex generic.min.json>
// Where to get it: codes/README.md. Texts are data: nothing from them is run.
import fs from 'node:fs';
import path from 'node:path';
import { withoutJudgement } from './judgement.js';

const [obdex] = process.argv.slice(2);
if (!obdex) { console.error('usage: node tools/import-codes.js <OBDex file>'); process.exit(1); }
const out = path.join(import.meta.dirname, '../codes');
const CODE = /^[PCBU][0-3][0-9A-F]{3}$/;

const text = (value) => { if (typeof value !== 'string' || !value) throw new Error(`Not a text: ${value}`); return value; };
const rating = (value) => { if (!['high', 'medium', 'low'].includes(value)) throw new Error(`Not a rating: ${value}`); return value; };

// The start of a code names its file: `length` characters of it.
function write(folder, length, list) {
  const blocks = {};
  for (const [code, data] of list) {
    if (!CODE.test(code)) throw new Error(`Not a code: ${code}`);
    (blocks[code.slice(0, length)] ||= {})[code] = data;
  }
  fs.rmSync(path.join(out, folder), { recursive: true, force: true });
  fs.mkdirSync(path.join(out, folder), { recursive: true });
  for (const [name, data] of Object.entries(blocks)) {
    fs.writeFileSync(path.join(out, folder, `${name}.json`), `${JSON.stringify(data)}\n`);
  }
  return Object.keys(blocks).sort();
}

const all = JSON.parse(fs.readFileSync(obdex, 'utf8'));
const cause = (c) => [rating(c.likelihood), text(c.label.en).replace(/^Harmless entry/, 'Entry').replace(/as harmless history/, 'as history')];
const short = write('short', 3, all.map((e) => [e.code, [text(e.title.en), (e.common_causes || []).map(cause)]]));
const details = write('details', 4, all.map((e) => {
  const sources = e.sources.filter((s) => s.startsWith('https://'));
  if (!sources.length) throw new Error(`${e.code} names no source`);
  return [e.code, { text: withoutJudgement(text(e.description.en)), sources }];
}));

// Which files exist, so that the app never asks for one that does not.
fs.writeFileSync(path.join(out, 'index.json'), `${JSON.stringify({ short, details })}\n`);
