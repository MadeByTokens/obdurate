import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { root, json } from './texts.js';
import { agentTools, offerTools } from '../page/agent.js';

test('llms.txt points only to files that exist, and describes them correctly', () => {
  const text = fs.readFileSync(path.join(root, 'llms.txt'), 'utf8');
  const links = [...text.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]).filter((l) => !/^https:/.test(l));
  assert.ok(links.length > 8);
  for (const link of links) assert.ok(fs.existsSync(path.join(root, link.replace(/\?.*/, ''))), link);
  assert.deepEqual(Object.keys(json('codes/details/P042.json').P0420), ['text', 'sources']);
  const [title, causes] = json('codes/short/P04.json').P0420;
  assert.ok(typeof title === 'string' && causes[0].length === 2);
  for (const { name } of agentTools({})) assert.ok(text.includes(name), name);
});

test('a browser without agent tools is left alone', async () => {
  assert.equal(await offerTools(undefined, []), false);
});
