// ไฟล์บันทึกสำหรับส่งให้ผู้พัฒนา: ขั้นตอนการต่อ ผลสำรวจรถ และสถิติระหว่างอ่านค่าสด
import { findError, parseMode01 } from './elm327.js';

const MAX_LINES = 1500;
const LIVE_SAMPLE = 80; // ระหว่างอ่านค่าสดเก็บข้อความดิบแค่ช่วงแรก ที่เหลือเก็บเป็นสถิติ
const HIDDEN = '[ซ่อนเลขตัวถัง]';

export function createReport(clock = () => Date.now()) {
  let started = clock();
  let lines = [];
  let sections = [];
  let stats = new Map();
  let live = null; // { left, from }
  let asked = null; // { command, at }

  // เผื่อที่ไว้ให้ข้อผิดพลาดที่เกิดทีหลังเสมอ
  const put = (text, extra = 0) => {
    if (lines.length < MAX_LINES + extra) lines.push(`${((clock() - started) / 1000).toFixed(2).padStart(8)} ${text}`);
  };
  return {
    start() {
      started = clock();
      [lines, sections, stats, live, asked] = [[], [], new Map(), null, null];
    },
    get started() { return started; },
    /** เริ่มอ่านค่าสดแล้ว */
    live() {
      live = { left: LIVE_SAMPLE, from: live?.from ?? clock() };
      put('== เริ่มอ่านค่าสด');
    },
    paused() { live = live && { ...live, left: 0, off: true }; },
    add(kind, raw) {
      const now = clock();
      const text = raw.replace(/[\r\n]+/g, ' | ');
      const sampling = !live || live.off || live.left-- > 0;
      if (kind === 'tx') {
        asked = { command: text, at: now };
        if (sampling) put(`> ${text}`);
        return;
      }
      if (kind === 'rx' && asked) {
        const { command, at } = asked;
        asked = null;
        const ms = now - at;
        const secret = command.startsWith('0902') || /4902/.test(text.replace(/\s/g, ''));
        if (live && !live.off) {
          const s = stats.get(command) ?? { n: 0, bad: 0, sum: 0, min: Infinity, max: 0, first: secret ? HIDDEN : text };
          s.n++;
          s.bad += findError(raw) ? 1 : 0;
          s.sum += ms;
          s.min = Math.min(s.min, ms);
          s.max = Math.max(s.max, ms);
          s.last = secret ? HIDDEN : text;
          stats.set(command, s);
        }
        if (sampling) put(`< ${secret ? HIDDEN : text}  (${ms.toFixed(0)} ms)`);
        return;
      }
      put(`${kind === 'err' ? '!' : '-'} ${text}`, 500);
    },
    section(title, body) { sections.push(`[${title}]\n${body}`); },
    toText(header, csv = '', survey = '') {
      const rows = [...stats].map(([command, s]) =>
        `${command}: ${s.n} ครั้ง, ผิดพลาด ${s.bad}, ${s.min.toFixed(0)}/${(s.sum / s.n).toFixed(0)}/${s.max.toFixed(0)} ms, แรก ${s.first}, ล่าสุด ${s.last}`);
      return [
        'บันทึกการเชื่อมต่อ OBD',
        ...Object.entries(header).map(([name, value]) => `${name}: ${value}`),
        '', ...(survey ? [survey, ''] : []), ...sections.flatMap((s) => [s, '']),
        '[สถิติค่าสด คำสั่ง: จำนวน, ผิดพลาด, เร็วสุด/เฉลี่ย/ช้าสุด]', ...(rows.length ? rows : ['ยังไม่ได้อ่านค่าสด']),
        '', '[ข้อความดิบ]', ...lines,
        ...(csv ? ['', '[ค่าที่บันทึกระหว่างขับ]', csv.trim()] : []),
        '',
      ].join('\n');
    },
  };
}

/**
 * สำรวจรถหนึ่งครั้ง อ่านอย่างเดียว: ECU ไหนตอบบ้าง ทุกค่าที่รองรับ และวิธีถามแบบไหนเร็วสุด
 * ไม่ถามเลขตัวถัง
 */
export async function survey(elm, supported, progress = () => {}, clock = () => performance.now()) {
  const out = [];
  const ask = async (command, timeout = 4000) => {
    const at = clock();
    try {
      const text = await elm.send(command, timeout);
      return { text, ms: clock() - at };
    } catch (error) {
      if (error.code === 'CLOSED') throw error;
      return { text: 'ไม่ตอบ', ms: clock() - at };
    }
  };
  const note = async (command, timeout) => {
    const { text, ms } = await ask(command, timeout);
    out.push(`${command}: ${text.replace(/[\r\n]+/g, ' | ')} (${ms.toFixed(0)} ms)`);
    return text;
  };

  progress('กำลังดูอะแดปเตอร์และโปรโตคอล');
  for (const command of ['ATI', 'AT@1', 'ATRV', 'ATDP']) await note(command);
  const isCan = /^A?[6-9A-C]$/.test((await note('ATDPN')).trim());

  progress('กำลังดูว่า ECU ตัวไหนตอบ');
  try {
    for (const command of ['ATH1', '0100', '010C', '0900']) await note(command);
  } finally {
    // ต้องปิด header เสมอ ไม่เช่นนั้นการอ่านค่าปกติจะอ่านคำตอบไม่ออก
    await ask('ATH0');
  }
  if (isCan) for (const command of ['0904', '090A']) await note(command, 6000);

  const pids = [...supported].filter((pid) => parseInt(pid, 16) % 0x20 !== 0).sort();
  out.push(`รองรับ ${pids.length} ค่า: ${pids.join(' ')}`);
  for (const [i, pid] of pids.entries()) {
    progress(`กำลังอ่านค่าที่ ${i + 1}/${pids.length}`);
    await note('01' + pid);
  }

  progress('กำลังวัดความเร็วการอ่าน');
  const race = async (command, good) => {
    let total = 0;
    let ok = 0;
    for (let i = 0; i < 10; i++) {
      const { text, ms } = await ask(command);
      total += ms;
      if (good(text)) ok++;
      if (i === 1 && !ok) break; // ใช้ไม่ได้ ไม่ต้องลองต่อ
    }
    out.push(`ความเร็ว ${command}: ได้คำตอบ ${ok}/10, เฉลี่ย ${(total / 10).toFixed(0)} ms`);
  };
  const single = (text) => parseMode01(text, '0C', 2).length > 0;
  await race('010C', single);
  await race('010C1', single);
  if (isCan) {
    // CAN ถามหลายค่าในครั้งเดียวได้ ถ้าใช้ได้หน้าปัดจะเร็วขึ้นมาก
    const several = (text) => /410C/.test(text.replace(/[\s:]/g, '')) && !findError(text);
    await note('010C0D');
    await race('010C0D', several);
    await note('010C0D05');
    await race('010C0D05', several);
  }
  return out.join('\n');
}
