// Bluetooth LE link to an ELM327-style OBD adapter, through Web Bluetooth.
// Written for WebBLE (iOS), also uses only standard calls so Chrome works too.
//
// WebBLE does not report characteristic properties (notify/write), so channels
// are chosen from known serial UUIDs instead of being guessed by writing to
// unknown characteristics (one of those could be a firmware-update channel).
import { msg, Failure } from './lang.js';

const sig = (short) => `0000${short}-0000-1000-8000-00805f9b34fb`;

// UUIDs commonly used by BLE OBD adapters. notify and write may be the same.
const KNOWN_CHANNELS = [
  { service: sig('18f0'), notify: sig('2af0'), write: sig('2af1') },
  { service: sig('fff0'), notify: sig('fff1'), write: sig('fff2') },
  { service: sig('ffe0'), notify: sig('ffe1'), write: sig('ffe1') },
  {
    service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    notify: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
    write: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  },
];

// THE WORDS FOR THE FIRST SCREEN. You found them, so you are reading what this app can send to a car.
// It is an unfinished personal project, not offered for general use, without any warranty (see LICENSE).
// It can be wrong, and any use can disturb or damage a car. Type the words only if you understand
// that and accept that using it is your own decision and at your own risk.
const ENTRY_WORDS = 'my car my risk';

// send() passes only commands that read. OBD/UDS services by first byte:
// 01 02 03 06 07 09 0A standard data, 13 19 trouble codes, 1A 21 22 module data.
// Everything else is refused, e.g. 04 (clear engine codes), 2E (write), 31 (routines).
// The one exception is sendClear(), which can send nothing but the three requests below.
const READ_SERVICES = /^(01|02|03|06|07|09|0A|13|19|1A|21|22)[0-9A-F]*$/;
// Adapter settings that last only until it loses power (no ATPP, no firmware commands).
const ADAPTER_COMMANDS =
  /^(ATI|AT@1|STI|STDI|ATD|ATE0|ATL0|ATS1|ATH1|ATAL|ATAT1|ATCAF1|ATM0|ATSP0|ATRV|ATDP|ATDPN|ATAR|ATST[0-9A-F]{2}|ATSH7[0-9A-F]{2}|ATCRA7[0-9A-F]{2}|ATCEA([0-9A-F]{2})?|ATSP[79]|ATCP18|ATSHDB33F1|ATSHDA[0-9A-F]{2}F1|ATCRA18DAF1[0-9A-F]{2})$/;
// "Clear stored codes", in the form Toyota's own tool uses for this generation of modules.
const CLEAR_REQUEST = '14';
// The same for the standard engine codes, as every OBD-II car understands it.
const CLEAR_STANDARD = '04';
// The same for modules that list their codes with service 19 (UDS, ISO 14229): all codes.
const CLEAR_NEW = '14FFFFFF';
const isReadOnly = (command) => READ_SERVICES.test(command) || ADAPTER_COMMANDS.test(command);

const errorText = (e) => String((e && e.message) || e);

function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Failure('{what}: no answer after {s} s', { what, s: ms / 1000 })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Everything that could write to the adapter is private, so other files have only send() and
// sendClear(). (Fields only: private methods need iOS 15.)
class ObdLink {
  #device = null;
  #services = []; // [{uuid, characteristics: [...]}]
  #writeChar = null;

  // Writes one line and resolves with the reply's lines. It checks nothing: send() does.
  #exchange = async (command, timeoutMs) => {
    if (!this.#writeChar) throw new Failure('No open channel');
    if (this.pending) throw new Failure('Another command is still running');
    this.buffer = '';
    const reply = new Promise((resolve, reject) => { this.pending = { resolve, reject }; });
    reply.catch(() => {}); // handled below; avoids an unhandled-rejection report
    this.log(`> ${command}`);
    try {
      const bytes = new TextEncoder().encode(`${command}\r`);
      const exchange = this.#writeChar.writeValue(bytes).then(() => reply);
      const lines = await withTimeout(exchange, timeoutMs, command);
      lines.forEach((l) => this.log(`< ${l}`));
      return lines;
    } finally {
      this.pending = null;
    }
  };

  constructor({ onLog = () => {}, onDisconnect = () => {}, bluetooth = navigator.bluetooth } = {}) {
    this.bluetooth = bluetooth;
    this.log = onLog;
    this.onDisconnect = onDisconnect;
    this.buffer = '';
    this.pending = null;
    this.onValue = (event) => this.receive(event.target.value);
  }

  get isConnected() { return !!this.#device && !!this.#device.gatt.connected; }
  get isOpen() { return this.isConnected && !!this.#writeChar; }

  // Must be called from a tap: browsers require it for the device picker.
  async connect() {
    this.#device = await this.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: KNOWN_CHANNELS.map((c) => c.service),
    });
    this.log(`Device: ${this.#device.name || '(no name)'}`);
    this.#device.addEventListener('gattserverdisconnected', () => {
      this.fail(new Failure('Adapter disconnected'));
      this.onDisconnect();
    });
    await withTimeout(this.#device.gatt.connect(), 15000, msg('Connect'));
    this.log('Connected');
  }

  // Lists every service and characteristic, for openChannel and probeChannel.
  async discover() {
    const services = await withTimeout(this.#device.gatt.getPrimaryServices(), 15000, msg('List services'));
    const found = [];
    for (const service of services) {
      const entry = { uuid: service.uuid, characteristics: [] };
      found.push(entry);
      this.log(`Service ${service.uuid}`);
      try {
        entry.characteristics = await withTimeout(
          service.getCharacteristics(), 10000, msg('List characteristics'));
      } catch (e) {
        this.log(`  could not list characteristics: ${errorText(e)}`);
      }
      for (const c of entry.characteristics) {
        const p = c.properties;
        const flags = p
          ? ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter((k) => p[k])
          : [];
        this.log(`  Char ${c.uuid}${flags.length ? ` [${flags.join(', ')}]` : ''}`);
      }
    }
    this.#services = found;
  }

  // Opens the first known serial channel. Returns it, or null if none matches.
  async openChannel() {
    for (const known of KNOWN_CHANNELS) {
      const service = this.#services.find((s) => s.uuid === known.service);
      if (!service) continue;
      const notify = service.characteristics.find((c) => c.uuid === known.notify);
      const write = service.characteristics.find((c) => c.uuid === known.write);
      if (!notify || !write) continue;
      notify.addEventListener('characteristicvaluechanged', this.onValue);
      await withTimeout(notify.startNotifications(), 10000, msg('Start notifications'));
      this.#writeChar = write;
      this.log(`Using service ${known.service}`);
      return known;
    }
    return null;
  }

  // Last resort for an unknown adapter: listen on every vendor characteristic,
  // then ask each one for the adapter version until something answers.
  async probeChannel() {
    const vendor = this.#services.filter((s) => !/^000018(00|01|0a|0f)-/.test(s.uuid));
    const all = vendor.flatMap((s) => s.characteristics);
    for (const c of all) {
      c.addEventListener('characteristicvaluechanged', this.onValue);
      try {
        await withTimeout(c.startNotifications(), 3000, msg('Start notifications'));
        this.log(`Listening on ${c.uuid}`);
      } catch (e) { /* not a notifying characteristic */ }
    }
    for (const c of all) {
      this.#writeChar = c;
      try {
        const lines = await this.send('ATI', 3000);
        if (/ELM|STN|LINK|OBD/i.test(lines.join(' '))) {
          this.log(`Found the serial channel: write ${c.uuid}`);
          return true;
        }
      } catch (e) {
        this.log(`  ${c.uuid}: ${errorText(e)}`);
        if (!this.isConnected) throw e;
      }
    }
    this.#writeChar = null;
    return false;
  }

  // After a timeout a late reply may still arrive: interrupt, then let it drain.
  async resync() {
    await new Promise((r) => setTimeout(r, 500));
    await this.send('ATI', 3000).catch(() => {});
    await new Promise((r) => setTimeout(r, 1000));
    this.buffer = '';
  }

  receive(view) {
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    for (const b of bytes) if (b) this.buffer += String.fromCharCode(b);
    const end = this.buffer.indexOf('>'); // the adapter's "ready" prompt
    if (end < 0 || !this.pending) return;
    const reply = this.buffer.slice(0, end);
    this.buffer = '';
    this.pending.resolve(reply.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean));
  }

  fail(error) {
    if (this.pending) this.pending.reject(error);
  }

  // Sends one command and resolves with the reply's lines.
  async send(command, timeoutMs = 5000) {
    if (!isReadOnly(command)) throw new Error(`Blocked: ${command} is not a read-only command`);
    return this.#exchange(command, timeoutMs);
  }

  // Clears stored codes in the module the adapter is aimed at, or the standard engine codes.
  async sendClear({ standard = false, isNew = false } = {}) {
    return this.#exchange(standard ? CLEAR_STANDARD : isNew ? CLEAR_NEW : CLEAR_REQUEST, 10000);
  }

  // Reopens a lost connection to the same adapter, without the device picker.
  async reconnect() {
    this.log('Reconnecting');
    await withTimeout(this.#device.gatt.connect(), 15000, msg('Reconnect'));
    await this.discover();
    if (!await this.openChannel()) throw new Failure('No known serial channel');
  }

  disconnect() {
    this.#writeChar = null;
    if (this.isConnected) this.#device.gatt.disconnect();
  }
}

export { ENTRY_WORDS, ObdLink, isReadOnly, CLEAR_REQUEST, errorText };
