// ค่าที่คำนวณเองจากค่าที่รถส่งมา ทุกตัวเป็นค่าประมาณ
import { PIDS } from './elm327.js';

export const DERIVED = {
  kmpl: { name: 'อัตราสิ้นเปลือง', unit: 'กม./ลิตร', digits: 1 },
  avg: { name: 'สิ้นเปลืองเฉลี่ยทริป', unit: 'กม./ลิตร', digits: 1 },
  lph: { name: 'น้ำมันที่ใช้', unit: 'ลิตร/ชม.', digits: 1 },
  hp: { name: 'แรงม้าประมาณ', unit: 'แรงม้า', digits: 0 },
  vac: { name: 'แรงดูดท่อไอดี', unit: 'kPa', digits: 0 },
  trim: { name: 'ปรับเชื้อเพลิงรวม', unit: '%', digits: 1 },
};
/** ชื่อ หน่วย และทศนิยมของทุกค่า */
export const META = { ...PIDS, ...DERIVED };

// อัตราอากาศต่อน้ำมันที่เผาไหม้พอดี และน้ำหนักน้ำมันกรัมต่อลิตร
export const FUELS = {
  e10: { name: 'แก๊สโซฮอล์ 91/95 (E10)', afr: 14.1, density: 749 },
  e20: { name: 'E20', afr: 13.5, density: 753 },
  e85: { name: 'E85', afr: 9.8, density: 781 },
  e0: { name: 'เบนซินล้วน', afr: 14.7, density: 745 },
};

/** PID ที่ใช้คิดน้ำมัน: 5E รถบอกเอง, 10 คิดจากอากาศ (เบนซินเท่านั้น เพราะดีเซลใช้อากาศเกิน) */
export function fuelPid(car) {
  if (car.pids.includes('5E')) return '5E';
  return car.petrol && car.pids.includes('10') ? '10' : null;
}

/** ค่าที่ต้องอ่านเพื่อคำนวณตัวนี้ หรือ null ถ้ารถคันนี้คำนวณไม่ได้ */
export function needs(id, car) {
  const has = (...pids) => (pids.every((pid) => car.pids.includes(pid)) ? pids : null);
  if (id === 'hp') return car.petrol ? has('10') : null;
  if (id === 'vac') return has('0B', '33') && ['0B'];
  if (id === 'trim') return has('06', '07');
  const pid = fuelPid(car);
  return pid && [pid];
}

export const litresPerHour = (pid, value, fuel, factor = 1) => {
  const { afr, density } = FUELS[fuel] ?? FUELS.e10;
  return (pid === '5E' ? value : (value * 3600) / (afr * density)) * factor;
};
// พลังงานราว 2.95 kJ ต่ออากาศ 1 กรัม เครื่องเปลี่ยนเป็นแรงได้ราว 30%
export const horsepower = (maf) => (maf * 2.95 * 0.3) / 0.7355;
/** จอดอยู่ไม่มี กม./ลิตร และปล่อยไหลไม่ให้ตัวเลขพุ่งเกินจริง */
export const kmPerLitre = (speed, lph) => (speed > 0 && lph > 0 ? Math.min(50, speed / lph) : null);
/** ตัวคูณใหม่หลังเทียบกับน้ำมันที่เติมจริง */
export const calibrate = (factor, estimated, actual) => Math.min(1.6, Math.max(0.6, (factor * actual) / estimated));
