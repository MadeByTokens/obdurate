import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { root } from './texts.js';

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
// Files that are, or could be, in the repository; ignored ones are not.
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter((f) => f && fs.existsSync(path.join(root, f)));
const isDocument = (f) => /\.(md|txt)$|^LICENSE$/.test(f);
// The name GitHub gives to a heading.
const anchors = (file) => [...read(file).matchAll(/^#+ (.+)$/gm)]
  .map(([, h]) => h.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-'));

// { to, anchor } of every link to this repository.
const linksIn = (file) => [...read(file).matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((l) => !/^[a-z]+:/.test(l))
  .map((l) => {
    const [, name, anchor] = l.match(/^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/);
    return { to: name ? path.normalize(path.join(path.dirname(file), name)).replace(/\/$/, '') : file, anchor };
  });

test('every link in the documents leads somewhere', () => {
  for (const file of files.filter(isDocument)) {
    for (const { to, anchor } of linksIn(file)) {
      assert.ok(to === '.' || files.some((f) => f === to || f.startsWith(`${to}/`)), `${file} links to ${to}, which is not here`);
      if (anchor) assert.ok(anchors(to).includes(anchor), `${file} links to #${anchor}, which is no heading of ${to}`);
    }
  }
});

test('every document and script can be reached from the README', () => {
  const reached = new Set(['README.md']);
  for (const file of reached) { // grows while it runs
    if (files.includes(file) && isDocument(file)) linksIn(file).forEach(({ to }) => reached.add(to));
  }
  const lost = files.filter((f) => !reached.has(f)
    // A script can also be in a linked folder; a document needs a link of its own.
    && (isDocument(f) || (f.endsWith('.js') && !reached.has(path.dirname(f)) && !f.startsWith('test/'))));
  assert.deepEqual(lost, []);
  const readme = read('README.md');
  const unnamed = files.filter((f) => /^(page|tools)\/[^/]+$/.test(f) && !f.endsWith('.css') && !readme.includes(`\`${path.basename(f)}\``) && !readme.includes(`\`${f}\``));
  assert.deepEqual(unnamed, [], 'not named in README.md');
});

test('only the source code tells the words of the first screen, and search engines are asked to stay away', () => {
  const [, words] = read('obd-ble.js').match(/ENTRY_WORDS = '([^']+)'/);
  for (const file of [...files.filter(isDocument), 'index.html', 'page/gate.js']) assert.ok(!read(file).toLowerCase().includes(words), file);
  assert.match(read('index.html'), /<meta name="robots" content="noindex/);
  assert.match(read('index.html'), /<body class="locked">/);
});

test('the README names every make, and the credits every make with values from OBDb', () => {
  for (const [name, { maker }] of Object.entries(JSON.parse(read('cars/index.json')))) {
    assert.ok(read('README.md').includes(maker), `README.md does not name ${maker}`);
    if (!/^obdb\//.test(JSON.parse(read(`cars/${name}.json`)).more || '')) continue;
    for (const file of ['CREDITS.md', 'credits.json']) assert.ok(read(file).includes(maker), `${file} does not name ${maker}`);
  }
});
