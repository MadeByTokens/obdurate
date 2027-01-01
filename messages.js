// Reads the raw frames that come back from the car: messages, trouble codes and the VIN.
// Only text in and data out: nothing here talks to the car.
const hex = (n, width = 2) => n.toString(16).toUpperCase().padStart(width, '0');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// Some makes give their modules long (29-bit) addresses: 18DA10F1 asks module 10, and it
// answers as 18DAF110. The app calls that module DA10.
const isLong = (target) => target.startsWith('DA');

// Joins CAN frames ("7E8 06 41 00 ...") into whole messages: [{id, data: [bytes]}].
// With extended addressing the first data byte is the module's sub-address.
function parseMessages(lines, extended = false) {
  const done = [];
  const open = {};
  for (const line of lines) {
    const text = line.replace(/\s/g, '').toUpperCase();
    const [, head, body] = text.match(/^(7[0-9A-F]{2}|18DAF1[0-9A-F]{2})((?:[0-9A-F]{2})+)$/) || [];
    if (!head) continue;
    const id = head.length === 3 ? head : `DA${head.slice(6)}`;
    const bytes = body.match(/../g).map((b) => parseInt(b, 16));
    if (extended) bytes.shift();
    if (!bytes.length) continue;
    const type = bytes[0] >> 4;
    if (type === 0) {
      const size = bytes[0] & 15;
      // A frame shorter than it claims was cut off on the way: not an answer.
      if (size && bytes.length > size) done.push({ id, data: bytes.slice(1, 1 + size) });
    } else if (type === 1) {
      open[id] = { id, size: ((bytes[0] & 15) << 8) | bytes[1], data: bytes.slice(2) };
    } else if (type === 2 && open[id]) {
      open[id].data.push(...bytes.slice(1));
    }
    const m = open[id];
    if (m && m.data.length >= m.size) {
      done.push({ id, data: m.data.slice(0, m.size) });
      delete open[id];
    }
  }
  return done;
}

// Codes from a 03/07/0A/13 reply: [service, count, hi, lo, hi, lo, ...], or from a 1902
// reply: [59, 2, mask, hi, lo, detail, status, ...]. Some modules list every code they know
// there, so only those with one of the `wanted` status bits count: 1 = present now,
// 4 = pending, 8 = confirmed.
function parseCodes(messages, wanted = 0x0d) {
  const codes = new Set();
  const add = (hi, lo) => codes.add('PCBU'[hi >> 6] + hex(((hi & 63) << 8) | lo, 4));
  for (const { data } of messages) {
    if (data[0] === 0x59 && data[1] === 2) {
      for (let i = 3; i + 3 < data.length; i += 4) if (data[i + 3] & wanted && (data[i] || data[i + 1])) add(data[i], data[i + 1]);
    }
    if (![0x43, 0x47, 0x4a, 0x53].includes(data[0])) continue;
    for (let i = 2; i + 1 < data.length; i += 2) {
      if (data[i] || data[i + 1]) add(data[i], data[i + 1]);
    }
  }
  return [...codes];
}

// The standard engine codes: which request lists which kind. They are asked of 7DF, which
// means every module that has any.
const STANDARD = '7DF';
// A module: "7E0", "750/40" (with a sub-address), or "DA10" on the long addresses.
const isAddress = (target) => /^(7[0-9A-F]{2}(\/[0-9A-F]{2})?|DA[0-9A-F]{2})$/.test(target);
const KINDS = { stored: '03', pending: '07', permanent: '0A' };
const CODE_READS = ['13', '1380', '1381', '1382'];
// The newer standard way, for modules that do not know the one above.
const NEW_CODE_READ = '19020D';
const readsCodes = (target, cmd) => /^1902/.test(cmd) || (!isLong(target) && CODE_READS.includes(cmd));
// Such modules are cleared in the newer way too. raw: { command: [replies in hex] }
const isNewKind = (raw) => ((raw && raw[NEW_CODE_READ]) || []).some((m) => m.startsWith('59'));
const refusal = (messages) => {
  const m = messages.find(({ data }) => data[0] === 0x7f);
  return m ? m.data[2] : null;
};

// replies: { command: messages }. 1381 lists the faults present now and 1382 past ones.
// Modules without 1381 do not say which is which: then active is null.
function codeReport(replies) {
  const all = Object.values(replies).flatMap(parseCodes);
  const listed = replies[NEW_CODE_READ] || replies['1902FF'];
  if (listed && !Object.values(replies).flat().some(({ data }) => data[0] === 0x53)) return { codes: parseCodes(listed), active: parseCodes(listed, 1), isNew: true };
  const now = replies['1381'];
  const separate = now && now.some(({ data }) => data[0] === 0x53);
  return { codes: [...new Set(all)], active: separate ? parseCodes(now) : null };
}

// Whether a real code list is among the messages. A refusal must never look like "no codes".
const listsCodes = (target, messages) => messages.some(({ data }) => (target === STANDARD ? data[0] === 0x43 && data.length >= 2
  : (data[0] === 0x53 && data.length >= 2) || (data[0] === 0x59 && data[1] === 2 && data.length >= 3)));

// Every module that a full scan asked for codes: { target: { codes, active, listed, t } }.
// Without `listed` its codes are not known.
function moduleReads(entries) {
  const asked = {};
  for (const e of entries) {
    if (!readsCodes(e.target, e.cmd)) continue;
    const { replies } = asked[e.target] ||= { t: e.t, replies: {} };
    if (!e.error) replies[e.cmd] = parseMessages(e.lines || [], e.target.includes('/'));
  }
  return Object.fromEntries(Object.entries(asked).map(([target, { t, replies }]) => [target,
    { ...codeReport(replies), listed: listsCodes(target, Object.values(replies).flat()), t }]));
}

// Module codes found by a full scan: { target: { codes, active } }
const moduleCodes = (entries) => Object.fromEntries(Object.entries(moduleReads(entries)).filter(([, r]) => r.codes.length));

// How the full scan's question for the stored engine codes went: { listed, t }, or null if it was not asked.
function standardRead(entries) {
  const asked = entries.filter((e) => e.target === STANDARD && e.cmd === KINDS.stored);
  return asked.length ? { t: asked[0].t, listed: asked.some((e) => listsCodes(STANDARD, parseMessages(e.lines || []))) } : null;
}

function vinIn(messages) {
  const m = messages.find(({ data }) => data[0] === 0x49 && data[1] === 2 && data.length >= 20);
  return m ? String.fromCharCode(...m.data.slice(-17)) : null;
}
// The VIN in a saved scan, or null.
const vinOf = (entries) => vinIn(entries.filter((e) => e.cmd === '0902').flatMap((e) => parseMessages(e.lines || [])));

export {
  hex, range, isLong, parseMessages, parseCodes, STANDARD, isAddress, KINDS, CODE_READS, NEW_CODE_READ,
  readsCodes, isNewKind, refusal, codeReport, listsCodes, moduleReads, moduleCodes, standardRead, vinIn, vinOf,
};
