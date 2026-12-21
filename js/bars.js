// แถบเล็กใต้ตัวเลข: บอกว่าค่าอยู่ตรงไหนของช่วง และใกล้จุดเตือนแค่ไหน
const RANGE = {
  '0D': [0, 180], '05': [40, 120], volt: [10, 16], boost: [0, 1.5], '0F': [0, 80], '46': [0, 60], '04': [0, 100], '11': [0, 100],
  '2F': [0, 100], '10': [0, 150], '0B': [0, 250], kmpl: [0, 30], avg: [0, 30], lph: [0, 15], hp: [0, 150], vac: [0, 100],
};
const NEAR = 0.06; // เข้าใกล้จุดเตือนภายใน 6% ของช่วง = สีเหลือง
let alerts = null;
let rpmMax = 6000;

export function setBarLimits(next, max) {
  alerts = next;
  rpmMax = max;
}

export const rangeOf = (id) => (id === '0C' ? [0, rpmMax] : RANGE[id]);

/** จุดเตือนล่างและบน เฉพาะหัวข้อที่เปิดไว้ แถบแดงของรอบเครื่องมีเสมอ */
export function limitsOf(id) {
  const at = (key, always = false) => (alerts && (always || alerts[key].on) ? alerts[key].limit : null);
  if (id === '05') return [null, at('heat')];
  if (id === 'volt') return [at('battery'), at('chargeHigh')];
  if (id === 'boost') return [null, at('boost')];
  if (id === '0C') return [null, at('rpm', true)];
  if (id === '0D') return [null, at('speed')];
  return [null, null];
}

export const barHtml = (id) => (rangeOf(id) ? `<i class="level" data-bar="${id}" aria-hidden="true"><i></i></i>` : '');

/** สัดส่วน 0-1 ในช่วง และอยู่ใกล้จุดเตือนหรือไม่ */
export function barState(id, value) {
  const [min, max] = rangeOf(id);
  const share = (v) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  const [low, high] = limitsOf(id);
  const near = value != null && ((low != null && share(value) <= share(low) + NEAR) || (high != null && share(value) >= share(high) - NEAR));
  return { at: value == null ? 0 : share(value), near, low: low == null ? 0 : share(low), high: high == null ? 1 : share(high) };
}

export function paintBar(el, value) {
  const { at, near, low, high } = barState(el.dataset.bar, value);
  el.style.setProperty('--low', `${(low * 100).toFixed(1)}%`);
  el.style.setProperty('--high', `${(high * 100).toFixed(1)}%`);
  el.firstElementChild.style.transform = `scaleX(${at.toFixed(3)})`;
  el.classList.toggle('near', near);
}

/** ขีดค่าสูงสุดล่าสุด: ค้างไว้ 5 วินาทีแล้วหายไป ไม่ขึ้นถ้าชิดกับค่าปัจจุบัน */
export function createHold(keepMs = 5000, gap = 150) {
  let top = null;
  let since = 0;
  return (value, now) => {
    if (value == null) top = null;
    else if (top == null || value >= top || now - since > keepMs) {
      top = value;
      since = now;
    }
    return top != null && top - value > gap ? top : null;
  };
}
