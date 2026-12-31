// Takes the VIN, and the serial numbers of modules, out of a copy of the saved data, also where it hides in the raw answers of
// the car's modules. When in doubt it removes too much rather than too little. No page access.
import { parseMessages } from './messages.js';

const BLANK = 0x2a; // "*", which cannot occur in a VIN
// Questions whose whole answer is a VIN, and how many bytes come before it.
const VIN_READS = { '0902': 3, '1A90': 2, '22F190': 3 };
const PART = 7; // some modules keep only a part of the VIN,
const SERIAL = 6; // or only its end, which tells one car from another

// A run of 17 letters and digits that ends in four digits is taken for a VIN, whoever's it is.
const RUNS = /[A-HJ-NPR-Z0-9]+/g;
const looksLikeVin = (run) => run.length === 17 && /[A-Z]/.test(run) && /\d{4}$/.test(run);

// Removes the VINs from the raw frames of one answer. Returns `lines` itself if there is none.
function cleanLines(lines, cmd, extended, parts) {
  const isVin = cmd in VIN_READS;
  let found = false;
  // Each frame: { id, bytes }, or null for anything else, such as "NO DATA".
  const frames = lines.map((line) => {
    const m = line.replace(/\s/g, '').toUpperCase().match(/^(7[0-9A-F]{2}|18DAF1[0-9A-F]{2})((?:[0-9A-F]{2})+)[0-9A-F]?$/);
    return m && { id: m[1], bytes: m[2].match(/../g).map((b) => parseInt(b, 16)) };
  });
  // The frames of one message belong together, since a VIN is longer than a frame.
  const messages = [];
  const open = {};
  for (const frame of frames.filter(Boolean)) {
    const at = extended ? 1 : 0;
    const type = frame.bytes[at] >> 4;
    if (type !== 2 || !open[frame.id]) messages.push(open[frame.id] = { whole: type !== 2, bytes: [] });
    for (let i = at + (type === 1 ? 2 : 1); i < frame.bytes.length; i++) open[frame.id].bytes.push([frame, i]);
    if (type !== 1 && type !== 2) delete open[frame.id];
  }
  for (const { whole, bytes } of messages) {
    const text = String.fromCharCode(...bytes.map(([frame, i]) => frame.bytes[i]));
    const hide = (from, to) => {
      for (const [frame, i] of bytes.slice(from, to)) { frame.bytes[i] = BLANK; frame.changed = true; found = true; }
    };
    if (isVin && text.charCodeAt(0) !== 0x7f) hide(whole ? VIN_READS[cmd] : 0);
    for (const size of [PART, SERIAL]) {
      for (let i = 0; i + size <= text.length; i++) if (parts.has(text.slice(i, i + size))) hide(i, i + size);
    }
    for (const m of text.matchAll(RUNS)) if (looksLikeVin(m[0])) hide(m.index, m.index + 17);
  }
  const result = lines.map((line, n) => {
    const frame = frames[n];
    if (frame && frame.changed) {
      return [frame.id, ...frame.bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0'))].join(/\s/.test(line.trim()) ? ' ' : '');
    }
    if (!frame && isVin && /([0-9A-F]{2}\s?){3}/i.test(line)) { found = true; return '(removed)'; } // damaged on the way
    return line;
  });
  return found ? result : lines;
}

// known: VINs to look for. Returns { state, found }: a cleaned copy, and whether any was there.
function withoutVin(state, known = []) {
  const vins = known.filter(Boolean);
  const parts = new Set(vins.flatMap((vin) => [vin.slice(-SERIAL), ...Array.from({ length: vin.length - PART + 1 }, (_, i) => vin.slice(i, i + PART))]));
  let found = false;
  const cleanText = (text) => {
    let clean = text;
    for (const vin of vins) clean = clean.replace(new RegExp(vin.replace(/[^A-Z0-9]/gi, '.'), 'gi'), '*'.repeat(17));
    clean = clean.replace(RUNS, (run) => (looksLikeVin(run) ? '*'.repeat(17) : run));
    if (clean !== text) found = true;
    return clean;
  };
  const entries = (state.entries || []).map((e) => {
    const lines = cleanLines(e.lines || [], e.cmd, e.target.includes('/'), parts);
    if (lines === e.lines || !e.lines) return e;
    found = true;
    return { ...e, lines };
  });
  const copy = JSON.parse(JSON.stringify({ ...state, entries }, (key, value) => (typeof value === 'string' ? cleanText(value) : value)));
  return { state: copy, found };
}

// The two standard requests for the serial number of a module, the older and the newer one.
const SERIAL_READS = ['1A8C', '22F18C'];

// Takes the answers to those out. Only a clear refusal, or no answer at all, stays. Returns { state, found }.
function withoutSerials(state) {
  let found = false;
  const entries = (state.entries || []).map((e) => {
    if (!SERIAL_READS.includes(e.cmd) || !(e.lines || []).some((line) => /([0-9A-F]{2}\s?){3}/i.test(line))) return e;
    const messages = parseMessages(e.lines, e.target.includes('/'));
    if (messages.length === e.lines.length && messages.every(({ data }) => data[0] === 0x7f)) return e;
    found = true;
    return { ...e, lines: ['(removed)'] };
  });
  return { state: found ? { ...state, entries } : state, found };
}

export { withoutSerials, withoutVin };
