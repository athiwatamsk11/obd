// สแกนข้อมูลจากรถแบบอ่านอย่างเดียว (ไม่มีคำสั่ง 04 ที่ใช้ลบโค้ด)
import { brandOf } from './brand.js';
import { PIDS, findError, parseMode01 } from './elm327.js';

/**
 * รวมคำตอบเป็นข้อความเต็ม รองรับคำตอบยาวของ CAN ที่ ELM327 แบ่งเป็น
 * "014" (ความยาว) ตามด้วย "0:...", "1:..."
 * broken = true เมื่อคำตอบขาดหรือหลาย ECU ตอบแทรกกันจนแยกไม่ได้
 */
export function parseMessages(text) {
  const payloads = [];
  let broken = false;
  let open = null;
  for (const raw of text.split(/[\r\n]+/)) {
    const line = raw.replace(/\s/g, '').toUpperCase();
    const segment = line.match(/^([0-9A-F]):([0-9A-F]+)$/);
    if (/^[0-9A-F]{3}$/.test(line)) {
      if (open) broken = true;
      open = { length: parseInt(line, 16) * 2, hex: '', next: 0 };
    } else if (segment) {
      if (!open || parseInt(segment[1], 16) !== open.next) {
        broken = true;
        open = null;
        continue;
      }
      open.hex += segment[2];
      open.next = (open.next + 1) % 16;
      if (open.hex.length >= open.length) {
        payloads.push(open.hex.slice(0, open.length));
        open = null;
      }
    } else if (/^([0-9A-F]{2})+$/.test(line)) {
      payloads.push(line);
    }
  }
  return { payloads, broken: broken || open !== null };
}

export function decodeDtc(hex) {
  const first = parseInt(hex[0], 16);
  return 'PCBU'[first >> 2] + (first & 3) + hex.slice(1);
}

/** คืน { ok: true, codes } เฉพาะเมื่ออ่านได้ครบจริง ไม่เช่นนั้นคืนเหตุผล */
export function parseDtcs(text, mode, isCan) {
  const { payloads, broken } = parseMessages(text);
  const prefix = '4' + mode[1];
  const replies = payloads.filter((p) => p.startsWith(prefix));
  if (broken) return { ok: false, reason: 'คำตอบไม่ครบ' };
  if (!replies.length) {
    if (payloads.some((p) => p.startsWith('7F'))) return { ok: false, reason: 'รถไม่รองรับ' };
    return { ok: false, reason: findError(text) ?? 'อ่านคำตอบไม่ได้' };
  }
  const codes = new Set();
  for (const reply of replies) {
    // CAN มีไบต์บอกจำนวนโค้ด ส่วนโปรโตคอลเก่าไม่มีและเติม 0000 ให้เต็ม
    // ความยาวไม่ลงตัวแปลว่ารูปแบบไม่ตรงกับโปรโตคอล ห้ามเดาเพราะจะได้โค้ดผิด
    const start = isCan ? 4 : 2;
    if (reply.length < start || (reply.length - start) % 4) return { ok: false, reason: 'รูปแบบคำตอบไม่ตรง' };
    const pairs = reply.slice(start).match(/.{4}/g) ?? [];
    const count = isCan ? parseInt(reply.slice(2, 4), 16) : pairs.length;
    if (Number.isNaN(count) || pairs.length < count) return { ok: false, reason: 'คำตอบไม่ครบ' };
    pairs.slice(0, count).filter((p) => p !== '0000').forEach((p) => codes.add(decodeDtc(p)));
  }
  return { ok: true, codes: [...codes] };
}

/** คำสั่งอ่านโค้ดแบบ KWP2000 ที่ Car Scanner ใช้เมื่อรถไม่ตอบ 03/07 (ไม่มีคำสั่งลบ) */
export const KWP_DTC_COMMANDS = ['1800FF00', '1802FF00', '1802FFFF', '1800FFFF', '18FF00', '17FF00', '13FF00'];

/**
 * อ่านคำตอบของบริการ 18/17/13: [บริการ+40] [จำนวน] แล้วตามด้วยโค้ดละ 2 ไบต์ อาจมีสถานะอีก 1 ไบต์
 * ต้องลงตัวพอดีกับจำนวนที่รถแจ้ง ไม่เช่นนั้นถือว่าไม่ทราบผล
 */
export function parseKwpDtcs(text, command) {
  const { payloads, broken } = parseMessages(text);
  const service = command.slice(0, 2);
  const reply = payloads.find((p) => p.startsWith((parseInt(service, 16) + 0x40).toString(16).toUpperCase()));
  if (broken) return { ok: false, reason: 'คำตอบไม่ครบ' };
  if (!reply) {
    const refused = payloads.find((p) => p.startsWith('7F' + service));
    if (refused) return { ok: false, reason: `รถปฏิเสธ รหัส ${refused.slice(4, 6)}` };
    return { ok: false, reason: findError(text) ?? 'อ่านคำตอบไม่ได้' };
  }
  const count = parseInt(reply.slice(2, 4), 16);
  const body = reply.slice(4);
  const size = [6, 4].find((n) => body.length === count * n);
  if (Number.isNaN(count) || !size) return { ok: false, answered: true, reason: `ไม่รู้จักรูปแบบ ${reply}` };
  const codes = [];
  for (let i = 0; i < body.length; i += size) codes.push(decodeDtc(body.slice(i, i + 4)));
  return { ok: true, codes: [...new Set(codes)] };
}

export function parseVin(text) {
  const { payloads, broken } = parseMessages(text);
  if (broken) return null;
  const vin = payloads
    .filter((p) => p.startsWith('4902'))
    .map((p) => p.slice(6))
    .join('')
    .replace(/../g, (h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/[^A-HJ-NPR-Z0-9]/g, '');
  return vin.length === 17 ? vin : null;
}

const CONTINUOUS = ['การจุดระเบิดผิดพลาด', 'ระบบเชื้อเพลิง', 'ชิ้นส่วนทั่วไป'];
const GASOLINE = ['แคทาลิติก', 'แคทาลิติกแบบอุ่น', 'ระบบไอระเหย (EVAP)', 'อากาศส่วนที่สอง', 'กรองเขม่า/แอร์', 'เซ็นเซอร์ออกซิเจน', 'ฮีตเตอร์เซ็นเซอร์ออกซิเจน', 'EGR/VVT'];
const DIESEL = ['แคทาลิติก NMHC', 'NOx/SCR', null, 'แรงดันบูสต์', null, 'เซ็นเซอร์ไอเสีย', 'กรองเขม่า (DPF)', 'EGR/VVT'];

/** แปลคำตอบ 0101: ไฟเครื่องยนต์ จำนวนโค้ด และผลตรวจระบบไอเสีย */
export function decodeStatus([a, b, c, d]) {
  const monitors = [];
  CONTINUOUS.forEach((name, i) => {
    if (b & (1 << i)) monitors.push({ name, ready: !(b & (0x10 << i)) });
  });
  (b & 0x08 ? DIESEL : GASOLINE).forEach((name, i) => {
    if (name && c & (1 << i)) monitors.push({ name, ready: !(d & (1 << i)) });
  });
  return { mil: Boolean(a & 0x80), count: a & 0x7f, monitors };
}

const DTC_MODES = [['03', 'โค้ดปัจจุบัน'], ['07', 'โค้ดรอยืนยัน'], ['0A', 'โค้ดถาวร']];

export async function runScan(elm, supported, progress = () => {}) {
  // ข้ามค่าที่อ่านไม่ได้ แต่ถ้าสายหลุดให้หยุดทั้งการสแกน
  const ask = async (command, timeout) => {
    try {
      return await elm.send(command, timeout);
    } catch (error) {
      if (error.code === 'CLOSED') throw error;
      return '';
    }
  };

  progress('กำลังอ่านข้อมูลรถ');
  const protocol = (await ask('ATDPN')).trim().replace(/^A(?=.)/, '');
  const isCan = /^[6-9A-C]$/.test(protocol);
  const protocolName = (await ask('ATDP')).replace(/^AUTO,\s*/, '').trim();
  const vin = parseVin(await ask('0902', 6000));

  progress('กำลังอ่านโค้ดปัญหา');
  const statuses = parseMode01(await ask('0101'), '01', 4).map(decodeStatus);
  const dtcs = [];
  for (const [mode, name] of DTC_MODES) {
    dtcs.push({ name, ...parseDtcs(await ask(mode, 6000), mode, isCan) });
  }

  if (/^[345]$/.test(protocol) && !dtcs.some((d) => d.ok)) {
    // รถที่ไม่ตอบคำสั่งมาตรฐาน: ลองแบบ KWP จนกว่าจะมีคำตอบ
    let found;
    const tried = [];
    for (const command of KWP_DTC_COMMANDS) {
      progress(`กำลังอ่านโค้ดปัญหาแบบ KWP (${command})`);
      const result = parseKwpDtcs(await ask(command, 6000), command);
      tried.push(`${command}: ${result.reason ?? 'ตอบ'}`);
      if (result.ok || result.answered) {
        found = { name: `โค้ดแบบ KWP (${command})`, ...result };
        break;
      }
    }
    dtcs.push(found ?? { name: 'โค้ดแบบ KWP', ok: false, reason: tried.join(', ') });
  }

  const known = [...supported].filter((pid) => PIDS[pid]).sort();
  const values = [];
  for (const [i, pid] of known.entries()) {
    progress(`กำลังอ่านเซ็นเซอร์ ${i + 1}/${known.length}`);
    const { name, unit, digits = 0, show = (v) => v.toFixed(digits) } = PIDS[pid];
    try {
      values.push({ pid, name, unit, text: show(await elm.readPid(pid)) });
    } catch (error) {
      if (error.code === 'CLOSED') throw error;
      values.push({ pid, name, unit: '', text: 'อ่านไม่ได้' });
    }
  }
  const unknown = [...supported]
    .filter((pid) => !PIDS[pid] && pid !== '01' && parseInt(pid, 16) % 0x20 !== 0).sort();
  return { time: new Date(), vin, protocolName, voltage: await elm.readVoltage(), statuses, dtcs, values, unknown };
}

/** แปลงผลเป็นหัวข้อกับแถว ใช้ร่วมกันทั้งหน้าจอและข้อความคัดลอก */
export function describe(result) {
  const mil = result.statuses.some((s) => s.mil);
  const count = result.statuses.reduce((sum, s) => sum + s.count, 0);
  const monitors = result.statuses.flatMap((s) => s.monitors);
  return [
    { title: 'โค้ดปัญหา', rows: [
      ['ไฟเครื่องยนต์', result.statuses.length ? (mil ? 'ติด' : 'ไม่ติด') : 'อ่านไม่ได้', mil ? 'bad' : ''],
      ['จำนวนโค้ดที่ ECU แจ้ง', result.statuses.length ? String(count) : 'อ่านไม่ได้', count ? 'bad' : ''],
      ...result.dtcs.map((d) => [
        d.name,
        d.ok ? d.codes.join(', ') || 'ไม่พบ' : `ไม่ทราบผล (${d.reason})`,
        d.ok && d.codes.length ? 'bad' : '',
      ]),
    ] },
    { title: 'ข้อมูลรถ', rows: [
      ...(brandOf(result.vin) ? [['ยี่ห้อ', brandOf(result.vin), '']] : []),
      ['เลขตัวถัง (VIN)', result.vin ?? 'อ่านไม่ได้', ''],
      ['โปรโตคอล', result.protocolName || 'อ่านไม่ได้', ''],
      ['แรงดันแบต', result.voltage == null ? 'อ่านไม่ได้' : `${result.voltage.toFixed(1)} V`, ''],
    ] },
    { title: 'ค่าเซ็นเซอร์', rows: result.values.map((v) => [v.name, `${v.text} ${v.unit}`.trim(), '']) },
    { title: 'ความพร้อมระบบไอเสีย', rows: monitors.map((m) => [m.name, m.ready ? 'ตรวจครบแล้ว' : 'ยังตรวจไม่ครบ', '']) },
    { title: 'PID ที่รถรองรับแต่ยังไม่มีสูตร', rows: result.unknown.length ? [['รายการ', result.unknown.join(' '), '']] : [] },
  ].filter((section) => section.rows.length);
}

/** สรุปบรรทัดเดียว: [สถานะ, ข้อความ] จะบอกว่าไม่พบโค้ดเฉพาะเมื่อรถตอบจริง */
export function verdict({ statuses, dtcs }) {
  const codes = new Set(dtcs.flatMap((d) => (d.ok ? d.codes : [])));
  if (codes.size) return ['bad', `พบโค้ดปัญหา ${codes.size} รายการ`];
  if (statuses.some((s) => s.mil || s.count)) return ['bad', 'รถแจ้งว่ามีปัญหา แต่อ่านโค้ดไม่ได้'];
  if (dtcs.some((d) => d.ok)) return ['ok', 'ไม่พบโค้ดปัญหา'];
  return ['', 'ยังไม่ทราบว่ามีโค้ดปัญหาหรือไม่ รถไม่ตอบคำสั่งอ่านโค้ด'];
}

export function toText(result) {
  const lines = [`ผลสแกน OBD ${result.time.toLocaleString('th-TH')}`];
  for (const { title, rows } of describe(result)) {
    lines.push('', `[${title}]`, ...rows.map(([name, value]) => `${name}: ${value}`));
  }
  return lines.join('\n');
}
