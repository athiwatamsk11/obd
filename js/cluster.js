// เรือนไมล์โดมก้นตัด: แถบแสงมีขีดถี่ เข็มแดงยาว และบาร์น้ำหล่อเย็น/แบตเป็นแท่งสี
import { icon } from './icons.js';

const C = 150;
const FROM = -120, SWEEP = 240; // วัดจากแนวตั้งตามเข็มนาฬิกา
const FLOOR = 240; // ระดับเส้นตัดก้นโดม
const EDGE = 128.4; // มุมที่ขอบโดมรัศมี 145 ชนเส้นตัด

const at = (angle, r) => {
  const a = ((angle - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)].map((n) => n.toFixed(1));
};
const arc = (from, to, r) => `M${at(from, r).join(' ')}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${at(to, r).join(' ')}`;
const DOME = `${arc(-EDGE, EDGE, 145)}Z`;


const GAUGES = {
  tach: { max: 6000, step: 1000, mid: 500, minor: 100, label: (v) => v / 1000, unit: 'x1000 rpm', size: 24, red: 4400 },
  // แถบแดงของความเร็วเป็นการตกแต่งตามแบบ ไม่ใช่ขีดจำกัดของรถ
  speed: { max: 240, step: 20, mid: 10, minor: 2, label: (v) => v, unit: 'km/h', size: 15, red: 180 },
};

function gauge(key) {
  const { max, step, mid, minor, label, unit, size, red } = GAUGES[key];
  const angleOf = (v) => FROM + (v / max) * SWEEP;
  let marks = '';
  for (let v = 0; v <= max; v += minor) {
    const kind = v % step === 0 ? 'major' : v % mid === 0 ? 'mid' : 'minor';
    const [x1, y1] = at(angleOf(v), 136);
    const [x2, y2] = at(angleOf(v), { major: 117, mid: 122, minor: 127 }[kind]);
    marks += `<line class="${kind}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    if (kind === 'major') {
      const [x, y] = at(angleOf(v) - (v ? 0 : 11), 100); // เลข 0 หลบเข็มตอนรถจอด
      marks += `<text class="num" font-size="${size}" x="${x}" y="${y}">${label(v)}</text>`;
    }
  }
  const redZone = red ? `<path class="band" stroke="#000" d="${arc(angleOf(red), 120, 122)}"/><path class="band" stroke="url(#${key}-red)" d="${arc(angleOf(red), 120, 122)}"/>` : '';
  const beam = (name, cls) => `<radialGradient id="${key}-${name}" gradientUnits="userSpaceOnUse" cx="150" cy="150" r="138">
      <stop class="${cls}" offset=".74" stop-opacity="0"/><stop class="${cls}" offset=".9" stop-opacity=".6"/><stop class="${cls}" offset="1"/></radialGradient>`;

  return `<svg viewBox="0 0 300 246" role="img" aria-label="${unit}" data-gauge="${key}">
    <defs>
      <linearGradient id="${key}-rim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#c9ced2"/><stop offset=".45" stop-color="#70777c"/><stop offset=".8" stop-color="#aab0b4"/><stop offset="1" stop-color="#5b6266"/>
      </linearGradient>
      <pattern id="${key}-carbon" width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill="#0b0c0d"/><path d="M0 0h3v3h-3zM3 3h3v3h-3z" fill="#15171a"/>
      </pattern>
      <radialGradient id="${key}-hub"><stop offset="0" stop-color="#2c2f32"/><stop offset=".7" stop-color="#101214"/><stop offset="1" stop-color="#26292c"/></radialGradient>
      ${beam('beam', 'beam')}${beam('red', 'red')}
      <clipPath id="${key}-clip"><path d="${DOME}"/></clipPath>
      <filter id="${key}-glow" x="-200%" y="-20%" width="500%" height="140%"><feGaussianBlur stdDeviation="2.5"/></filter>
    </defs>
    <path d="${DOME}" fill="url(#${key}-carbon)"/>
    <g clip-path="url(#${key}-clip)">
      <path class="band" stroke="url(#${key}-beam)" d="${arc(-140, 140, 122)}"/>
      ${redZone}
      <path class="edge" d="${arc(-140, 140, 138)}"/>
      ${marks}
    </g>
    <path d="${DOME}" fill="none" stroke="url(#${key}-rim)" stroke-width="5" stroke-linejoin="round"/>
    <text class="unit" x="150" y="98">${unit}</text>
    <text class="value" x="150" y="206">--</text>
    <g class="mark off" style="transform-origin: 150px 150px"><path d="M150 31V13" stroke="#fff" stroke-width="5"/></g>
    <g class="needle" style="transform-origin: 150px 150px">
      <path class="glow" filter="url(#${key}-glow)" d="M147 150L149 24h2L153 150z"/>
      <path d="M147.500 158L149.300 20h1.400L152.500 158z"/>
    </g>
    <circle cx="150" cy="150" r="13" fill="url(#${key}-hub)"/>
  </svg>`;
}

const METERS = {
  '05': { min: 50, max: 120, name: 'หม้อน้ำ', unit: '°C', digits: 0, low: 'C', high: 'H', ramp: true },
  volt: { min: 10, max: 16, name: 'แบต', unit: 'V', digits: 1, low: '10', high: '16' },
  boost: { min: 0, max: 1.2, name: 'บูสต์เทอร์โบ', unit: 'bar', digits: 2, low: '0', high: '1.2' },
};
const BLOCKS = 12;

function meter(id) {
  const { name, unit, min, max, low, high, ramp } = METERS[id];
  let blocks = '';
  for (let i = 0; i < BLOCKS; i++) {
    const upto = min + ((i + 1) / BLOCKS) * (max - min);
    const tone = !ramp ? '' : upto > 105 ? 'hot' : upto > 95 ? 'warm' : 'cool';
    const height = ramp ? 30 + (i / (BLOCKS - 1)) * 70 : 70;
    blocks += `<i class="${tone}" style="height:${height.toFixed(0)}%"></i>`;
  }
  return `<div class="meter" data-meter="${id}"><div>${icon(id)}<span>${name}</span><small></small><b><output>–</output> ${unit}</b></div><div class="scale"><span>${low}</span><div class="cells">${blocks}</div><span>${high}</span></div></div>`;
}

const part = (name, selector) => document.querySelector(`[data-gauge="${name}"] ${selector}`);
const meterOf = (id) => document.querySelector(`[data-meter="${id}"]`);

export function initCluster(root, meters, boost) {
  root.innerHTML = gauge('tach') + gauge('speed');
  meters.innerHTML = meter('05') + meter('volt');
  boost.innerHTML = meter('boost');
  for (const id of ['0C', '0D', ...Object.keys(METERS)]) setCluster(id, null);
}

/** bad = เกินเกณฑ์เตือน ไฟสัญลักษณ์จะติด */
export function setCluster(id, value, bad = false, note = '') {
  if (id === '0C' || id === '0D') {
    const name = id === '0C' ? 'tach' : 'speed';
    const share = Math.min(1, Math.max(0, (value ?? 0) / GAUGES[name].max));
    part(name, '.needle').style.transform = `rotate(${FROM + share * SWEEP}deg)`;
    part(name, '.value').textContent = value == null ? '--' : value.toFixed(0);
    part(name, '.unit').textContent = bad ? note : GAUGES[name].unit;
    document.querySelector(`[data-gauge="${name}"]`).classList.toggle('bad', bad);
    return;
  }
  if (!METERS[id]) return;
  const { min, max, digits } = METERS[id];
  meterOf(id).querySelector('output').textContent = value == null ? '–' : value.toFixed(digits);
  const lit = value == null ? 0 : Math.max(id === 'boost' ? 0 : 1, Math.round(((value - min) / (max - min)) * BLOCKS));
  meterOf(id).querySelectorAll('i').forEach((block, i) => block.classList.toggle('on', i < lit));
  meterOf(id).classList.toggle('bad', bad);
}

/** ขีดรอบสูงสุดล่าสุด */
export function setHold(rpm) {
  const mark = part('tach', '.mark');
  mark.classList.toggle('off', rpm == null);
  if (rpm != null) mark.style.transform = `rotate(${FROM + Math.min(1, rpm / GAUGES.tach.max) * SWEEP}deg)`;
}

/** ย้ายจุดเริ่มแถบแดงและช่วงของวัดรอบ */
export function setRedline(rpm, max) {
  GAUGES.tach.max = max;
  GAUGES.tach.red = rpm;
  document.querySelector('[data-gauge="tach"]').outerHTML = gauge('tach');
}

export function setPeak(bar) {
  meterOf('boost').querySelector('small').textContent = bar == null ? '' : `สูงสุด ${bar.toFixed(2)}`;
}

/** ซ่อนบาร์ที่รถไม่ส่งค่ามา */
export function showSub(id, visible) {
  meterOf(id).hidden = !visible;
}
