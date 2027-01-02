// Extracts Toyota-specific trouble code texts into cars/codes/toyota.json (English only).
//   node tools/import-toyota-codes.js <toyota-codes.json>
// Keeps codes missing from OBDex or where Toyota assigns a different meaning than OBDex.
import fs from 'node:fs';
import path from 'node:path';

const [inputPath] = process.argv.slice(2);
if (!inputPath) { console.error('usage: node tools/import-toyota-codes.js <toyota-codes.json>'); process.exit(1); }

const root = path.join(import.meta.dirname, '..');
const CODE = /^[PCBU][0-3][0-9A-F]{3}$/;
const OBDEX_CONFLICTS = new Set(['C0200', 'C0205', 'C0246', 'C0273', 'C0279']);
const ABOUT = 'Toyota code texts from ghidra_rh850 (MIT), for codes missing from OBDex or with a different meaning on Toyota. English only.';

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function loadObdex() {
  const dir = path.join(root, 'codes/short');
  const obdex = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    Object.assign(obdex, readJson(path.join(dir, file)));
  }
  return obdex;
}

function loadExcludedCodes() {
  const toyota = readJson(path.join(root, 'cars/toyota.json'));
  const guides = [
    ...readJson(path.join(root, 'cars/guides/common.json')),
    ...readJson(path.join(root, 'cars/guides/toyota.json')),
  ];
  return new Set([
    ...guides.flatMap((g) => Object.keys(g.codes || {})),
    ...Object.keys(toyota.codes || {}),
    ...Object.values(toyota.moduleCodes || {}).flatMap((map) => Object.keys(map)),
  ]);
}

function cleanMeanings(code, raw) {
  if (!Array.isArray(raw)) throw new Error(`${code}: meanings must be an array`);
  return [...new Set(raw.map((s) => String(s).trim()).filter((s) => s && s !== code))];
}

function filterModuleCodes(inputModules, excluded, obdex) {
  const moduleCodes = {};
  for (const [mod, map] of Object.entries(inputModules)) {
    const entries = {};
    for (const code of Object.keys(map).sort()) {
      if (!CODE.test(code)) throw new Error(`Not a code: ${code}`);
      const cleaned = cleanMeanings(code, map[code]);
      if (!cleaned.length || excluded.has(code)) continue;
      if (Object.prototype.hasOwnProperty.call(obdex, code) && !OBDEX_CONFLICTS.has(code)) continue;
      entries[code] = cleaned.length === 1 ? cleaned[0] : cleaned;
    }
    if (Object.keys(entries).length) moduleCodes[mod] = entries;
  }
  return moduleCodes;
}

function formatCompact(about, moduleCodes) {
  const mods = Object.entries(moduleCodes);
  const lines = ['{', `  "about": ${JSON.stringify(about)},`, '  "moduleCodes": {'];
  mods.forEach(([mod, entries], mi) => {
    lines.push(`    ${JSON.stringify(mod)}: {`);
    const pairs = Object.entries(entries);
    pairs.forEach(([code, value], ci) => {
      lines.push(`      ${JSON.stringify(code)}: ${JSON.stringify(value)}${ci < pairs.length - 1 ? ',' : ''}`);
    });
    lines.push(`    }${mi < mods.length - 1 ? ',' : ''}`);
  });
  lines.push('  }', '}', '');
  return lines.join('\n');
}

const input = readJson(inputPath);
const moduleCodes = filterModuleCodes(input.modules, loadExcludedCodes(), loadObdex());
const outFile = path.join(root, 'cars/codes/toyota.json');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, formatCompact(ABOUT, moduleCodes));

const counts = Object.fromEntries(Object.entries(moduleCodes).map(([m, e]) => [m, Object.keys(e).length]));
const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
console.log(`Wrote ${outFile}: ${total} entries`, counts);
