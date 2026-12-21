// ค่าที่จำแยกตามรถแต่ละคัน: ชื่อ ค่าที่เลือกอ่าน ช่องที่ 4 บนหน้าปัด เทอร์โบ และเกณฑ์เตือน
import { PIDS } from './elm327.js';

export const FAST = ['0C', '0D']; // อ่านทุกรอบเสมอ
const USUAL = ['05', '5C', '0B', '0F', '10', '04', '11', '2F', '46'];
const FIXED = ['0C', '0D', '05', '0F', 'volt']; // มีที่ของตัวเองบนหน้าปัดอยู่แล้ว
const SLOT_ORDER = ['04', '2F', '11', '10', '46'];
export const MAX_PICKS = 12;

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
    dial: petrol ? 8000 : 6000,
    alerts: petrol ? { rpm: { on: false, limit: 6000 } } : null,
  };
}

/** ค่าที่อ่านสลับกันรอบละหนึ่งค่า หม้อน้ำอ่านเสมอเพราะใช้เตือน */
export function slowList(car) {
  const has = new Set(car.pids);
  const picks = car.picks.filter((pid) => has.has(pid) && PIDS[pid] && !FAST.includes(pid));
  if (has.has('05') && !picks.includes('05')) picks.unshift('05');
  if (car.boost && has.has('0B') && !picks.includes('0B')) picks.push('0B');
  return [...picks, 'volt'];
}

export const slotChoices = (car) => [
  ...(car.boost ? ['boost'] : []), ...slowList(car).filter((id) => !FIXED.includes(id)),
];

/** ค่าที่ใช้ในช่องที่ 4 ถ้าที่เลือกไว้ใช้ไม่ได้แล้วจะเลือกให้ */
export function slotOf(car) {
  const list = slotChoices(car);
  if (list.includes(car.slot)) return car.slot;
  return ['boost', ...SLOT_ORDER].find((id) => list.includes(id)) ?? list[0] ?? 'clock';
}

/** หน้าปัดวัดรอบต้องกว้างกว่าแถบแดงเสมอ */
export const dialOf = (car, redline) => Math.max(car?.dial ?? 6000, redline > 5500 ? 8000 : 6000);
