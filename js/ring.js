// หน้าปัดวงรอบเครื่อง: วงนอกเป็นรอบ ข้างในเป็นตัวเลขความเร็วและรอบ
import { symbol } from './icons.js';

const C = 179, R = 166;
let MAX = 6000;
const FROM = -135, SWEEP = 270; // วัดจากแนวตั้งตามเข็มนาฬิกา
const at = (angle, r) => {
  const a = ((angle - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)].map((n) => n.toFixed(1));
};
const angleOf = (rpm) => FROM + (rpm / MAX) * SWEEP;
const arc = (from, to) => `M${at(from, R).join(' ')}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${at(to, R).join(' ')}`;
const UNITS = { '0D': 'กม./ชม.', '0C': 'rpm' };

let root = null;

export function initRing(element) {
  root = element;
  draw(4400);
}

function draw(redline) {
  let marks = '';
  for (let k = 0; k <= MAX / 1000; k++) {
    const angle = angleOf(k * 1000);
    const [x1, y1] = at(angle, 153), [x2, y2] = at(angle, 145), [x, y] = at(angle, 132);
    marks += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><text class="num" x="${x}" y="${y}">${k}</text>`;
  }
  root.innerHTML = `<svg viewBox="0 0 358 326" role="img" aria-label="วัดรอบและความเร็ว">
    <path class="track" d="${arc(FROM, FROM + SWEEP)}"/><path class="red"/>
    <path class="value" pathLength="1" d="${arc(FROM, FROM + SWEEP)}"/>${marks}<path class="mark off" d="M${C} ${C - 156}V${C - 176}"/>
    <g data-ring="0D"><text class="big" x="${C}" y="208">--</text><text class="unit" x="${C}" y="236">${UNITS['0D']}</text>${symbol('0D', 129, 230, 1, 'data-by')}</g>
    <g data-ring="0C"><text class="small" x="${C}" y="296">--</text><text class="unit" x="${C}" y="319">${UNITS['0C']}</text>${symbol('0C', 143, 313, 0.9, 'data-by')}</g></svg>`;
  root.querySelector('.red').setAttribute('d', arc(angleOf(redline), FROM + SWEEP));
  setRing('0C', null);
}

export function setRingRedline(rpm, max) {
  MAX = max;
  draw(rpm);
}

/** ขีดรอบสูงสุดล่าสุด */
export function setRingHold(rpm) {
  const mark = root.querySelector('.mark');
  mark.classList.toggle('off', rpm == null);
  if (rpm != null) mark.style.transform = `rotate(${angleOf(Math.min(MAX, rpm))}deg)`;
}

export function setRing(id, value, bad = false, note = '') {
  const group = root.querySelector(`[data-ring="${id}"]`);
  const [number, unit] = group.children;
  number.textContent = value == null ? '--' : value.toFixed(0);
  unit.textContent = bad ? note : UNITS[id];
  group.classList.toggle('bad', bad);
  if (id !== '0C') return;
  const share = Math.min(1, Math.max(0, (value ?? 0) / MAX));
  root.querySelector('.value').style.strokeDasharray = `${share} 2`;
  root.querySelector('.value').classList.toggle('bad', bad);
}
