// คุยกับ ELM327 ผ่าน transport ใดก็ได้ที่มี { write(text), onData, onClose }

export class ElmError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // TIMEOUT | CLOSED | NO_ECU | NO_DATA
  }
}

// สูตรตามมาตรฐาน SAE J1979 (mode 01)
const FUEL_STATUS = { 0: 'ดับ', 1: 'เครื่องเย็น', 2: 'ปกติ', 4: 'เร่ง/ถอนคันเร่ง', 8: 'ผิดปกติ', 16: 'เซ็นเซอร์มีปัญหา' };
export const PIDS = {
  '03': { bytes: 2, name: 'ระบบจ่ายน้ำมัน', unit: '', digits: 0, decode: ([a]) => a, show: (v) => FUEL_STATUS[v] ?? 'ไม่ทราบ' },
  '04': { bytes: 1, name: 'ภาระเครื่อง', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '05': { bytes: 1, name: 'อุณหภูมิหม้อน้ำ', unit: '°C', digits: 0, decode: ([a]) => a - 40 },
  '06': { bytes: 1, name: 'ปรับเชื้อเพลิงระยะสั้น แถว 1', unit: '%', digits: 1, decode: ([a]) => a / 1.28 - 100 },
  '07': { bytes: 1, name: 'ปรับเชื้อเพลิงระยะยาว แถว 1', unit: '%', digits: 1, decode: ([a]) => a / 1.28 - 100 },
  '08': { bytes: 1, name: 'ปรับเชื้อเพลิงระยะสั้น แถว 2', unit: '%', digits: 1, decode: ([a]) => a / 1.28 - 100 },
  '09': { bytes: 1, name: 'ปรับเชื้อเพลิงระยะยาว แถว 2', unit: '%', digits: 1, decode: ([a]) => a / 1.28 - 100 },
  '0A': { bytes: 1, name: 'แรงดันเชื้อเพลิง', unit: 'kPa', digits: 0, decode: ([a]) => a * 3 },
  '0B': { bytes: 1, name: 'แรงดันท่อร่วมไอดี', unit: 'kPa', digits: 0, decode: ([a]) => a },
  '0C': { bytes: 2, name: 'รอบเครื่อง', unit: 'rpm', digits: 0, decode: ([a, b]) => (a * 256 + b) / 4 },
  '0D': { bytes: 1, name: 'ความเร็ว', unit: 'กม./ชม.', digits: 0, decode: ([a]) => a },
  '0E': { bytes: 1, name: 'องศาจุดระเบิด', unit: '°', digits: 1, decode: ([a]) => a / 2 - 64 },
  '0F': { bytes: 1, name: 'อากาศเข้า', unit: '°C', digits: 0, decode: ([a]) => a - 40 },
  '10': { bytes: 2, name: 'มวลอากาศ (MAF)', unit: 'g/s', digits: 2, decode: ([a, b]) => (a * 256 + b) / 100 },
  '11': { bytes: 1, name: 'ลิ้นปีกผีเสื้อ', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '14': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 1', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '15': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 2', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '16': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 3', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '17': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 4', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '18': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 5', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '19': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 6', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '1A': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 7', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '1B': { bytes: 2, name: 'เซ็นเซอร์ออกซิเจน ตัวที่ 8', unit: 'V', digits: 3, decode: ([a]) => a / 200 },
  '1F': { bytes: 2, name: 'เวลาตั้งแต่สตาร์ต', unit: 'วินาที', digits: 0, decode: ([a, b]) => a * 256 + b },
  '21': { bytes: 2, name: 'ระยะที่วิ่งขณะไฟเครื่องติด', unit: 'กม.', digits: 0, decode: ([a, b]) => a * 256 + b },
  '23': { bytes: 2, name: 'แรงดันรางเชื้อเพลิง', unit: 'kPa', digits: 0, decode: ([a, b]) => (a * 256 + b) * 10 },
  '24': { bytes: 4, name: 'แลมบ์ดาจริง (แบบแรงดัน)', unit: 'λ', digits: 2, decode: ([a, b]) => (a * 256 + b) / 32768 },
  '2C': { bytes: 1, name: 'EGR ที่สั่ง', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '2E': { bytes: 1, name: 'EVAP purge ที่สั่ง', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '2F': { bytes: 1, name: 'ระดับเชื้อเพลิง', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '30': { bytes: 1, name: 'รอบอุ่นเครื่องหลังลบโค้ด', unit: 'ครั้ง', digits: 0, decode: ([a]) => a },
  '31': { bytes: 2, name: 'ระยะทางหลังลบโค้ด', unit: 'กม.', digits: 0, decode: ([a, b]) => a * 256 + b },
  '33': { bytes: 1, name: 'ความกดอากาศ', unit: 'kPa', digits: 0, decode: ([a]) => a },
  '34': { bytes: 4, name: 'แลมบ์ดาจริง', unit: 'λ', digits: 2, decode: ([a, b]) => (a * 256 + b) / 32768 },
  '3C': { bytes: 2, name: 'อุณหภูมิแคทาลิติก แถว 1 ตัวที่ 1', unit: '°C', digits: 0, decode: ([a, b]) => (a * 256 + b) / 10 - 40 },
  '3D': { bytes: 2, name: 'อุณหภูมิแคทาลิติก แถว 2 ตัวที่ 1', unit: '°C', digits: 0, decode: ([a, b]) => (a * 256 + b) / 10 - 40 },
  '3E': { bytes: 2, name: 'อุณหภูมิแคทาลิติก แถว 1 ตัวที่ 2', unit: '°C', digits: 0, decode: ([a, b]) => (a * 256 + b) / 10 - 40 },
  '3F': { bytes: 2, name: 'อุณหภูมิแคทาลิติก แถว 2 ตัวที่ 2', unit: '°C', digits: 0, decode: ([a, b]) => (a * 256 + b) / 10 - 40 },
  '42': { bytes: 2, name: 'แรงดันที่ ECU', unit: 'V', digits: 2, decode: ([a, b]) => (a * 256 + b) / 1000 },
  '43': { bytes: 2, name: 'ภาระเครื่องสัมบูรณ์', unit: '%', digits: 0, decode: ([a, b]) => ((a * 256 + b) * 100) / 255 },
  '44': { bytes: 2, name: 'แลมบ์ดาที่สั่ง', unit: 'λ', digits: 3, decode: ([a, b]) => (a * 256 + b) / 32768 },
  '45': { bytes: 1, name: 'ลิ้นปีกผีเสื้อสัมพัทธ์', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '46': { bytes: 1, name: 'อากาศภายนอก', unit: '°C', digits: 0, decode: ([a]) => a - 40 },
  '47': { bytes: 1, name: 'ลิ้นปีกผีเสื้อ B', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '49': { bytes: 1, name: 'แป้นคันเร่ง D', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '4A': { bytes: 1, name: 'แป้นคันเร่ง E', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '4C': { bytes: 1, name: 'ลิ้นปีกผีเสื้อที่สั่ง', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '4D': { bytes: 2, name: 'เวลาที่วิ่งขณะไฟเครื่องติด', unit: 'นาที', digits: 0, decode: ([a, b]) => a * 256 + b },
  '4E': { bytes: 2, name: 'เวลาหลังลบโค้ด', unit: 'นาที', digits: 0, decode: ([a, b]) => a * 256 + b },
  '52': { bytes: 1, name: 'สัดส่วนเอทานอล', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '5A': { bytes: 1, name: 'แป้นคันเร่งสัมพัทธ์', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '5B': { bytes: 1, name: 'แบตเตอรี่ไฮบริดที่เหลือ', unit: '%', digits: 0, decode: ([a]) => (a * 100) / 255 },
  '5C': { bytes: 1, name: 'น้ำมันเครื่อง', unit: '°C', digits: 0, decode: ([a]) => a - 40 },
  '5E': { bytes: 2, name: 'อัตราใช้เชื้อเพลิง', unit: 'ลิตร/ชม.', digits: 2, decode: ([a, b]) => (a * 256 + b) / 20 },
  '61': { bytes: 1, name: 'แรงบิดที่ต้องการ', unit: '%', digits: 0, decode: ([a]) => a - 125 },
  '62': { bytes: 1, name: 'แรงบิดจริง', unit: '%', digits: 0, decode: ([a]) => a - 125 },
  '63': { bytes: 2, name: 'แรงบิดอ้างอิง', unit: 'Nm', digits: 0, decode: ([a, b]) => a * 256 + b },
  'A6': { bytes: 4, name: 'เลขไมล์', unit: 'กม.', digits: 1, decode: ([a, b, c, d]) => (a * 2 ** 24 + b * 65536 + c * 256 + d) / 10 },
};

const ERROR_PATTERN =
  /NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS (INIT: ?\.*)?ERROR|BUS BUSY|FB ERROR|DATA ERROR|BUFFER FULL|STOPPED|LV RESET|^\?$/m;

export function findError(text) {
  const match = text.match(ERROR_PATTERN);
  return match ? match[0] : null;
}

/** คืน data bytes ของทุก ECU ที่ตอบ PID นี้ (หนึ่ง array ต่อหนึ่ง ECU) */
export function parseMode01(text, pid, byteCount) {
  const prefix = '41' + pid.toUpperCase();
  const replies = [];
  for (const line of text.split(/[\r\n]+/)) {
    const hex = line.replace(/\s/g, '').toUpperCase();
    if (!/^[0-9A-F]+$/.test(hex) || !hex.startsWith(prefix)) continue;
    const data = hex.slice(prefix.length, prefix.length + byteCount * 2);
    if (data.length < byteCount * 2) continue;
    replies.push(data.match(/../g).map((h) => parseInt(h, 16)));
  }
  return replies;
}

/** ขนาดคำตอบของการถามหลายค่าพร้อมกัน เป็นจำนวนเฟรม CAN */
const framesOf = (pids) => {
  const size = 1 + pids.reduce((sum, pid) => sum + 1 + PIDS[pid].bytes, 0);
  return size <= 7 ? 1 : 1 + Math.ceil((size - 6) / 7);
};

/**
 * แยกคำตอบที่มีหลายค่าในข้อความเดียว คืน Map ของ PID กับ data bytes
 * คืน null ถ้าคำตอบขาด ปนกัน หรือไม่ครบทุกค่าที่ถาม จะได้ไม่มีค่าผิดหลุดขึ้นหน้าปัด
 */
export function parseBatch(text, pids) {
  if (findError(text)) return null;
  const lines = text.split(/[\r\n]+/).map((line) => line.replace(/\s/g, '').toUpperCase()).filter((line) => /^([0-9A-F]:)?[0-9A-F]+$/.test(line));
  let hex;
  if (lines.length === 1) [hex] = lines;
  else {
    // บรรทัดแรกบอกจำนวนไบต์ ที่เหลือเป็นชิ้นส่วนเรียงเลข 0: 1: 2:
    const [size, ...parts] = lines;
    if (!/^[0-9A-F]{3}$/.test(size ?? '') || !parts.every((part, i) => part.startsWith(`${(i % 16).toString(16).toUpperCase()}:`))) return null;
    const length = parseInt(size, 16) * 2;
    hex = parts.map((part) => part.slice(2)).join('');
    if (hex.length < length) return null;
    hex = hex.slice(0, length);
  }
  if (!hex.startsWith('41')) return null;
  const found = new Map();
  for (let i = 2; i < hex.length;) {
    const pid = hex.slice(i, i + 2);
    if (!pids.includes(pid) || found.has(pid)) break;
    const data = hex.slice(i + 2, i + 2 + PIDS[pid].bytes * 2);
    if (data.length < PIDS[pid].bytes * 2) return null;
    found.set(pid, data.match(/../g).map((h) => parseInt(h, 16)));
    i += 2 + data.length;
  }
  return found.size === pids.length ? found : null;
}

/** แปลง bitmask ของ PID 00/20/40... เป็นรายชื่อ PID ที่รองรับ */
export function decodeSupported(basePid, bytes) {
  const base = parseInt(basePid, 16);
  const out = [];
  bytes.forEach((byte, i) => {
    for (let bit = 0; bit < 8; bit++) {
      if (byte & (0x80 >> bit)) {
        out.push((base + i * 8 + bit + 1).toString(16).toUpperCase().padStart(2, '0'));
      }
    }
  });
  return out;
}

// แต่ละแบบคือคำสั่งตั้งค่าก่อนถามรถ ทั้งหมดเป็นการตั้งค่าในอะแดปเตอร์เท่านั้น
const simple = (id, name) => ({ name, setup: ['ATSP' + id] });
const KWP = [simple('5', 'KWP เร็ว'), simple('4', 'KWP ช้า')];
// รถบางรุ่นไม่ตอบที่อยู่กลาง (33) ต้องเรียก ECU เครื่องยนต์โดยตรง
const KWP_DIRECT = ['10', '11', '12'].flatMap((ecu) => [
  { name: `KWP เร็ว ECU ${ecu}`, setup: ['ATSP5', `ATSH82${ecu}F1`, `ATWM81${ecu}F181`] },
  { name: `KWP ช้า ECU ${ecu}`, setup: ['ATSP4', `ATSH82${ecu}F1`, `ATIIA${ecu}`] },
]);
// ลำดับที่ Car Scanner ใช้กับรถคันที่ทดสอบ: ปลุก ECU 13 แบบช้าที่ 9600 baud
const KWP_ECU13 = {
  name: 'KWP ช้า ECU 13 (9600)',
  setup: ['ATSP4', 'ATSH8113F1', 'ATIB96', 'ATIIA13', 'ATM0', 'ATAT1', 'ATAL'],
  oneReply: true,
};
const AUTO = { name: 'อัตโนมัติ', setup: ['ATSP0'], timeout: 20000 };

const ATTEMPTS = {
  kwp: [KWP_ECU13, ...KWP, ...KWP_DIRECT],
  auto: [
    // ECU 13 มาก่อนเพราะใช้เวลาแค่ไม่กี่วินาที และ ELM327 หาแบบนี้เองไม่ได้
    KWP_ECU13, AUTO, ...KWP, simple('3', 'ISO 9141-2'),
    simple('6', 'CAN 11/500'), simple('7', 'CAN 29/500'), simple('8', 'CAN 11/250'), simple('9', 'CAN 29/250'),
    simple('1', 'J1850 PWM'), simple('2', 'J1850 VPW'),
    ...KWP_DIRECT, // ไว้ท้ายสุดเพราะมีเฉพาะรถเก่าบางรุ่นที่ต้องใช้
  ],
};

export class Elm327 {
  constructor(transport, log = () => {}) {
    this.transport = transport;
    this.log = log;
    this.buffer = '';
    this.pending = null;
    this.chain = Promise.resolve();
    this.needsDrain = false;
    this.closed = false;
    this.settleMs = 600;
    this.configured = false;
    this.oneReply = false;
    this.batch = 0; // ถามได้กี่ค่าต่อครั้ง 0 = ทีละค่า
    this.batchTail = false; // บอกจำนวนเฟรมที่รอด้วยไหม
    this.ecus = 0;
    transport.onData = (text) => this.#receive(text);
    transport.onClose = () => this.#close();
  }

  #receive(text) {
    this.buffer += text.replace(/\0/g, '');
    const end = this.buffer.indexOf('>');
    if (end === -1 || !this.pending) return;
    const reply = this.buffer.slice(0, end).trim();
    this.buffer = '';
    this.log('rx', reply);
    this.pending.resolve(reply);
  }

  #close() {
    this.closed = true;
    this.pending?.reject(new ElmError('CLOSED', 'การเชื่อมต่อหลุด'));
  }

  /** ส่งทีละคำสั่งเสมอ เพราะ ELM327 จะหยุดงานเดิมทันทีถ้ามีตัวอักษรใหม่เข้ามา */
  send(command, timeout = 3000) {
    const result = this.chain.then(() => this.#exchange(command, timeout));
    this.chain = result.catch(() => {});
    return result;
  }

  async #exchange(command, timeout) {
    if (this.needsDrain) {
      // คำสั่งก่อนหมดเวลา: รอให้คำตอบที่มาช้าไหลออกก่อน จะได้ไม่ปนกับคำสั่งนี้
      await new Promise((r) => setTimeout(r, 400));
      this.needsDrain = false;
    }
    if (this.closed) throw new ElmError('CLOSED', 'การเชื่อมต่อหลุด');
    this.buffer = '';
    this.log('tx', command);

    let timer;
    const reply = new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      timer = setTimeout(() => {
        this.needsDrain = true;
        this.log('err', `${command}: ไม่ตอบใน ${timeout / 1000} วินาที`);
        reject(new ElmError('TIMEOUT', `อะแดปเตอร์ไม่ตอบคำสั่ง ${command}`));
      }, timeout);
    });
    reply.catch(() => {}); // กัน unhandled rejection ถ้า write พังก่อน
    try {
      await this.transport.write(command + '\r');
      return await reply;
    } finally {
      clearTimeout(timer);
      this.pending = null;
    }
  }

  /** ตั้งค่าอะแดปเตอร์ คืนชื่อรุ่นที่มันรายงาน */
  async initAdapter() {
    await this.send('ATZ', 6000);
    for (const command of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0']) {
      await this.send(command);
    }
    return (await this.send('ATI')).split(/[\r\n]+/).pop().trim();
  }

  /** คืน true เมื่อรถตอบ 0100 ได้ถูกต้อง */
  async #carAnswers(timeout) {
    // บางครั้งเริ่มต้นบัสสำเร็จแต่คำถามแรกหาย จึงถามซ้ำอีกหนึ่งครั้งเฉพาะกรณีนั้น
    for (let i = 0; i < 2; i++) {
      let reply;
      try {
        reply = await this.send('0100', timeout);
      } catch (error) {
        if (error.code === 'CLOSED') throw error;
        return false;
      }
      if (parseMode01(reply, '00', 4).length > 0) return true;
      if (!/INIT: ?\.*OK/.test(reply)) return false;
    }
    return false;
  }

  async #findProtocol(mode, progress, preferred) {
    // ต่อใหม่หลังเคยลองไปแล้ว: ล้าง header เดิมที่อาจค้างในอะแดปเตอร์
    if (this.configured) await this.initAdapter();
    this.configured = true;
    // เริ่มจากแบบที่เคยต่อสำเร็จ แล้วค่อยลองแบบอื่นตามลำดับ
    const last = mode === 'last' && [...ATTEMPTS.kwp, ...ATTEMPTS.auto].find(({ name }) => name === preferred);
    const attempts = last ? [last] : [...(ATTEMPTS[mode] ?? ATTEMPTS.auto)].sort((a, b) => (b.name === preferred) - (a.name === preferred));
    for (const [i, { name, setup, timeout = 12000, oneReply = false }] of attempts.entries()) {
      // แบบก่อนหน้าเปลี่ยน header หรือความเร็วไว้ ต้องล้างก่อนลองแบบใหม่
      if (i > 0 && attempts[i - 1].setup.length > 1) await this.initAdapter();
      progress(`ลอง ${name} (${i + 1}/${attempts.length})`);
      // ปิดบัสเดิมแล้วเว้นช่วงให้ ECU พร้อมรับการเริ่มต้นใหม่ (จำเป็นกับ KWP)
      for (const command of ['ATPC', ...setup, 'ATST96']) {
        await this.send(command).catch((error) => { if (error.code === 'CLOSED') throw error; });
      }
      await new Promise((r) => setTimeout(r, this.settleMs));
      if (await this.#carAnswers(timeout)) {
        this.oneReply = oneReply;
        this.protocolName = name;
        return;
      }
    }
    throw new ElmError('NO_ECU', 'รถไม่ตอบทุกแบบที่ลอง');
  }

  /** ต่อกับ ECU แล้วคืน Set ของ PID ที่รถรองรับ mode: 'auto' | 'kwp' | 'last' (เฉพาะแบบที่เคยต่อได้) */
  async connectEcu(progress = () => {}, mode = 'auto', preferred = null) {
    this.oneReply = false;
    this.batch = 0;
    await this.#findProtocol(mode, progress, preferred);
    const supported = new Set();
    for (let base = 0; base <= 0xc0; base += 0x20) {
      const pid = base.toString(16).toUpperCase().padStart(2, '0');
      const reply = await this.send('01' + pid, 5000);
      const masks = parseMode01(reply, pid, 4);
      if (base === 0 && masks.length === 0) {
        throw new ElmError('NO_ECU', findError(reply) ?? (reply || 'ไม่มีคำตอบ'));
      }
      if (base === 0) this.ecus = masks.length;
      masks.forEach((m) => decodeSupported(pid, m).forEach((p) => supported.add(p)));
      const next = (base + 0x20).toString(16).toUpperCase();
      if (!supported.has(next)) break;
    }
    return supported;
  }

  async readPid(pid) {
    const { bytes, decode } = PIDS[pid];
    // เลข 1 ต่อท้ายบอกอะแดปเตอร์ว่ารอคำตอบเดียวพอ จึงไม่ต้องรอจนหมดเวลา
    let reply = await this.send('01' + pid + (this.oneReply ? '1' : ''));
    if (reply === '?' && this.oneReply) {
      this.oneReply = false; // อะแดปเตอร์ไม่รู้จักรูปแบบนี้
      reply = await this.send('01' + pid);
    }
    const [data] = parseMode01(reply, pid, bytes);
    if (!data) throw new ElmError('NO_DATA', findError(reply) ?? 'อ่านคำตอบไม่ได้');
    return decode(data);
  }

  #batchCommand(pids, tail) {
    return `01${pids.join('')}${tail ? framesOf(pids).toString(16).toUpperCase() : ''}`;
  }

  /** อ่านหลายค่าในคำถามเดียว คืน Map ของ PID กับค่า */
  async readBatch(pids) {
    const reply = await this.send(this.#batchCommand(pids, this.batchTail));
    const found = parseBatch(reply, pids);
    if (!found) throw new ElmError('NO_DATA', findError(reply) ?? 'อ่านคำตอบแบบหลายค่าไม่ได้');
    return new Map([...found].map(([pid, data]) => [pid, PIDS[pid].decode(data)]));
  }

  /**
   * ลองกับรถจริงว่าวิธีไหนเร็วสุดและตอบครบถูกต้องทุกครั้ง ใช้เวลาราวสองวินาที
   * รถที่ไม่ผ่านจะอ่านทีละค่าแบบเดิม
   */
  async tune(pids) {
    // ถ้ามีหลาย ECU ตอบพร้อมกัน คำตอบอาจปนกันหรือถูกตัด จึงไม่เร่ง
    if (this.oneReply || this.ecus !== 1 || !pids.includes('0C')) return;
    const race = async (command, good) => {
      const at = performance.now();
      for (let i = 0; i < 4; i++) {
        try {
          if (!good(await this.send(command, 1500))) return Infinity;
        } catch (error) {
          if (error.code === 'CLOSED') throw error;
          return Infinity;
        }
      }
      return (performance.now() - at) / 4;
    };
    const single = (text) => parseMode01(text, '0C', 2).length === 1;
    const plain = await race('010C', single);
    const short = await race('010C1', single);
    this.oneReply = short < plain * 0.9;
    let best = Math.min(plain, short);
    const isCan = /^A?[6-9]$/.test((await this.send('ATDPN')).trim());
    for (const size of isCan ? [6, 3] : []) {
      const list = pids.slice(0, size);
      if (list.length < 2) break;
      const good = (text) => parseBatch(text, list) !== null;
      const whole = await race(this.#batchCommand(list, false), good);
      const tail = await race(this.#batchCommand(list, true), good);
      // ต้องคุ้มกว่าถามทีละค่าจริง ๆ
      if (Math.min(whole, tail) >= best * list.length * 0.8) continue;
      this.batch = size;
      this.batchTail = tail < whole * 0.9;
      best = Math.min(whole, tail);
      break;
    }
    this.log('info', `วิธีอ่าน: ${this.batch ? `ครั้งละ ${this.batch} ค่า` : 'ทีละค่า'} ใช้ ${best.toFixed(0)} ms ต่อครั้ง (ทีละค่า ${plain.toFixed(0)} / ${short.toFixed(0)} ms)`);
  }

  async readVoltage() {
    const match = (await this.send('ATRV')).match(/(\d+\.\d+)/);
    return match ? Number(match[1]) : null;
  }
}
