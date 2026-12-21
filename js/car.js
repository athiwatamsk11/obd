// ค่าที่จำแยกตามรถแต่ละคัน: ชื่อ ค่าที่เลือกอ่าน ช่องที่ 4 บนหน้าปัด เทอร์โบ และเกณฑ์เตือน
import { DERIVED, fuelPid, needs } from './derived.js';
import { PIDS } from './elm327.js';

export const FAST = ['0C', '0D']; // อ่านทุกรอบเสมอ
const USUAL = ['05', '5C', '0B', '0F', '10', '04', '11', '2F', '46'];
const FIXED = ['0C', '0D', '05', '0F', 'volt']; // มีที่ของตัวเองบนหน้าปัดอยู่แล้ว
const SLOT_ORDER = ['kmpl', '04', '2F', '11', '10', '46'];
export const MAX_PICKS = 12;
// Yaris ที่วัดจริงลดการชาร์จเหลือ 12.0–12.4 V เป็นช่วงยาวขณะขับ แล้วกลับขึ้นไปเอง
const SMART_CHARGE = 11.8;

export const carKey = (supported) => [...supported].sort().join('');

/** ค่าที่รถมีและแอปมีสูตร ไม่รวมค่าที่อ่านทุกรอบอยู่แล้ว */
export const choices = (supported) => [...supported].filter((pid) => PIDS[pid] && !FAST.includes(pid)).sort();

/** own = Sport Rider ใช้ค่าเดิมทุกอย่าง, รถที่ส่งองศาจุดระเบิดถือว่าเป็นเบนซิน */
export function newCar(supported, own) {
  const petrol = !own && supported.has('0E');
  return {
    name: own ? 'Sport Rider' : petrol ? 'รถเบนซิน' : 'รถคันใหม่',
    pids: [...supported].sort(),
    picks: USUAL.filter((pid) => supported.has(pid)),
    boost: !petrol && supported.has('0B'),
    slot: null,
    petrol,
    derived: Object.keys(DERIVED),
    fuel: 'e10',
    price: null,
    factor: 1,
    dial: petrol ? 8000 : 6000,
    alerts: petrol ? { rpm: { on: false, limit: 6000 }, chargeLow: { on: true, limit: SMART_CHARGE } } : null,
  };
}

/** รถเบนซินที่จำเกณฑ์เริ่มต้นเดิม 12.6 ไว้ เปลี่ยนเป็นเกณฑ์ใหม่ครั้งเดียว ค่าที่ผู้ใช้ปรับเองไม่แตะ */
export function calmCharge(car) {
  if (!car.petrol || car.calm) return car;
  const old = car.alerts?.chargeLow;
  const limit = !old || old.limit === 12.6 ? SMART_CHARGE : old.limit;
  return { ...car, calm: true, alerts: { ...car.alerts, chargeLow: { on: old?.on ?? true, limit } } };
}

/** ค่าคำนวณที่รถคันนี้ทำได้ และที่ผู้ใช้เปิดไว้ */
export const derivable = (car) => Object.keys(DERIVED).filter((id) => needs(id, car));
export const derivedList = (car) => derivable(car).filter((id) => car.derived.includes(id));

/** ค่าที่ต้องอ่านเสมอเพราะมีอย่างอื่นใช้ต่อ */
export function required(car) {
  const all = ['05', ...(car.boost ? ['0B'] : []), fuelPid(car), ...derivedList(car).flatMap((id) => needs(id, car))];
  return [...new Set(all)].filter((pid) => pid && car.pids.includes(pid));
}

/** ค่าที่อ่านสลับกันรอบละหนึ่งค่า หม้อน้ำอ่านเสมอเพราะใช้เตือน */
export function slowList(car) {
  const has = new Set(car.pids);
  const picks = car.picks.filter((pid) => has.has(pid) && PIDS[pid] && !FAST.includes(pid));
  return [...new Set([...(has.has('05') ? ['05'] : []), ...picks, ...required(car)]), 'volt'];
}

/**
 * ลำดับเมื่อรถตอบได้ทีละค่า รถที่มีบูสต์: รอบเครื่องสองครั้งต่อรอบให้เข็มตามทัน ความเร็วและบูสต์รอบละครั้ง
 * ค่าที่เปลี่ยนช้าอ่านรอบเว้นรอบ รถอื่น: ค่าเร็วทุกรอบ ค่าที่ใช้คิดน้ำมันทุก 3 รอบ ที่เหลือสลับกัน
 */
export function singleOrder(car, fast, burn, round, next) {
  const quick = car.boost && !burn && slowList(car).includes('0B') && fast.length === 2;
  const rest = slowList(car).filter((id) => id !== burn && !(quick && id === '0B'));
  const order = quick ? ['0C', '0D', '0C', '0B'] : [...fast];
  if (quick && round % 2) return { order, next, wrapped: false };
  if (burn && round % 3 === 2) return { order: [...order, burn], next, wrapped: false };
  return { order: [...order, rest[next % rest.length]], next: next + 1, wrapped: next % rest.length === 0 };
}

export const slotChoices = (car) => [
  ...(car.boost ? ['boost'] : []), ...derivedList(car), ...slowList(car).filter((id) => !FIXED.includes(id) && !PIDS[id]?.show),
];

/** ค่าที่ใช้ในช่องที่ 4 ถ้าที่เลือกไว้ใช้ไม่ได้แล้วจะเลือกให้ */
export function slotOf(car) {
  const list = slotChoices(car);
  if (list.includes(car.slot)) return car.slot;
  return ['boost', ...SLOT_ORDER].find((id) => list.includes(id)) ?? list[0] ?? 'clock';
}

/** หน้าปัดวัดรอบต้องกว้างกว่าแถบแดงเสมอ */
export const dialOf = (car, redline) => Math.max(car?.dial ?? 6000, redline > 5500 ? 8000 : 6000);
