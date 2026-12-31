// Compares cars/obdb/<make>.json with the replies that OBDb members recorded from their cars.
//   node tools/check-obdb.js toyota DIR    DIR holds clones of the OBDb repositories
// For each value: how many cars (model and year) gave a reply of a length we accept, the range
// of the decoded values, and the lengths we leave out. A value under 5 cars is an error.
// It shows that the replies fit, not that a workshop tool shows the same number.
import fs from 'node:fs';
import path from 'node:path';
import { parseMessages } from '../messages.js';
import { decode } from '../cars.js';

const [make, dir] = process.argv.slice(2);
const { values } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `../cars/obdb/${make}.json`), 'utf8'));
const replies = new Map(values.map((v) => [`${v.module} ${v.read}`, []]));

for (const model of fs.readdirSync(dir)) {
  const cases = path.join(dir, model, 'tests/test_cases');
  if (!fs.existsSync(cases)) continue;
  for (const year of fs.readdirSync(cases)) {
    const commands = path.join(cases, year, 'commands');
    if (!fs.existsSync(commands)) continue;
    for (const file of fs.readdirSync(commands)) {
      const [, module, read] = file.match(/^(7..|DA..)(?:\.\w+)?\.([0-9A-F]+)/) || [];
      const list = replies.get(`${module} ${read}`);
      if (!list) continue;
      const id = module.startsWith('DA') ? `18DAF1${module.slice(2)}` : (parseInt(module, 16) + 8).toString(16).toUpperCase();
      for (const part of fs.readFileSync(path.join(commands, file), 'utf8').split('response:').slice(1)) {
        const frames = (part.match(/\b(7|18DAF1)[0-9A-F]{4,18}\b/g) || []).filter((f) => f.startsWith(id));
        const m = parseMessages(frames.map((f) => [id, ...f.slice(id.length).match(/../g)].join(' ')))[0];
        if (m && m.data[0] === parseInt(read.slice(0, 2), 16) + 0x40) list.push({ car: `${model} ${year}`, bytes: m.data.slice(read.length / 2) });
      }
    }
  }
}

for (const v of values) {
  const all = replies.get(`${v.module} ${v.read}`);
  const good = all.map(({ car, bytes }) => ({ car, row: decode(v, bytes) })).filter((x) => x.row);
  const cars = new Set(good.map((x) => x.car)).size;
  const numbers = good.map((x) => x.row.value);
  const left = [...new Set(all.map((x) => x.bytes.length).filter((n) => ![v.size].flat().includes(n)))];
  console.log(`${cars < 5 ? 'TOO FEW ' : ''}${v.id}: ${cars} cars, ${good.length} replies, `
    + `${Math.min(...numbers).toFixed(2)} to ${Math.max(...numbers).toFixed(2)} ${v.unit}${left.length ? `; other lengths: ${left.join(', ')}` : ''}`);
  if (cars < 5) process.exitCode = 1;
}
