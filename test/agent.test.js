import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { root, json, carFile } from './texts.js';
import { buildProfile } from '../cars.js';
import { agentTools, explainCode, offerTools } from '../page/agent.js';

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

test('explain_trouble_code forwards optional module parameter', async () => {
  const calls = [];
  const tool = agentTools({
    read: () => '',
    explain: async (code, module) => { calls.push([code, module]); return { code, module }; },
  }).find((x) => x.name === 'explain_trouble_code');
  assert.deepEqual(await tool.execute({ code: ' c1541 ', module: ' 7B0 ' }), { code: 'C1541', module: '7B0' });
  assert.deepEqual(await tool.execute({ code: 'p0420' }), { code: 'P0420', module: null });
  assert.deepEqual(calls, [['C1541', '7B0'], ['P0420', null]]);
});

test('explainCode prefers make overrides over OBDex and falls back for guides', async () => {
  let guidesLoaded = 0;
  const profile = {
    ...buildProfile(carFile('common'), carFile('toyota')),
    moduleCodes: {
      'ABS / stability': { C0205: 'Front left wheel speed sensor', C1541: 'ABS meaning' },
      'Power steering': { C1541: ['EPS meaning A', 'EPS meaning B'] },
    },
    async loadGuides() { guidesLoaded += 1; return false; },
  };
  const data = {
    C0205: { title: 'Stop Lamp Switch Circuit', causes: [{ rating: 'high', text: 'Switch' }] },
    P0420: { title: 'Catalyst efficiency', causes: [{ rating: 'high', text: 'Catalyst' }] },
  };
  const codeTexts = {
    load: async () => false,
    explain: (code) => data[code] || null,
    details: async (code) => (data[code] ? { text: 'Details', sources: ['https://example.com'] } : null),
  };
  const abs = await explainCode('C0205', '7B0', profile, codeTexts);
  assert.deepEqual([abs.from, abs.maker, abs.module, abs.title], ['obdurate', 'Toyota', 'ABS / stability', 'Front left wheel speed sensor']);
  const absLower = await explainCode('C0205', '7b0', profile, codeTexts);
  assert.equal(absLower.title, 'Front left wheel speed sensor');
  const absByName = await explainCode('C0205', 'abs / stability', profile, codeTexts);
  assert.equal(absByName.title, 'Front left wheel speed sensor');
  const absNoMod = await explainCode('C0205', null, profile, codeTexts);
  assert.deepEqual([absNoMod.from, absNoMod.module, absNoMod.title], ['obdurate', 'ABS / stability', 'Front left wheel speed sensor']);
  const ambiguous = await explainCode('C1541', null, profile, codeTexts);
  assert.equal(ambiguous.from, 'obdurate');
  assert.deepEqual(ambiguous.byModule, { 'ABS / stability': ['ABS meaning'], 'Power steering': ['EPS meaning A', 'EPS meaning B'] });
  assert.equal(await explainCode('C1541', '7C4', profile, codeTexts), null);
  const cat = await explainCode('P0420', '7DF', profile, codeTexts);
  assert.deepEqual([cat.from, cat.title], ['OBDex', 'Catalyst efficiency']);
  const guide = await explainCode('C1405', '7B0', profile, codeTexts);
  assert.equal(guide.from, 'obdurate');
  assert.match(guide.title, /^Front right wheel speed sensor/);
  assert.ok(guidesLoaded >= 8);
});

test('explainCode uses real Toyota moreCodes data with module awareness', async () => {
  const realToyota = buildProfile(carFile('common'), carFile('toyota'));
  const data = {
    C0205: { title: 'Stop Lamp Switch Circuit', causes: [{ rating: 'high', text: 'Switch' }] },
    P0420: { title: 'Catalyst efficiency', causes: [{ rating: 'high', text: 'Catalyst' }] },
  };
  const codeTexts = {
    load: async () => false,
    explain: (code) => data[code] || null,
    details: async (code) => (data[code] ? { text: 'Details', sources: ['https://example.com'] } : null),
  };
  const c0205Abs = await explainCode('C0205', '7B0', realToyota, codeTexts);
  assert.deepEqual([c0205Abs.from, c0205Abs.module, c0205Abs.title], ['obdurate', 'ABS / stability', 'Front Speed Sensor LH Circuit']);
  const c0205NoMod = await explainCode('C0205', null, realToyota, codeTexts);
  assert.deepEqual([c0205NoMod.from, c0205NoMod.module, c0205NoMod.title], ['obdurate', 'ABS / stability', 'Front Speed Sensor LH Circuit']);
  const c1541NoMod = await explainCode('C1541', null, realToyota, codeTexts);
  assert.equal(c1541NoMod.from, 'obdurate');
  assert.deepEqual(Object.keys(c1541NoMod.byModule).sort(), ['ABS / stability', 'Power steering']);
  const c1541Eps = await explainCode('C1541', '7A1', realToyota, codeTexts);
  assert.deepEqual([c1541Eps.from, c1541Eps.module, c1541Eps.title], ['obdurate', 'Power steering', 'Vehicle Speed Signal']);
  const b1412NoMod = await explainCode('B1412', null, realToyota, codeTexts);
  assert.deepEqual([b1412NoMod.from, b1412NoMod.module, b1412NoMod.title], ['obdurate', 'Air conditioning', 'Ambient Temperature Sensor Circuit']);
  const cat = await explainCode('P0420', '7DF', realToyota, codeTexts);
  assert.deepEqual([cat.from, cat.title], ['OBDex', 'Catalyst efficiency']);
});
