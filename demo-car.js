// A simulated BLE adapter and car, for the demo (index.html?demo) and the tests. Like WebBLE
// it has no characteristic properties, and replies arrive in small pieces.
const uuid = (s) => `0000${s}-0000-1000-8000-00805f9b34fb`;
const h = (n, w = 2) => n.toString(16).toUpperCase().padStart(w, '0');

// Builds the CAN frame lines an adapter prints with headers on.
function frames(id, bytes, sub) {
  const pre = sub ? [parseInt(sub, 16)] : [];
  const room = 8 - pre.length;
  const line = (b) => [id, ...[...pre, ...b].map((x) => h(x))].join(' ');
  if (bytes.length < room) return [line([bytes.length, ...bytes])];
  const out = [line([0x10 | (bytes.length >> 8), bytes.length & 255, ...bytes.slice(0, room - 2)])];
  for (let i = room - 2, n = 1; i < bytes.length; i += room - 1, n++) {
    out.push(line([0x20 | (n & 15), ...bytes.slice(i, i + room - 1)]));
  }
  return out;
}

function createFake({ service = '18f0', notify = '2af0', write = '2af1' } = {}) {
  const car = { on: true, sent: [], header: '7DF', sub: '', hang: null, dropAfter: 0,
    moving: false, codes: { '7C4': [0x94, 0x12, 0x94, 0x21] }, past: {}, active: false, noCount: false,
    cutSpeed: false, abs: { '211D': [0x20], '211F': [0], '213D': [0, 0], '21BE': [0, 0, 0, 0] }, vin: 'JTTESTVIN00000000', replies: {}, long: null, refuseCodes: false, refuseAfterClear: false,
    // The standard engine codes, two bytes each.
    engine: { '03': [0x01, 0x71], '07': [], '0A': [] }, engineActive: false, refuseClear: false,
    // Self-tests, warm starts, distance and time since the codes were cleared.
    since: { '0101': [0, 0x07, 0xe5, 0], '0130': [40], '0131': [0x03, 0xe8], '014E': [0x04, 0xb0] } };
  const standard = () => ({
    '0100': [0x41, 0, 0xbe, 0x3f, 0xa8, 0x13], '0120': [0x41, 0x20, 0, 0, 0, 0],
    ...Object.fromEntries(Object.entries(car.engine).map(([cmd, codes]) => [cmd, [parseInt(cmd, 16) + 0x40, codes.length / 2, ...codes]])),
    '0900': [0x49, 0, 0x40, 0, 0, 0], '0902': [0x49, 2, 1, ...[...car.vin].map((c) => c.charCodeAt(0))],
    '020000': [0x42, 0, 0, 0x40, 0, 0, 0], '020200': [0x42, 2, 0, 0x01, 0x71],
  });
  function module(id, cmd) {
    const service = parseInt(cmd.slice(0, 2), 16);
    const codes = car.codes[car.header];
    if (car.refuseCodes && service === 0x13) return frames(id, [0x7f, 0x13, 0x22]);
    if (codes && service === 0x13) {
      if (cmd === '1381') return frames(id, car.past[car.header] ? [0x53, 0] : [0x7f, 0x13, 0x12]);
      return frames(id, [0x53, codes.length / 2, ...codes]);
    }
    if (codes && service === 0x14) {
      if (!car.active) car.codes[car.header] = [];
      if (car.refuseAfterClear) car.refuseCodes = true;
      return frames(id, [0x54]);
    }
    const own = car.replies[`${car.header} ${cmd}`];
    if (own) return frames(id, [service + 0x40, ...cmd.match(/../g).slice(1).map((b) => parseInt(b, 16)), ...own]);
    if (car.header === '7B0' && cmd === '2103') return frames(id, [0x61, 3, 25, 25, 25, 25]);
    if (car.header === '7B0' && car.abs[cmd]) return frames(id, [0x61, parseInt(cmd.slice(2), 16), ...car.abs[cmd]]);
    // The engine lists its items (01 and E1); the other modules do not.
    if (car.header === '7E0' && /^21[02468ACE]0$/.test(cmd)) {
      const base = parseInt(cmd.slice(2), 16);
      return frames(id, [0x61, base, base ? 0 : 0x80, 0, 0, base === 0xe0 ? 0 : 1].map((b, i) => (base === 0xe0 && i === 2 ? 0x80 : b)));
    }
    if (car.header === '7E0' && cmd === '21E1') return frames(id, [0x61, 0xe1, 5]);
    if (cmd === '2101') return frames(id, [0x61, 1, ...Array(20).fill(7)], car.sub);
    return frames(id, [0x7f, service, service === 0x21 ? 0x12 : 0x11], car.sub);
  }
  // A car with long addresses: the engine is DA10, and `car.long` lists the other modules
  // with their codes, each as [high, low, detail, status].
  function longAnswer(cmd) {
    const address = cmd.match(/^ATSH(?:DA(..)F1|(DB33F1)|.*)$/);
    if (address) { car.header = address[1] ? `DA${address[1]}` : address[2] ? '7DF' : 'wrong'; return ['OK']; }
    if (cmd === 'ATDPN') return ['7'];
    if (/^(AT|ST)/.test(cmd)) return answer(cmd, true);
    if (/^((01|21)..|22....)1$/.test(cmd)) return longAnswer(cmd.slice(0, -1)).slice(0, 1);
    const { header } = car;
    if (header === 'wrong') return ['UNABLE TO CONNECT'];
    const from = (id, lines) => lines.map((line) => line.replace(/^\w+(?= )/, `18 DA F1 ${id.slice(2)}`));
    if (header === '7DF' || (header === 'DA10' && cmd.startsWith('0'))) {
      if (header !== '7DF') car.header = '7E0';
      const lines = answer(cmd, true);
      car.header = header;
      return from('DA10', lines);
    }
    if (header !== 'DA10' && !car.long[header]) return ['NO DATA'];
    const own = car.replies[`${header} ${cmd}`];
    const bytes = cmd.match(/../g).map((b) => parseInt(b, 16));
    if (own) return from(header, frames('x', [bytes[0] + 0x40, ...bytes.slice(1), ...own]));
    if (cmd === '14FFFFFF') {
      // A fault that is present now comes straight back.
      car.long[header] = (car.long[header] || []).filter((code) => code[3] & 1);
      return from(header, frames('x', [0x54]));
    }
    if (cmd.startsWith('1902')) return from(header, frames('x', [0x59, 2, 0xff, ...(car.long[header] || []).flat()]));
    return from(header, frames('x', [0x7f, bytes[0], 0x11]));
  }
  function answer(cmd, short = false) {
    if (car.long && !short) return longAnswer(cmd);
    if (cmd.startsWith('ATSH')) { car.header = cmd.slice(4); return ['OK']; }
    if (cmd.startsWith('ATCEA')) { car.sub = cmd.slice(5); return ['OK']; }
    if (cmd === 'ATI') return ['ELM327 v2.2'];
    if (cmd === 'ATRV') return ['12.4V'];
    if (cmd === 'ATDPN') return ['A6'];
    if (cmd === 'STDI') return ['?'];
    if (/^(AT|ST)/.test(cmd)) return ['OK'];
    if (!car.on) return ['NO DATA'];
    // A last digit limits how many frames the adapter waits for.
    if (/^((01|21)..|22....)1$/.test(cmd)) return car.noCount ? ['?'] : answer(cmd.slice(0, -1)).slice(0, 1);
    if (car.header === '7DF') {
      if (cmd === '04') {
        if (car.refuseClear) return frames('7E8', [0x7f, 4, 0x22]);
        if (!car.engineActive) Object.assign(car.engine, { '03': [], '07': [] });
        return frames('7E8', [0x44]);
      }
      if (standard()[cmd]) return frames('7E8', standard()[cmd]);
      if (car.cutSpeed && cmd === '010D') return ['7E8 03 41 0D'];
      if (car.moving === null && /^010[CD]$/.test(cmd)) return ['NO DATA']; // a car that does not tell its speed
      if (/^010[CD]$/.test(cmd)) return frames('7E8', [0x41, parseInt(cmd.slice(2), 16), car.moving ? 9 : 0, 0].slice(0, cmd === '010D' ? 3 : 4));
      if (/^01..$/.test(cmd)) return frames('7E8', [0x41, parseInt(cmd.slice(2), 16), 0x1a, 0xf8]);
      return ['NO DATA'];
    }
    if (car.header === '7E0' && ['0101', '0130', '0131', '014E'].includes(cmd)) {
      return car.since[cmd] ? frames('7E8', [0x41, parseInt(cmd.slice(2), 16), ...car.since[cmd]]) : ['NO DATA'];
    }
    if (cmd === '14FFFFFF' && car.replies[`${car.header} 19020D`]) {
      car.replies[`${car.header} 19020D`] = [];
      return frames(h(parseInt(car.header, 16) + 8, 3), [0x54]);
    }
    if (car.header === '7E0' && /^01..$/.test(cmd)) {
      return frames('7E8', [0x41, parseInt(cmd.slice(2, 4), 16), 0x1a, 0xf8]);
    }
    if ((['7E0', '7B0'].includes(car.header) || car.replies[`${car.header} ${cmd}`] || car.codes[car.header]) && !car.sub) return module(h(parseInt(car.header, 16) + 8, 3), cmd);
    if (car.header === '750' && car.sub === '40') return module('758', cmd);
    return ['NO DATA'];
  }

  class Char extends EventTarget {
    constructor(id) { super(); this.uuid = uuid(id); }
    async startNotifications() { this.listening = true; return this; }
    async writeValue(bytes) {
      const cmd = new TextDecoder().decode(bytes).trim();
      if (this !== tx) return;
      if (!device.gatt.connected) throw new Error('GATT Server is disconnected');
      car.sent.push(cmd);
      if (car.dropAfter && car.sent.length >= car.dropAfter) { car.dropAfter = 0; device.gatt.disconnect(); return; }
      if (car.hang === cmd) { car.hang = null; return; }
      const text = new TextEncoder().encode(`${answer(cmd).join('\r')}\r\r>`);
      setTimeout(() => {
        for (let i = 0; i < text.length; i += 20) {
          const part = text.slice(i, i + 20);
          rx.value = new DataView(part.buffer);
          rx.dispatchEvent(new Event('characteristicvaluechanged'));
        }
      }, 0);
    }
  }
  const rx = new Char(notify);
  const tx = notify === write ? rx : new Char(write);
  const device = new EventTarget();
  device.name = 'Fake adapter';
  device.gatt = {
    connected: false,
    async connect() { this.connected = true; },
    disconnect() { this.connected = false; device.dispatchEvent(new Event('gattserverdisconnected')); },
    getPrimaryServices: async () => [{ uuid: uuid(service), getCharacteristics: async () => [rx, tx] }],
  };
  const bluetooth = { requestDevice: async () => device };
  return { car, device, bluetooth };
}
// The car of the demo: a lean mixture, a loose fuel cap, and codes cleared a few days ago.
function createDemo() {
  const demo = createFake();
  Object.assign(demo.car, { vin: 'JTDEM0CAR00000000',
    engine: { '03': [0x01, 0x71], '07': [0x04, 0x55], '0A': [0x01, 0x71] },
    since: { '0101': [0x81, 0x07, 0xe5, 0x24], '0130': [3], '0131': [0, 46], '014E': [0, 71] } });
  demo.device.name = 'Demo car';
  return demo;
}

export { createFake, createDemo };
