// Asks the car: finds its modules, and reads their data and codes. It has no command that changes something.
// messages.js reads the raw frames that come back, live.js repeats values, clear.js clears codes.
// Every raw reply is kept, so anything not decoded here can be decoded later.
import { msg, Failure } from './lang.js';
import { hex, range, isLong, parseMessages, parseCodes, STANDARD, KINDS, CODE_READS, NEW_CODE_READ, refusal, codeReport, vinIn } from './messages.js';

// Texts for the user are messages: English when saved, translated when shown.

class StopScan extends Failure {}

// `state` is plain data (it is what gets saved): { entries: [], live: [], ... }
// `profile` is what we know about this make of car (see cars.js). It holds safety
// rules for clearing codes, so there is no silent default.
// The user decides, but is told first: `warn(problems)` must return true to go on,
// and without it the answer is no. `onNotice(text)` shows a message that needs no
// tap, for when the car is moving ('' removes it).
class Scanner {
  constructor(link, state, { profile, warn = () => false, onNotice = () => {}, onProgress = () => {}, onSave = () => {} } = {}) {
    if (!profile) throw new Error('Scanner needs a car profile');
    this.profile = profile;
    this.warn = warn;
    this.notice = onNotice;
    this.link = link;
    this.state = state;
    this.progress = onProgress;
    this.save = onSave;
    this.stopped = false;
    this.current = null; // target the adapter is set to
    this.failures = 0;
    this.mark = state.entries.length;
    this.cache = new Map(state.entries.filter((e) => !e.error).map((e) => [`${e.target} ${e.cmd}`, e]));
  }

  stop() { this.stopped = true; }

  // Goes on in another session.
  use(state) {
    state.adapter = this.state.adapter;
    this.state = state;
    this.mark = state.entries.length;
    this.cache = new Map();
  }

  // Ends a wait early, if it is one the user may skip.
  skip() { this.skipped = true; }

  async wait(ms) {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (this.stopped) throw new StopScan('Stopped.');
      await new Promise((resolve) => setTimeout(resolve, Math.min(end - Date.now(), 500)));
    }
  }

  // A wait that the user sees, with the seconds left and the reason, and may skip.
  // Returns false if it was skipped.
  async countdown(ms, label, why) {
    this.skipped = false;
    try {
      for (const end = Date.now() + ms; Date.now() < end && !this.skipped;) {
        const left = end - Date.now();
        this.waiting = { seconds: Math.ceil(left / 1000), why };
        this.progress(label, 1 - left / ms);
        await this.wait(Math.min(left, 250));
      }
    } finally { this.waiting = null; }
    return !this.skipped;
  }

  async setup() {
    for (const c of ['ATD', 'ATE0', 'ATL0', 'ATM0', 'ATS1', 'ATH1', 'ATAL', 'ATCAF1', 'ATAT1']) {
      await this.link.send(c);
    }
    const info = {};
    for (const c of ['ATI', 'AT@1', 'STI', 'STDI', 'ATRV']) info[c] = await this.link.send(c);
    await this.link.send('ATSP0');
    // An interrupted scan can leave the adapter aimed at a single module.
    for (const c of ['ATCEA', 'ATSH7DF', 'ATAR']) await this.link.send(c);
    this.extended = false;
    let first = await this.link.send('0100', 25000);
    let replies = parseMessages(first);
    // No answer at a short address: try the long ones, at both usual speeds.
    for (const protocol of ['ATSP7', 'ATSP9']) {
      if (replies.length) break;
      for (const c of [protocol, 'ATCP18', 'ATSHDB33F1', 'ATAR']) await this.link.send(c);
      const lines = await this.link.send('0100', 10000);
      replies = parseMessages(lines);
      if (replies.length) first = lines;
    }
    this.long = replies.some(({ id }) => isLong(id));
    if (this.long) {
      await this.link.send('ATCP18');
      const ids = replies.map(({ id }) => id);
      this.engine = ['DA10', 'DA0E', 'DA11'].find((id) => ids.includes(id)) || ids[0];
    }
    if (!replies.length) {
      throw new StopScan('The adapter works, but the car did not answer ({reply}). Is the ignition on?', { reply: first.join(' ') });
    }
    for (const c of ['ATDP', 'ATDPN']) info[c] = await this.link.send(c);
    this.state.adapter = info;
    this.can11 = /^A?6$/.test(info.ATDPN.join(''));
    this.current = null;
  }

  // Where a target is in this car: 7E0 means the engine in every car. Null if it cannot be here.
  locate(target) {
    if (target === STANDARD) return target;
    if (this.long && target === '7E0') return this.engine;
    return isLong(target) === !!this.long ? target : null;
  }

  // Target is a request ID ("7DF" = all standard modules), "750/40" (ID/sub-address) or "DA10".
  async select(target) {
    if (this.current === target) return;
    this.current = null;
    const [id, sub] = target.split('/');
    const commands = [`ATSH${!this.long ? id : id === STANDARD ? 'DB33F1' : `${id}F1`}`];
    if (sub || this.extended) commands.push(sub ? `ATCEA${sub}` : 'ATCEA');
    commands.push(id === STANDARD ? 'ATAR' : this.long ? `ATCRA18DAF1${id.slice(2)}` : `ATCRA${hex(parseInt(id, 16) + 8, 3)}`);
    for (const c of commands) {
      const reply = await this.link.send(c);
      // A plain ATCEA may be unknown to older adapters; harmless then.
      if (!reply.includes('OK') && c !== 'ATCEA') throw new Error(`${c} refused: ${reply.join(' ')}`);
    }
    this.extended = !!sub;
    this.current = target;
  }

  // Asks once and stores the raw reply; already stored questions are not repeated.
  async ask(wanted, cmd, { fresh = false } = {}) {
    if (this.stopped) throw new StopScan('Stopped. Everything so far is saved.');
    const target = this.locate(wanted);
    if (!target) return [];
    const key = `${target} ${cmd}`;
    let entry = fresh ? null : this.cache.get(key);
    if (!entry) {
      entry = { t: Date.now(), target, cmd };
      let error = null;
      try {
        await this.select(target);
        entry.lines = await this.link.send(cmd, 10000);
        this.failures = 0;
      } catch (e) {
        entry.lines = [];
        entry.error = String((e && e.message) || e);
        error = (e && e.said) || entry.error;
        this.current = null;
        this.extended = true; // unknown: turn it off again next time
        this.failures += 1;
      }
      if (!fresh) {
        this.state.entries.push(entry);
        if (!entry.error) this.cache.set(key, entry);
        if (this.state.entries.length % 40 === 0) this.save();
      }
      if (entry.error) {
        if (!this.link.isConnected) throw new StopScan('The adapter disconnected.');
        if (this.failures >= 3) throw new StopScan('The adapter stopped answering: {error}', { error });
        await this.link.resync();
      }
    }
    return parseMessages(entry.lines, target.includes('/'));
  }

  // Confirms the car is still awake. If not, drops the "no data" answers
  // collected since the last check so that Continue asks for them again.
  async checkpoint() {
    const alive = await this.ask('7DF', '0100', { fresh: true });
    if (!alive.length) {
      for (const e of this.state.entries.splice(this.mark)) this.cache.delete(`${e.target} ${e.cmd}`);
      this.save();
      throw new StopScan('The car stopped answering. Turn the ignition on, then tap Continue.');
    }
    this.mark = this.state.entries.length;
    this.save();
  }

  // Walks the "which items exist" bitmaps (00, 20, 40, ...) of a standard mode.
  async supported(mode, suffix = '') {
    const found = new Set();
    const replyService = parseInt(mode, 16) + 0x40;
    for (let base = 0; base <= 0xe0; base += 0x20) {
      const messages = await this.ask('7DF', mode + hex(base) + suffix);
      for (const { data } of messages) {
        if (data[0] !== replyService || data[1] !== base) continue;
        const bits = data.slice(suffix ? 3 : 2);
        range(0, 31).forEach((i) => {
          if ((bits[i >> 3] >> (7 - (i & 7))) & 1) found.add(base + i + 1);
        });
      }
      if (!found.has(base + 0x20)) break;
    }
    return [...found].filter((p) => p % 0x20).sort((a, b) => a - b);
  }

  async standard() {
    this.progress(msg('Trouble codes'), 0);
    const codes = {};
    for (const [name, cmd] of Object.entries(KINDS)) {
      codes[name] = parseCodes(await this.ask('7DF', cmd));
    }
    this.state.codes = codes;
    for (const [mode, suffix, name] of [
      ['01', '', msg('Current data')], ['09', '', msg('Vehicle information')],
      ['02', '00', msg('Freeze frame')], ['06', '', msg('Self-test results')]]) {
      const items = await this.supported(mode, suffix);
      if (mode === '01') this.state.pids = items.map((p) => hex(p));
      if (mode === '02') {
        // Item 02 is the code that stored the frame. Zero means there is no frame.
        const cause = await this.ask('7DF', '020200');
        if (cause.length && cause.every(({ data }) => data[0] === 0x42 && !data[3] && !data[4])) continue;
      }
      for (const [i, p] of items.entries()) {
        this.progress(name, i / items.length);
        await this.ask('7DF', mode + hex(p) + suffix);
      }
    }
    await this.checkpoint();
  }

  // true or false for a value the car reports as nonzero or zero; null if it is not clear.
  async nonzero(pid, size) {
    const messages = await this.ask('7DF', `01${pid}`, { fresh: true });
    const values = messages.filter(({ data }) => data[0] === 0x41 && data[1] === parseInt(pid, 16));
    if (!values.length || values.some(({ data }) => data.length !== size)) return null;
    return values.some(({ data }) => data.slice(2).some(Boolean));
  }

  moving() { return this.nonzero('0D', 3); }

  async vin() {
    return vinIn(await this.ask('7DF', '0902', { fresh: true }));
  }

  async noticeMoving() {
    this.notice(await this.moving() ? msg('The car is moving. Better: park, then scan. Do not use the phone while driving.') : '');
  }

  // Any reply, even a refusal, means that a module lives at that address.
  async discover({ body = true } = {}) {
    const found = [];
    await this.link.send('ATST19'); // wait 100 ms for an answer
    // F1 is the app itself.
    const ids = this.long ? range(0, 0xfe).filter((n) => n !== 0xf1).map((n) => `DA${hex(n)}`)
      : range(0x700, 0x7f7).filter((id) => !(id & 8)).map((id) => hex(id, 3));
    for (const [i, id] of ids.entries()) {
      if (i % 32 === 0) await this.noticeMoving();
      this.progress(msg('Looking for modules'), i / ids.length);
      if ((await this.ask(id, '2100')).length) found.push(id);
    }
    for (const sub of body && !this.long ? range(0, 255) : []) {
      this.progress(msg('Looking for body modules'), sub / 256);
      const target = `750/${hex(sub)}`;
      if ((await this.ask(target, '2100')).length) found.push(target);
      const last = this.state.entries[this.state.entries.length - 1];
      if (last.target === target && /ATCEA.*refused/.test(last.error || '')) break;
    }
    await this.link.send('ATST32'); // back to 200 ms
    await this.checkpoint();
    return found;
  }

  // The module's own list of its 21xx items. Without a valid list, try all of them.
  async listedItems(target) {
    const found = new Set();
    for (let base = 0; base <= 0xe0; base += 0x20) {
      const messages = await this.ask(target, `21${hex(base)}`);
      const list = messages.find(({ data }) => data[0] === 0x61 && data[1] === base && data.length === 6);
      if (!list) {
        if (base === 0) return refusal(messages) === 0x11 ? [] : range(0, 255);
        return range(0, 255).filter((n) => found.has(n) || n > base);
      }
      range(0, 31).forEach((i) => {
        if ((list.data[2 + (i >> 3)] >> (7 - (i & 7))) & 1) found.add(base + i + 1);
      });
      if (!found.has(base + 0x20)) break;
    }
    return [...found].filter((n) => n < 256).sort((a, b) => a - b);
  }

  async module(target, label) {
    const items = await this.listedItems(target);
    const groups = [
      CODE_READS,
      ['1902FF', '190A'],
      range(0x80, 0x9f).map((n) => `1A${hex(n)}`),
      range(0x80, 0x9f).map((n) => `22F1${hex(n)}`),
      items.map((n) => `21${hex(n)}`),
    ];
    const total = groups.flat().length;
    let done = 0;
    for (const group of groups) {
      let silent = 0;
      let rejected = 0;
      for (const [i, cmd] of group.entries()) {
        this.progress(label, (done + i) / total);
        const messages = await this.ask(target, cmd);
        // 7F xx 11 = this module does not have this service at all.
        if (messages.some(({ data }) => data[0] === 0x7f && data[2] === 0x11)) break;
        // Listed 21xx items are all asked. Elsewhere, stop when nothing gets through.
        if (cmd.startsWith('21')) continue;
        silent = messages.length ? 0 : silent + 1;
        rejected = refusal(messages) === 0x10 ? rejected + 1 : 0;
        if (silent >= 8 || rejected >= 3) break;
      }
      done += group.length;
    }
    await this.checkpoint();
  }

  // One quick look at the codes of the engine and the given modules.
  async readCodes(targets) {
    const check = { t: new Date().toISOString(), codes: {}, active: {}, unknown: [], raw: {} };
    const commandsOf = (target) => (target === STANDARD ? Object.values(KINDS) : isLong(target) ? [] : CODE_READS);
    const read = async (target, commands) => {
      const replies = {};
      check.raw[target] = {};
      const lists = () => Object.values(replies).flat().some(({ data }) => data[0] === 0x53 && data.length >= 2);
      for (const cmd of [...commands, ...(target === STANDARD ? [] : [NEW_CODE_READ])]) {
        if (cmd === NEW_CODE_READ && lists()) continue;
        const messages = await this.ask(target, cmd, { fresh: true });
        if (this.failures) throw new StopScan('The adapter did not answer. Try again.');
        check.raw[target][cmd] = messages.map((m) => m.data.map((b) => hex(b)).join(''));
        replies[cmd] = messages;
      }
      if (!Object.values(check.raw[target]).flat().length) {
        throw new StopScan('Module {id} did not answer. Is the ignition on?', { id: target });
      }
      // Only a real code list counts. A refusal must never look like "no codes".
      const isList = target === STANDARD ? replies[KINDS.stored].some(({ data }) => data[0] === 0x43 && data.length >= 2)
        : lists() || replies[NEW_CODE_READ].some(({ data }) => data[0] === 0x59 && data.length >= 3);
      if (!isList) {
        check.unknown.push(target);
        return;
      }
      const report = codeReport(replies);
      check.codes[target] = report.codes;
      check.active[target] = report.active;
      if (target === STANDARD) check.kinds = Object.fromEntries(Object.entries(KINDS).map(([name, cmd]) => [name, parseCodes(replies[cmd])]));
    };
    for (const [i, target] of targets.entries()) {
      this.progress(msg('Reading codes'), i / targets.length);
      await read(target, commandsOf(target));
    }
    return check;
  }

  async checkCodes(known) {
    const modules = known || await this.discover({ body: false });
    const check = await this.readCodes([STANDARD, ...modules]);
    this.state.checks.push(check);
    this.save();
    return check;
  }

  // Asks the engine for these values, and saves them: { cmd: [bytes] }, without those it
  // does not have.
  async engineValues(cmds, name) {
    const raw = {};
    for (const cmd of cmds) {
      const bytes = await this.value('7E0', cmd);
      if (bytes) raw[cmd] = bytes;
    }
    (this.state.values ||= []).push({ t: new Date().toISOString(), name, raw });
    this.save();
    return raw;
  }

  async full(known) {
    const moving = await this.moving();
    if (moving !== false && !await this.warn([moving
      ? msg('The car is moving. A full scan sends thousands of questions to every module, including the brakes and airbag.')
      : msg('The car did not confirm that it is standing still. A full scan is meant for a parked car.')])) {
      throw new StopScan('Scan not started.');
    }
    await this.standard();
    if (!this.can11 && !this.long) {
      this.state.note = 'Neither 11-bit 500k nor 29-bit CAN: module sweep skipped.';
    } else {
      const modules = known || await this.discover();
      this.state.modules = modules;
      for (const [i, m] of modules.entries()) {
        await this.noticeMoving();
        await this.module(m, msg('Module {id} ({i} of {n})', { id: m, i: i + 1, n: modules.length }));
      }
    }
    this.state.finished = new Date().toISOString();
    this.save();
  }

  // The data bytes of one 01xx, 21xx or 22xxxx value, or undefined.
  async value(target, cmd, suffix = '') {
    const messages = await this.ask(target, cmd + suffix, { fresh: true });
    const echo = cmd.match(/../g).map((b, i) => parseInt(b, 16) + (i ? 0 : 0x40));
    const m = messages.find(({ data }) => echo.every((b, i) => data[i] === b));
    return m && m.data.slice(echo.length);
  }

  // One named value of the profile, or null without a reading.
  async read(id) {
    const { target, cmd, key } = this.profile.item(id);
    const bytes = await this.value(target, cmd);
    return this.profile.decode(key, bytes || []).find((row) => row.id === id) || null;
  }

  async recover(deadline, pause) {
    while (!this.stopped) {
      this.progress(msg('Connection lost, trying again'), 0);
      try {
        if (!this.link.isConnected) await this.link.reconnect();
        await this.setup();
        this.failures = 0;
        this.progress(msg('Recording again'), 0);
        return;
      } catch (e) {
        if (Date.now() > deadline) throw new StopScan('Could not reconnect. Everything so far is saved.');
        await new Promise((resolve) => setTimeout(resolve, pause * 3));
      }
    }
  }
}

export { Scanner, StopScan };
