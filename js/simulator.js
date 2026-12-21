// ELM327 จำลอง ใช้ interface เดียวกับ BleTransport

const hex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).toUpperCase().padStart(2, '0');

export class SimulatorTransport {
  static defaults = {};

  constructor({ latency = 40, ecu = true, batch = true, only = null, header = null, vin = null, now = () => performance.now() } = SimulatorTransport.defaults) {
    Object.assign(this, { latency, ecu, batch, only, header, vin, now });
    this.name = 'ELM327 จำลอง';
    this.start = now();
    this.searched = false;
    this.echo = true;
    this.onData = () => {};
    this.onClose = () => {};
  }

  async write(text) {
    const command = text.trim().toUpperCase();
    const body = (this.echo ? command + '\r' : '') + this.reply(command) + '\r\r>';
    // ส่งเป็นท่อนละ 20 ไบต์เหมือน BLE จริง
    setTimeout(() => {
      for (let i = 0; i < body.length; i += 20) this.onData(body.slice(i, i + 20));
    }, this.latency);
  }

  async disconnect() {
    this.onClose();
  }

  reply(command) {
    if (command === 'ATZ') {
      Object.assign(this, { sentHeader: null, baud: '10' });
      this.echo = true;
      return '\r\rELM327 v1.5';
    }
    if (command === 'ATI') return 'ELM327 v1.5';
    if (command === 'ATE0') this.echo = false;
    if (command === 'ATRV') return (this.ecu ? 14.1 : 12.4).toFixed(1) + 'V';
    if (command.startsWith('ATIB')) this.baud = command.slice(4);
    if (command.startsWith('ATSH')) this.sentHeader = command.slice(4);
    if (command.startsWith('ATSP')) this.protocol = command.slice(4);
    if (command === 'ATDPN') return this.only ?? 'A6';
    if (command === 'ATDP') return '45'.includes(this.only ?? '6') ? 'ISO 14230-4 (KWP)' : 'AUTO, ISO 15765-4 (CAN 11/500)';
    if (command.startsWith('AT')) return 'OK';
    if (!this.ecu || (this.only && this.protocol !== this.only)
      || (this.header && this.sentHeader !== this.header)
      || (this.only && this.baud !== (this.header === '8113F1' ? '96' : '10'))) {
      return 'SEARCHING...\rUNABLE TO CONNECT';
    }

    // โค้ดตัวอย่าง P0420 และ VIN สมมติ
    const fixed = {
      '03': '43010420',
      '07': '4700',
      '0A': 'NO DATA',
      '0902': '014\r0:490201544553\r1:54303030303030\r2:30303030303030',
    };
    const legacy = {
      '03': '43042000000000',
      '07': '47000000000000',
      '0A': 'NO DATA',
      '0902': '49020100000054\r49020245535430\r49020330303030\r49020430303030\r49020530303030',
    };
    const replies = '12345'.includes(this.only ?? '6') ? legacy : fixed;
    if (command === '0902' && this.vin) {
      const hex = [...this.vin].map((c) => c.charCodeAt(0).toString(16).toUpperCase()).join('');
      return `014\r0:490201${hex.slice(0, 6)}\r1:${hex.slice(6, 20)}\r2:${hex.slice(20)}`;
    }
    if (command in replies) return replies[command];

    // รถ CAN ตอบหลายค่าในคำถามเดียวได้ แบ่งเป็นชิ้นถ้ายาวเกินหนึ่งเฟรม
    const several = command.match(/^01((?:[0-9A-F]{2}){2,6})[0-9A-F]?$/);
    if (several) {
      if (!this.batch || '12345'.includes(this.only ?? '6')) return 'NO DATA';
      const data = several[1].match(/../g).map((pid) => this.reply(`01${pid}`)).filter((r) => r.startsWith('41')).map((r) => r.slice(2)).join('');
      if (!data) return 'NO DATA';
      const hex = `41${data}`;
      if (hex.length <= 14) return hex;
      const parts = [hex.slice(0, 12), ...hex.slice(12).match(/.{1,14}/g)];
      return `${(hex.length / 2).toString(16).toUpperCase().padStart(3, '0')}\r${parts.map((part, i) => `${i}:${part.padEnd(i ? 14 : 12, '0')}`).join('\r')}`;
    }

    const t = (this.now() - this.start) / 1000;
    const speed = 45 - 45 * Math.cos(t / 9);
    const rpm = 850 + speed * 22 + 350 * Math.max(0, Math.sin(t / 2));
    const values = {
      '00': '983A0001', // 01 04 05 0B 0C 0D 0F 20
      '01': '81076104',
      '20': '00000000',
      '04': hex(60 + speed),
      '05': hex(40 + Math.min(90, 35 + t)),
      '0C': hex(Math.floor((rpm * 4) / 256)) + hex((rpm * 4) % 256 | 0),
      '0D': hex(speed),
      '0B': hex(96 + speed / 3),
      '0F': hex(40 + 48 - speed / 10),
    };
    const pid = command.slice(2, 4);
    if (!command.startsWith('01') || !(pid in values)) return 'NO DATA';
    const searching = this.searched ? '' : this.only ? 'BUS INIT: OK\r' : 'SEARCHING...\r';
    this.searched = true;
    return `${searching}41${pid}${values[pid]}`;
  }
}
