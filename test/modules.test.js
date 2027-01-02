import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './texts.js';

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const importsOf = (file) => [...read(file).matchAll(/^import .* from '([^']+)';$/gm)].map((m) => path.join(path.dirname(file), m[1]));

test('the page lists every file that the app imports, and no other', () => {
  // Otherwise the browser finds it late, and the start takes longer.
  const listed = [...read('index.html').matchAll(/<script type="module" src="([^"]+)">/g)].map((m) => m[1]);
  const used = new Set();
  const walk = (file) => { if (!used.has(file)) { used.add(file); importsOf(file).forEach(walk); } };
  walk('page/app.js');
  assert.deepEqual([...listed].sort(), [...used].sort());
  assert.equal(new Set(listed).size, listed.length);
});

test('no two files need each other', () => {
  const walk = (file, before) => {
    assert.ok(!before.includes(file), [...before, file].join(' > '));
    importsOf(file).forEach((next) => walk(next, [...before, file]));
  };
  walk('page/app.js', []);
});

test('the tools still find what they import', async () => {
  // Running them needs downloads, so only their imports are checked.
  for (const file of fs.readdirSync(path.join(root, 'tools')).filter((f) => f.endsWith('.js'))) {
    for (const [, names, from] of read(`tools/${file}`).matchAll(/^import \{ ([^}]+) \} from '(\.[^']+)';$/gm)) {
      const found = await import(path.join(root, 'tools', from));
      for (const name of names.split(', ')) assert.ok(name in found, `tools/${file}: ${name}`);
    }
  }
});

test('the page version matches package.json and package-lock.json', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.ok(read('index.html').includes(`<span id="versionNumber">v${pkg.version}</span>`));
});
