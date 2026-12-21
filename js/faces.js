// หน้าจอแบบสมาร์ตเกจ แต่ละแบบมีสีของตัวเอง วาดเป็น SVG แล้วอัปเดตเฉพาะส่วนที่เปลี่ยน
// data-v = ตัวเลข, data-w = ส่วนที่แดงเมื่อเตือน, data-note = หน่วยหรือคำเตือน
// data-arc, data-needle, data-seg = สิ่งที่ขยับตามค่า
import { PIDS } from './elm327.js';
import { icon, symbol } from './icons.js';
import { createSprint } from './sprint.js';

const NAMES = {
  '0D': ['ความเร็ว', 'กม./ชม.'], '0C': ['รอบเครื่อง', 'rpm'], '05': ['หม้อน้ำ', '°C'], volt: ['แบต', 'V'],
  boost: ['บูสต์', 'bar'], '0F': ['อากาศเข้า', '°C'], peak: ['บูสต์สูงสุด', 'bar'], km: ['ทริป', 'กม.'],
  drive: ['เวลาวิ่ง', 'ชม.'], clock: ['เวลา', ''], s60: ['0–60', 'วินาที'], best: ['0–100 ดีสุด', 'วินาที'],
};
const DIGITS = { volt: 1, boost: 2, peak: 2, km: 1, s60: 1, best: 1, sprint: 1 };
const text = (id, value) => (value == null ? '--' : typeof value === 'string' ? value : value.toFixed(DIGITS[id] ?? PIDS[id]?.digits ?? 0));
let rpmMax = 6000;
let slot = 'boost'; // ค่าในช่องที่ 4 ของทุกแบบ รถไม่มีเทอร์โบใช้ค่าอื่นแทน

/* ---------- ชิ้นส่วน ---------- */
const at = (cx, cy, r, angle) => {
  const a = ((angle - 90) * Math.PI) / 180;
  return [(cx + r * Math.cos(a)).toFixed(1), (cy + r * Math.sin(a)).toFixed(1)];
};
const arc = (cx, cy, r, from, to) => `M${at(cx, cy, r, from).join(' ')}A${r} ${r} 0 ${Math.abs(to - from) > 180 ? 1 : 0} ${to > from ? 1 : 0} ${at(cx, cy, r, to).join(' ')}`;
const line = (cx, cy, r1, r2, angle, attrs) => {
  const [x1, y1] = at(cx, cy, r1, angle), [x2, y2] = at(cx, cy, r2, angle);
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${attrs}/>`;
};
const write = (x, y, size, content, attrs = '') => `<text x="${x}" y="${y}" font-size="${size}" ${attrs}>${content}</text>`;
const svg = (w, h, body) => `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`;

/** ตัวเลขพร้อมหน่วยใต้ตัวเลข หน่วยจะกลายเป็นคำเตือนเมื่อค่าผิดปกติ */
const readout = (id, x, y, size, { unit = NAMES[id][1], gap = 24, small = 17, cls = '' } = {}) => `<g data-w="${id}" class="${cls}">
  ${write(x, y, size, '--', `data-v="${id}" font-weight="700"`)}${write(x, y + gap, small, unit, `class="unit" data-note="${id}" data-unit="${unit}"`)}</g>`;

/** มาตรวัดหนึ่งวง ขอบเขตเป็นองศาจากแนวตั้งตามเข็มนาฬิกา */
function scale({ id, cx = 180, cy = 172, from = -135, sweep = 270, min = 0, max }) {
  const angle = (value) => from + ((value - min) / (max - min)) * sweep;
  const range = `data-min="${min}" data-max="${max}"`;
  return {
    angle,
    band: (r, width, color, a = min, b = max, attrs = '') => `<path d="${arc(cx, cy, r, angle(a), angle(b))}" fill="none" stroke="${color}" stroke-width="${width}" ${attrs}/>`,
    fill: (r, width, color) => `<path d="${arc(cx, cy, r, from, from + sweep)}" fill="none" stroke="${color}" stroke-width="${width}" pathLength="1" data-arc="${id}" ${range}/>`,
    ticks(step, r1, r2, color, width) {
      let out = '';
      for (let i = 0; min + i * step <= max + 1e-6; i++) out += line(cx, cy, r1, r2, angle(min + i * step), `stroke="${color}" stroke-width="${width}"`);
      return out;
    },
    labels(step, r, size, color, show = (v) => v) {
      let out = '';
      for (let i = 0; min + i * step <= max + 1e-6; i++) {
        const value = Number((min + i * step).toFixed(2));
        const [x, y] = at(cx, cy, r, angle(value));
        out += write(x, y, size, show(value), `class="num" style="fill: ${color}"`);
      }
      return out;
    },
    /** เส้นเรียงเป็นวง ติดสว่างตามค่า color รับสัดส่วน 0-1 */
    segments(count, r1, r2, width, color, red = Infinity) {
      let out = '';
      for (let i = 0; i < count; i++) {
        const value = min + ((i + 0.5) / count) * (max - min);
        out += line(cx, cy, r1, r2, angle(value), `stroke-width="${width}" data-at="${value}" ${value > red ? 'class="red"' : ''} style="--on: ${value > red ? '#ff3b30' : color(i / count)}"`);
      }
      return `<g data-seg="${id}">${out}</g>`;
    },
    needle: (r1, r2, width, color) => `<g data-needle="${id}" ${range} data-from="${from}" data-sweep="${sweep}" style="transform-origin: ${cx}px ${cy}px; transform: rotate(${from}deg)">
      <path d="M${cx - width / 2} ${cy - r1}L${cx - 1} ${cy - r2}H${cx + 1}L${cx + width / 2} ${cy - r1}Z" fill="${color}"/></g>`,
  };
}
const thousands = (v) => v / 1000;
const disc = (cx, cy, r, fill, stroke = 'none', width = 0) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
const gradient = (id, stops, attrs = 'x1="0" x2="1"') => `<linearGradient id="${id}" ${attrs}>${stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('')}</linearGradient>`;
const mix = (a, b, share) => `color-mix(in srgb, ${b} ${Math.round(share * 100)}%, ${a})`;

const cell = (wanted, color = '') => {
  const id = wanted === 'boost' ? slot : wanted;
  const [name, unit] = NAMES[id] ?? [PIDS[id].name, PIDS[id].unit];
  return `<li data-w="${id}" ${color && `style="--c: ${color}"`}><b>${icon(id)}${name}</b><div><output data-v="${id}">--</output> <span>${unit}</span></div><small data-note="${id}" data-unit=""></small></li>`;
};
const mini = (id, options, color) => {
  if (id === 'boost' && slot !== 'boost') return cell(id);
  const s = scale({ id, cx: 75, cy: 72, ...options });
  return `<li class="mini" data-w="${id}">${svg(150, 132, `${s.band(62, 8, '#2a3038')}${s.fill(62, 8, color)}${s.ticks(options.step, 50, 56, '#dfe6ec', 2)}
    ${symbol(id, 75, 40, 0.8)}${readout(id, 75, 84, 38, { gap: 19, small: 14 })}${write(75, 128, 15, NAMES[id][0], 'class="unit"')}`)}</li>`;
};

/* ---------- หน้าจอ ---------- */
const rpmScale = () => scale({ id: '0C', max: rpmMax });
const STANDARD = ['0C', '05', 'volt', 'boost'];

// main(uid, redline) คืน SVG หลัก, cells คืนช่องค่า, art = ภาพย่อของแบบที่ไม่มี SVG หลัก
export const FACES = {
  pink: {
    name: 'ชมพูนีออน', accent: '#ff4f9a',
    main(uid, red) {
      const s = rpmScale();
      return svg(360, 310, `<defs>${gradient(uid, [[0, '#ff2d84'], [1, '#ff9ac4']])}</defs>${s.band(131, 58, '#24121b')}${s.band(131, 58, '#5c1220', red)}${s.fill(131, 58, `url(#${uid})`)}
        ${s.band(164, 3, '#ffd3e5')}${s.ticks(500, 154, 162, '#fff', 2)}${s.ticks(1000, 148, 162, '#fff', 4)}${s.labels(1000, 128, 30, '#fff', thousands)}
        ${disc(180, 172, 94, '#08070a', '#ff4f9a', 3)}${symbol('0D', 180, 114, 1.2)}${readout('0D', 180, 198, 88)}${symbol('0C', 126, 295, 0.9)}${write(180, 300, 16, 'x1000 rpm', 'class="unit"')}`);
    },
    cells: () => cell('0C', '#ff7d8e') + cell('05', '#ffe14d') + cell('volt', '#5df08a') + cell('boost', '#6fd3ff'),
  },
  rainbow: {
    name: 'สายรุ้ง', accent: '#c58bff',
    main(uid, red) {
      const s = rpmScale();
      return svg(360, 310, `<defs>${gradient(uid, [[0, '#7a3cff'], [0.35, '#2f9bff'], [0.7, '#ffb02e'], [1, '#ff3b30']])}</defs>
        ${s.band(152, 22, `url(#${uid})`, 0, rpmMax, 'opacity=".28"')}${s.fill(152, 22, `url(#${uid})`)}${s.band(167, 4, '#ff3b30', red)}
        ${s.ticks(250, 130, 138, '#aeb6c2', 1.5)}${s.ticks(1000, 124, 138, '#fff', 4)}${s.labels(1000, 108, 26, '#fff', thousands)}${s.needle(78, 162, 10, '#fff')}
        ${disc(180, 172, 78, '#0b0c12', '#8f6bff', 3)}${symbol('0D', 180, 118, 1.1)}${readout('0D', 180, 194, 74, { gap: 22 })}${symbol('0C', 126, 295, 0.9)}${write(180, 300, 16, 'x1000 rpm', 'class="unit"')}`);
    },
    cells: () => cell('0C') + mini('volt', { min: 10, max: 16, step: 1 }, '#c58bff') + cell('05') + cell('boost'),
  },
  bars: {
    name: 'แท่งสี', accent: '#46b4ff',
    main(uid, red) {
      let out = '';
      for (let i = 0; i < 24; i++) {
        const rpm = ((i + 0.5) / 24) * rpmMax, height = 34 + 126 * (i / 23) ** 1.6, hot = rpm > red;
        out += `<rect x="${4 + i * 14.8}" y="${208 - height}" width="11.8" height="${height}" data-at="${(i / 24) * rpmMax}" ${hot ? 'class="red"' : ''} style="--on: ${hot ? '#ff3b30' : mix('#35b8ff', '#b04dff', i / 18 > 1 ? 1 : i / 18)}"/>`;
      }
      let labels = '';
      const top = rpmMax / 1000;
      for (let k = 0; k <= top; k++) labels += write(k === 0 ? 8 : k === top ? 350 : 4 + (k / top) * 355.2, 230, 20, k, `font-weight="600" ${k * 1000 > red ? 'style="fill: #ff6a5e"' : ''}`);
      return svg(360, 244, `${symbol('0D', 50, 133, 1, 'data-w="0D" data-by')}${readout('0D', 100, 112, 124, { gap: 27, small: 19 })}<g data-seg="0C">${out}</g>${labels}`);
    },
    cells: () => STANDARD.map((id) => cell(id)).join(''),
  },
  neon: {
    name: 'ฟ้านีออน', accent: '#3fb6ff',
    main(uid, red) {
      const s = rpmScale();
      return svg(360, 310, `${s.segments(60, 128, 164, 5, (share) => mix('#1c5fe0', '#6ff0ff', share), red)}${s.band(122, 2, '#2d5f8a')}${s.labels(1000, 106, 26, '#d8ecff', thousands)}
        ${disc(180, 172, 82, '#060b14', '#2f7dff', 2)}${disc(180, 172, 76, 'none', '#123a6b', 5)}${symbol('0D', 180, 118, 1.1)}${readout('0D', 180, 196, 80)}${symbol('0C', 126, 295, 0.9)}${write(180, 300, 16, 'x1000 rpm', 'class="unit"')}`);
    },
    cells: () => STANDARD.map((id) => cell(id)).join(''),
  },
  sport: {
    name: 'แดงสปอร์ต', accent: '#ff4a3d',
    main(uid, red) {
      const s = rpmScale();
      const heat = scale({ id: '05', from: 218, sweep: -76, min: 40, max: 120 });
      return svg(360, 354, `${s.band(165, 4, '#ff3b30')}${s.band(152, 14, '#3a1012')}${s.band(152, 14, '#c11f1f', red)}${s.ticks(250, 136, 146, '#ff8d84', 1.5)}${s.ticks(1000, 128, 160, '#fff', 4)}
        ${s.labels(1000, 110, 28, '#fff', thousands)}${s.needle(84, 158, 12, '#ff3b30')}${disc(180, 172, 84, '#0c0708', '#ff3b30', 3)}${symbol('0D', 180, 116, 1.1)}${readout('0D', 180, 196, 80, { cls: 'gold' })}
        ${heat.band(150, 10, '#16324a')}${heat.fill(150, 10, '#4db4ff')}${write(64, 318, 15, 'C', 'class="unit"')}${write(296, 318, 15, 'H', 'class="unit"')}${symbol('05', 180, 341, 0.95, 'data-w="05"')}`);
    },
    cells: () => STANDARD.map((id) => cell(id)).join(''),
  },
  classic: {
    name: 'คลาสสิก', accent: '#ffb338',
    main(uid, red) {
      const s = rpmScale();
      return svg(360, 344, `${disc(180, 172, 168, '#e6e3da', '#8d9299', 5)}${s.band(158, 10, '#f0a51e', Math.max(0, red - 800), red)}${s.band(158, 10, '#d3261c', red)}
        ${s.ticks(200, 150, 162, '#2a2a2a', 1.5)}${s.ticks(1000, 140, 162, '#111', 5)}${s.labels(1000, 120, 32, '#111', thousands)}${s.needle(60, 154, 14, '#d3261c')}
        ${disc(180, 172, 82, '#14161a', '#9aa0a8', 4)}${symbol('0D', 180, 118, 1.1)}${readout('0D', 180, 196, 78)}${symbol('0C', 120, 312, 0.9, 'style="stroke: #3c3f44"')}${write(180, 318, 17, 'x1000 rpm', 'style="fill: #3c3f44"')}`);
    },
    cells: () => STANDARD.map((id) => cell(id)).join(''),
  },
  twin: {
    name: 'ความเร็ว + บูสต์', accent: '#36c5ff',
    main() {
      const s = scale({ id: '0D', max: 180 });
      return svg(360, 310, `${s.band(150, 26, '#0e2638')}${s.fill(150, 26, '#36c5ff')}${s.band(167, 2, '#8fdcff')}${s.ticks(5, 126, 132, '#7fa8c0', 1.5)}${s.ticks(20, 122, 134, '#fff', 3.5)}
        ${s.labels(20, 106, 20, '#d8ecff')}${disc(180, 172, 84, '#05090e', '#36c5ff', 2)}${symbol('0D', 180, 114, 1.2)}${readout('0D', 180, 198, 88)}${write(180, 300, 17, 'ความเร็ว', 'class="unit"')}`);
    },
    cells: () => mini('boost', { min: 0, max: 1.5, step: 0.5 }, '#ffb338') + cell('0C') + cell('05') + cell('volt'),
  },
  arch: {
    name: 'โค้งกว้าง', accent: '#ffd23f',
    main(uid, red) {
      const s = scale({ id: '0C', cx: 180, cy: 206, from: -62, sweep: 124, max: rpmMax });
      const color = (share) => (share < 0.5 ? mix('#2f8bff', '#48e0c0', share * 2) : mix('#48e0c0', '#ffd23f', share * 2 - 1));
      return svg(360, 270, `${s.segments(48, 160, 190, 5.5, color, red)}${s.band(198, 3, '#59636f')}${s.band(198, 5, '#ff3b30', red)}${s.labels(1000, 143, 22, '#e8eef4', thousands)}
        ${symbol('0D', 132, 213, 0.9, 'data-w="0D" data-by')}${readout('0D', 180, 194, 112, { gap: 24 })}<g data-w="0C">${symbol('0C', 118, 247, 1)}${write(180, 258, 34, '--', 'data-v="0C" font-weight="700" style="fill: var(--accent)"')}${write(228, 257, 16, 'rpm', 'class="unit" style="text-anchor: start"')}</g>`);
    },
    cells: () => ['05', 'boost', 'volt', '0F'].map((id) => cell(id)).join(''),
  },
  turbo: {
    name: 'เน้นบูสต์', accent: '#a68bff',
    main(uid) {
      const s = scale({ id: 'boost', max: 1.5 });
      return svg(360, 310, `<defs>${gradient(uid, [[0, '#4b3dff'], [1, '#d08bff']])}</defs>${s.band(146, 34, '#17132e')}${s.fill(146, 34, `url(#${uid})`)}${s.band(167, 3, '#a68bff')}
        ${s.ticks(0.05, 122, 128, '#8f89c0', 1.5)}${s.ticks(0.25, 116, 128, '#fff', 4)}${s.labels(0.5, 98, 24, '#e6e1ff', (v) => v.toFixed(1))}${s.needle(74, 162, 10, '#ffe14d')}
        ${disc(180, 172, 76, '#07060f', '#a68bff', 2)}${symbol('boost', 180, 122, 1.2)}${readout('boost', 180, 190, 62, { gap: 24 })}
        <g>${write(180, 282, 15, 'สูงสุด', 'class="unit"')}${write(180, 306, 25, '--', 'data-v="peak" font-weight="700" style="fill: #ffe14d"')}</g>`);
    },
    cells: () => ['0D', '0C', '05', 'volt'].map((id) => cell(id)).join(''),
  },
  grid: {
    name: 'ตัวเลขล้วน', accent: '#5aa2ff', plain: true,
    cells: () => ['0D', '0C', '05', 'boost', 'volt', '0F', 'km', 'drive', 'clock'].map((id) => cell(id)).join(''),
    art: () => svg(360, 250, [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
      const x = 62 + (i % 3) * 118, y = 58 + Math.floor(i / 3) * 80;
      return `${write(x, y, 42, ['84', '2150', '88', '0.55', '13.9', '46', '12.5', '0:15', '10:30'][i], 'font-weight="700"')}<rect x="${x - 46}" y="${y + 12}" width="92" height="4" fill="#5aa2ff"/>`;
    }).join('')),
  },
  sprint: {
    name: 'จับเวลา 0–100', accent: '#4ce0b3',
    main() {
      const s = scale({ id: '0D', max: 100 });
      return svg(360, 310, `${s.band(150, 24, '#0d2b24')}${s.fill(150, 24, '#4ce0b3')}${s.ticks(10, 126, 134, '#fff', 3)}${s.labels(20, 108, 22, '#d6f5ec')}${disc(180, 172, 88, '#050b0a', '#1f6b57', 2)}
        ${symbol('drive', 180, 114, 1.2)}${write(180, 192, 76, '--', 'data-v="sprint" font-weight="700"')}${write(180, 218, 17, 'วินาที', 'class="unit"')}${write(180, 296, 20, '', 'data-v="phase" style="fill: var(--accent)"')}`);
    },
    cells: () => ['0D', 's60', 'best', '05'].map((id) => cell(id)).join(''),
    foot: 'จอดนิ่งแล้วออกตัว ระบบจับเวลาเอง คลาดได้ราว 0.5 วินาที ใช้ในที่ปิดเท่านั้น',
  },
  list: { name: 'รายการค่า', accent: '#58d6d0', plain: true, cells: () => '', art: () => svg(360, 250, [0, 1, 2, 3, 4].map((i) => `${write(24, 46 + i * 46, 24, ['ความเร็ว', 'รอบเครื่อง', 'หม้อน้ำ', 'แบต', 'บูสต์'][i], 'style="text-anchor: start; fill: #a7b0ba"')}${write(336, 46 + i * 46, 30, ['84', '2150', '88', '13.9', '0.55'][i], 'font-weight="700" style="text-anchor: end; fill: #58d6d0"')}<path d="M24 ${58 + i * 46}H336" stroke="#2a3038"/>`).join('')) },
};

/* ภาพย่อของสามแบบเดิม */
const OLD = {
  needle: ['เข็ม', '#62c8ff', () => {
    const s = scale({ id: 'x', max: 8, cy: 150 });
    return svg(360, 290, `${disc(180, 150, 140, '#071a22', '#9fb3bd', 4)}${s.band(124, 24, '#22a9c0')}${s.ticks(1, 112, 136, '#fff', 4)}<path d="M184 154L88 92L176 144Z" fill="#ff3b30"/>${disc(180, 150, 16, '#222')}${write(180, 236, 62, '84', 'font-weight="700"')}`);
  }],
  digital: ['ดิจิทัล', '#62c8ff', () => svg(360, 250, `${write(180, 138, 150, '84', 'font-weight="700"')}${write(180, 190, 46, '2150', 'font-weight="700" style="fill: #62c8ff"')}${[...Array(18)].map((_, i) => `<rect x="${20 + i * 18}" y="208" width="14" height="26" fill="${i < 7 ? '#62c8ff' : '#2b4055'}"/>`).join('')}`)],
  ring: ['วง', '#ff7a1a', () => {
    const s = rpmScale();
    return svg(360, 310, `${s.band(150, 30, '#3a2f2b')}${s.band(150, 30, '#8a241d', 4400)}${s.band(150, 30, '#ff7a1a', 0, 2150)}${write(180, 200, 140, '84', 'font-weight="700"')}${write(180, 268, 54, '2150', 'font-weight="700" style="fill: #ff7a1a"')}`);
  }],
};

const SAMPLE = { '0D': 84, '0C': 2150, '05': 88, volt: 13.9, boost: 0.55, '0F': 46, peak: 0.72, sprint: 14.2 };
const palette = (accent) => `--accent: ${accent}; --on-accent: #08090b; --bg: #050608; --panel: #12151a; --line: #2a3038; --text: #ffffff; --muted: #aab3bd; --bad: #ff7467; --ok: #7fdca4; --well: #0b0d10`;
let uid = 0;

/** รายชื่อทุกหน้าจอพร้อมภาพย่อ สำหรับหน้าเลือก */
export function gallery() {
  const item = (id, name, accent, picture) => {
    const box = document.createElement('label');
    box.style.cssText = palette(accent);
    box.innerHTML = `<input type="radio" name="dial" value="${id}" ${id === 'needle' ? 'checked' : ''}><span class="f-art">${picture}</span><b>${name}</b>`;
    for (const [key, value] of Object.entries(SAMPLE)) apply(box, key, value);
    return box;
  };
  return [
    ...Object.entries(OLD).map(([id, [name, accent, art]]) => item(id, name, accent, art())),
    ...Object.entries(FACES).map(([id, face]) => item(id, face.name, face.accent, face.main ? face.main(`f${++uid}`, 4400) : face.art())),
  ];
}

/* ---------- อัปเดตค่า ---------- */
function apply(root, id, value, bad = false, note = '') {
  for (const el of root.querySelectorAll(`[data-v="${id}"]`)) el.textContent = text(id, value);
  for (const el of root.querySelectorAll(`[data-w="${id}"]`)) el.classList.toggle('bad', bad);
  for (const el of root.querySelectorAll(`[data-note="${id}"]`)) el.textContent = bad ? note : el.dataset.unit;
  const share = ({ min, max }) => Math.min(1, Math.max(0, ((value ?? min) - min) / (max - min)));
  for (const el of root.querySelectorAll(`[data-arc="${id}"]`)) el.style.strokeDasharray = `${share(el.dataset)} 2`;
  for (const el of root.querySelectorAll(`[data-needle="${id}"]`)) el.style.transform = `rotate(${Number(el.dataset.from) + share(el.dataset) * el.dataset.sweep}deg)`;
  for (const el of root.querySelectorAll(`[data-seg="${id}"] > *`)) el.classList.toggle('on', (value ?? 0) > el.dataset.at);
}

let root = null;
let current = null;
let redline = 4400;
let rows = []; // [id, ชื่อ, หน่วย] ของหน้ารายการค่า
let sprint = createSprint();
const values = new Map(); // id -> [value, bad, note]
const range = new Map(); // id -> [ต่ำสุด, สูงสุด] ตั้งแต่เชื่อมต่อ

export function initFaces(element) {
  root = element;
  const tick = () => setFace('clock', new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }));
  tick();
  setInterval(tick, 5000);
}

/** เปลี่ยนหน้าจอ คืนชุดสีของแบบนั้น หรือว่างถ้าเป็นแบบเดิม */
export function showFace(id) {
  current = FACES[id] ? id : null;
  render();
  return current ? palette(FACES[id].accent) : '';
}

function render() {
  if (!current) {
    root.replaceChildren();
    return;
  }
  const { main, cells, plain, foot } = FACES[current];
  root.className = `f-${current}${plain ? ' plain' : ''}`;
  const list = rows.map(([id, name, unit]) => `<li data-w="${id}"><b>${icon(id)}${name}</b><small data-note="${id}" data-unit=""></small><div><output data-v="${id}">--</output> <span>${unit}</span></div><i data-range="${id}"></i></li>`).join('');
  root.innerHTML = `${main ? `<div class="f-main">${main(`f${++uid}`, redline)}<time data-v="clock"></time></div>` : ''}
    <div class="f-side"><ul>${current === 'list' ? list || '<li class="none">ต่อกับรถแล้วค่าทั้งหมดจะขึ้นที่นี่</li>' : cells()}</ul>${foot ? `<p>${foot}</p>` : ''}</div>`;
  for (const [id, [value, bad, note]] of values) apply(root, id, value, bad, note);
  for (const id of range.keys()) paintRange(id);
}

function paintRange(id) {
  const el = root.querySelector(`[data-range="${id}"]`);
  if (el) el.textContent = `${range.get(id).map((v) => text(id, v)).join(' – ')}`;
}

export function setFace(id, value, bad = false, note = '') {
  values.set(id, [value, bad, note]);
  if (current) apply(root, id, value, bad, note);
}

/** ค่าสดจากรถ ใช้กับต่ำสุด-สูงสุดและการจับเวลา */
export function feedFace(id, value, now) {
  if (value != null) {
    const [low, high] = range.get(id) ?? [value, value];
    range.set(id, [Math.min(low, value), Math.max(high, value)]);
    if (current === 'list') paintRange(id);
  }
  if (id !== '0D') return;
  const { phase, elapsed, times, best } = sprint.read(value, now);
  const seconds = (ms) => (ms == null ? null : ms / 1000);
  setFace('sprint', phase === 'run' ? seconds(elapsed) : seconds(times[100]));
  setFace('s60', seconds(times[60]));
  setFace('best', seconds(best));
  setFace('phase', { wait: 'จอดให้นิ่งก่อน', ready: 'พร้อม ออกตัวได้', run: 'กำลังจับเวลา', done: 'ถึง 100 แล้ว' }[phase]);
}

export function setFaceRedline(rpm, max) {
  redline = rpm;
  rpmMax = max;
  render();
}

export function setFaceRows(list, extra) {
  rows = list;
  slot = extra;
  render();
}

export function resetFaces() {
  range.clear();
  sprint = createSprint();
  for (const id of ['sprint', 's60', 'best']) setFace(id, null);
  setFace('phase', 'จอดให้นิ่งก่อน');
}
