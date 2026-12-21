// หัวข้อการเตือนและเกณฑ์ที่ผู้ใช้ปรับได้ ค่าเริ่มต้นเป็นค่ากว้าง ๆ ไม่ใช่สเปกของรถรุ่นใด
// below = เตือนเมื่อต่ำกว่า, engine = ใช้เฉพาะตอนเครื่องติด (true) หรือดับ (false)
export const ALERTS = {
  heat: { id: '05', name: 'หม้อน้ำร้อน', unit: '°C', limit: 105, min: 90, max: 115, step: 1, on: true, warn: 'ร้อนถึง' },
  chargeLow: { id: 'volt', engine: true, below: true, name: 'ไฟชาร์จต่ำ', hint: 'ขณะเครื่องติด', unit: 'V', limit: 12.6, min: 11.5, max: 13.8, step: 0.1, on: true, warn: 'ไฟชาร์จต่ำกว่า' },
  chargeHigh: { id: 'volt', engine: true, name: 'ไฟชาร์จสูง', hint: 'ขณะเครื่องติด', unit: 'V', limit: 15, min: 14.4, max: 16, step: 0.1, on: true, warn: 'ไฟชาร์จถึง' },
  battery: { id: 'volt', engine: false, below: true, name: 'แบตอ่อน', hint: 'ขณะเครื่องดับ', unit: 'V', limit: 11.8, min: 11, max: 12.6, step: 0.1, on: true, warn: 'แบตต่ำกว่า' },
  boost: { id: 'boost', name: 'บูสต์เทอร์โบสูง', hint: 'ยังไม่มีค่าจากสเปกรถ ตั้งตามที่ช่างแนะนำ', unit: 'bar', limit: 1, min: 0.3, max: 1.5, step: 0.05, on: false, warn: 'บูสต์ถึง' },
  rpm: { id: '0C', name: 'รอบเครื่องสูง', hint: 'แถบแดงบนวัดรอบเริ่มที่ตัวเลขนี้ด้วย แม้ปิดการเตือน', unit: 'rpm', limit: 4400, min: 3000, max: 7500, step: 100, on: false, warn: 'ถึง' },
  speed: { id: '0D', name: 'ความเร็วเกิน', unit: 'กม./ชม.', limit: 120, min: 40, max: 200, step: 5, on: false, warn: 'ถึง' },
};

const digits = (step) => (String(step).split('.')[1] ?? '').length;
export const limitText = (key, limit) => limit.toFixed(digits(ALERTS[key].step));

/** ขยับเกณฑ์ทีละขั้น ไม่ให้ออกนอกช่วงที่สมเหตุผล */
export function nudge(key, limit, steps) {
  const { min, max, step } = ALERTS[key];
  const moved = Number((limit + steps * step).toFixed(digits(step)));
  return Math.min(max, Math.max(min, moved));
}

/** รวมค่าที่จำไว้กับค่าเริ่มต้น ค่าที่เสียหรือเกินช่วงจะกลับเป็นค่าเริ่มต้น */
export function readAlerts(saved) {
  return Object.fromEntries(Object.entries(ALERTS).map(([key, { limit, min, max, on }]) => {
    const old = saved?.[key];
    const valid = Number.isFinite(old?.limit) && old.limit >= min && old.limit <= max;
    return [key, { on: typeof old?.on === 'boolean' ? old.on : on, limit: valid ? old.limit : limit }];
  }));
}

/** หัวข้อที่กำลังเตือนสำหรับค่านี้ หรือ null */
export function activeAlert(alerts, id, value, rpm) {
  if (value == null) return null;
  return Object.keys(ALERTS).find((key) => {
    const rule = ALERTS[key];
    const { on, limit } = alerts[key];
    if (!on || rule.id !== id) return false;
    if (rule.engine !== undefined && (rpm == null || rpm >= 300 !== rule.engine)) return false;
    return rule.below ? value < limit : value >= limit;
  }) ?? null;
}

/** ข้อความใต้ค่า: [สถานะ, ข้อความ] หรือ null ถ้าไม่มีอะไรจะบอก */
export function judge(alerts, id, value, rpm) {
  if (value == null) return ['', ''];
  const key = activeAlert(alerts, id, value, rpm);
  if (key) return ['bad', `⚠ ${ALERTS[key].warn} ${limitText(key, alerts[key].limit)}`];
  if (id === '05') {
    if (value < 60) return ['', 'กำลังอุ่นเครื่อง'];
    return ['', alerts.heat.on ? `เตือนที่ ${alerts.heat.limit}` : 'ปิดการเตือนอยู่'];
  }
  if (id === 'volt' && rpm != null) {
    if (rpm < 300) return ['', 'เครื่องดับอยู่'];
    if (value < 12.6) return ['', 'ชาร์จน้อยอยู่'];
    return ['', alerts.chargeLow.on && alerts.chargeHigh.on ? 'ไฟชาร์จปกติ' : 'เครื่องติดอยู่'];
  }
  return null;
}
