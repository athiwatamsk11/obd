// หน้าจอแบบสมาร์ตเกจ แต่ละแบบมีสีของตัวเอง วาดเป็น SVG แล้วอัปเดตเฉพาะส่วนที่เปลี่ยน
// data-v = ตัวเลข, data-w = ส่วนที่แดงเมื่อเตือน, data-note = หน่วยหรือคำเตือน
// data-arc, data-needle, data-seg = สิ่งที่ขยับตามค่า
import { barHtml, limitsOf, paintBar, rangeOf } from './bars.js';
import { META } from './derived.js';
import { fillCells, glide } from './glide.js';
import { icon, symbol } from './icons.js';
import { createSprint } from './sprint.js';

const NAMES = {
  '0D': ['ความเร็ว', 'กม./ชม.'], '0C': ['รอบเครื่อง', 'rpm'], '05': ['หม้อน้ำ', '°C'], volt: ['แบต', 'V'],
  boost: ['บูสต์', 'bar'], '0F': ['อากาศเข้า', '°C'], peak: ['บูสต์สูงสุด', 'bar'], km: ['ทริป', 'กม.'],
  drive: ['เวลาวิ่ง', 'ชม.'], clock: ['เวลา', ''], s60: ['0–60', 'วินาที'], best: ['0–100 ดีสุด', 'วินาที'],
  kmpl: ['สิ้นเปลือง', 'กม./ลิตร'], avg: ['เฉลี่ยทริป', 'กม./ลิตร'], lph: ['ใช้น้ำมัน', 'ลิตร/ชม.'], hp: ['แรงม้า', 'ประมาณ'], '04': ['ภาระเครื่อง', '%'], '2F': ['น้ำมันในถัง', '%'], '46': ['อากาศนอก', '°C'],
};
const DIGITS = { volt: 1, boost: 2, peak: 2, km: 1, s60: 1, best: 1, sprint: 1 };
const text = (id, value) => (value == null ? '--' : typeof value === 'string' ? value : META[id]?.show?.(value) ?? value.toFixed(DIGITS[id] ?? META[id]?.digits ?? 0));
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
        out += line(cx, cy, r1, r2, angle(value), `stroke-width="${width}" data-at="${value}" ${value > red ? 'class="red"' : ''} style="--on: ${value > red ? '#ff2418' : color(i / count)}"`);
      }
      return `<g data-seg="${id}">${out}</g>`;
    },
    /** ขีดค่าสูงสุดของบูสต์ ซ่อนเมื่อไม่มีค่า */
    mark: (from_, r1, r2, color = '#fff') => `<g class="mark off" data-needle="${from_}" ${range} data-from="${from}" data-sweep="${sweep}" style="transform-origin: ${cx}px ${cy}px; transform: rotate(${from}deg)"><path d="M${cx} ${cy - r1}V${cy - r2}" stroke="${color}" stroke-width="4" stroke-linecap="round"/></g>`,
    needle: (r1, r2, width, color) => `<g data-needle="${id}" ${range} data-from="${from}" data-sweep="${sweep}" style="transform-origin: ${cx}px ${cy}px; transform: rotate(${from}deg)">
      <path d="M${cx - width / 2} ${cy - r1}L${cx - 1} ${cy - r2}H${cx + 1}L${cx + width / 2} ${cy - r1}Z" fill="${color}"/></g>`,
  };
}
const thousands = (v) => v / 1000;
const disc = (cx, cy, r, fill, stroke = 'none', width = 0) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
const gradient = (id, stops, attrs = 'x1="0" x2="1"') => `<linearGradient id="${id}" ${attrs}>${stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('')}</linearGradient>`;
const mix = (a, b, share) => `color-mix(in srgb, ${b} ${Math.round(share * 100)}%, ${a})`;

/** ฝาครอบตรงกลาง มีเงารอบขอบและแสงสะท้อนด้านบนให้ดูเป็นชิ้นจริง */
const hub = (uid, r, color, width = 2.5) => `<defs><radialGradient id="${uid}h" cx=".5" cy=".22" r=".85"><stop offset="0" stop-color="#232833"/><stop offset=".55" stop-color="#0b0d12"/><stop offset="1" stop-color="#050608"/></radialGradient></defs>
  <circle cx="180" cy="172" r="${r + 7}" fill="#000" opacity=".45"/>${disc(180, 172, r, `url(#${uid}h)`, color, width)}<path d="${arc(180, 172, r - 5, -46, 46)}" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity=".28"/>`;
/** เลขรอบใต้วง แทนการใช้ช่องค่าซ้ำ */
const rpmRead = (y = 302, size = 36, attrs = '') => `<g data-w="0C" ${attrs}>${symbol('0C', 112, y - 12, 1)}${write(181, y, size, '--', 'data-v="0C" font-weight="700"')}${write(231, y, 17, 'rpm', 'class="unit" style="text-anchor: start"')}</g>`;
/** แถบแดงทั้งวงเมื่อรอบเข้าเขตแดง */
const alarm = (s, r, width) => s.band(r, width, '#ff2418', undefined, undefined, 'class="alarm"');

/* ช่องที่ขอ -> ค่าจริงของรถคันนี้: boost = ช่องที่ 4, extra = ค่าที่ยังไม่ได้แสดง */
const EXTRA = ['0F', 'kmpl', 'hp', '04', '2F', '46'];
const resolve = (wanted) => {
  if (wanted === 'boost') return slot;
  const free = [...EXTRA.filter((id) => id !== slot && rows.some(([row]) => row === id)), 'km', 'drive', 'clock'];
  return { extra: free[0], extra2: free[1] }[wanted] ?? wanted;
};
const nameOf = (id) => NAMES[id] ?? [META[id].name, META[id].unit];
const cell = (wanted, cls = '') => {
  const id = resolve(wanted);
  const [name, unit] = nameOf(id);
  return `<li data-w="${id}" class="${cls}"><b>${icon(id)}<span>${name}</span><em ${unit.length > 4 ? 'class="long"' : ''}>${unit}</em></b><output data-v="${id}">--</output><small data-note="${id}" data-unit=""></small>${barHtml(id)}</li>`;
};
const STEPS = { volt: 1, '05': 20, boost: 0.5, '0F': 20, '04': 25, kmpl: 5, hp: 25, '2F': 25, '46': 10 };
/** วงเล็กในช่องค่า cream = หน้าปัดสีครีมมีเข็ม */
const mini = (wanted, cream = false) => {
  const id = resolve(wanted);
  if (!STEPS[id]) return cell(id);
  const [min, max] = rangeOf(id);
  const [low, high] = limitsOf(id);
  const s = scale({ id, cx: 75, cy: 72, min, max });
  const [name, unit] = nameOf(id);
  const zones = (low == null ? '' : s.band(62, 8, cream ? '#f01408' : '#6b1f1c', min, low)) + (high == null ? '' : s.band(62, 8, cream ? '#f01408' : '#6b1f1c', high, max));
  return `<li class="mini ${cream ? 'cream' : ''}" data-w="${id}">${svg(150, 146, `${cream ? disc(75, 72, 70, '#e6e3da', '#8d9299', 3) : ''}${s.band(62, 8, cream ? '#cfcabd' : '#2a3038')}${zones}${cream ? '' : s.fill(62, 8, 'var(--accent)')}
    ${s.ticks(STEPS[id], cream ? 56 : 49, cream ? 66 : 55, cream ? '#222' : '#dfe6ec', 2)}${cream ? s.needle(42, 64, 7, '#f01408') : ''}${symbol(id, 75, 40, 0.8)}
    <g data-w="${id}">${write(75, 86, 38, '--', `data-v="${id}" font-weight="700"`)}${write(75, 105, 14, unit, `class="unit" data-note="${id}" data-unit="${unit}"`)}</g>${write(75, cream ? 124 : 134, cream ? 13 : 16, name, 'class="unit"')}`)}</li>`;
};
/** บูสต์แบบโค้งเต็มความกว้าง */
const wideBoost = () => {
  if (slot !== 'boost') return cell('boost', 'wide');
  const s = scale({ id: 'boost', cx: 180, cy: 142, from: -78, sweep: 156, max: 1.5 });
  return `<li class="mini wide" data-w="boost">${svg(360, 158, `${s.band(118, 18, '#3a2806')}${s.fill(118, 18, '#ffae00')}${s.ticks(0.1, 101, 106, '#a08a5e', 1.5)}${s.ticks(0.5, 97, 106, '#fff', 3)}${s.labels(0.5, 82, 17, '#ffe6bd', (v) => v.toFixed(1))}${s.mark('peak', 108, 131)}
    ${symbol('boost', 152, 145, 0.8, 'data-by')}${write(180, 128, 50, '--', 'data-v="boost" font-weight="700"')}${write(184, 151, 16, 'bar', 'class="unit" data-note="boost" data-unit="bar"')}
    ${write(32, 24, 15, 'บูสต์', 'class="unit"')}${write(322, 24, 15, 'สูงสุด', 'class="unit"')}${write(322, 48, 22, '--', 'data-v="peak" font-weight="700" style="fill: #ffae00"')}`)}</li>`;
};

/* ---------- หน้าจอ ---------- */
const rpmScale = () => scale({ id: '0C', max: rpmMax });
const usual = () => ['05', 'volt', 'boost', 'extra'].map((id) => cell(id)).join('');

// main(uid, redline) คืน SVG หลัก, cells คืนช่องค่า, art = ภาพย่อของแบบที่ไม่มี SVG หลัก
export const FACES = {
  pink: {
    name: 'ชมพูนีออน', accent: '#ff2e8e',
    main(uid, red) {
      const s = rpmScale();
      return svg(360, 310, `<defs>${gradient(uid, [[0, '#ff0a78'], [1, '#ff6ab4']])}</defs>${s.band(131, 58, '#2e0c1e')}${s.band(131, 58, '#960f26', red)}${s.fill(131, 58, `url(#${uid})`)}${alarm(s, 131, 58)}
        ${s.band(164, 3, '#ffd3e5')}${s.ticks(500, 154, 162, '#fff', 2)}${s.ticks(1000, 148, 162, '#fff', 4)}${s.labels(1000, 128, 30, '#fff', thousands)}
        ${hub(uid, 94, '#ff2e8e', 3)}${symbol('0D', 180, 114, 1.2)}${readout('0D', 180, 198, 88)}${rpmRead()}`);
    },
    cells: usual,
  },
  rainbow: {
    name: 'สายรุ้ง', accent: '#c070ff',
    main(uid, red) {
      const s = rpmScale();
      return svg(360, 310, `<defs>${gradient(uid, [[0, '#7a1fff'], [0.3, '#00a2ff'], [0.5, '#00e676'], [0.7, '#ffc400'], [1, '#ff2418']])}</defs>
        ${s.band(152, 22, `url(#${uid})`, 0, rpmMax, 'opacity=".28"')}${s.fill(152, 22, `url(#${uid})`)}${alarm(s, 152, 22)}${s.band(167, 4, '#ff2418', red)}
        ${s.ticks(250, 130, 138, '#aeb6c2', 1.5)}${s.ticks(1000, 124, 138, '#fff', 4)}${s.labels(1000, 108, 26, '#fff', thousands)}${s.needle(78, 162, 10, '#fff')}
        ${hub(uid, 78, '#8f6bff', 3)}${symbol('0D', 180, 118, 1.1)}${readout('0D', 180, 194, 74, { gap: 22 })}${rpmRead()}`);
    },
    cells: () => ['05', 'volt', 'boost', 'extra'].map((id) => mini(id)).join(''),
  },
  bars: {
    name: 'แท่งสี', accent: '#1fb0ff',
    main(uid, red) {
      let out = '';
      for (let i = 0; i < 24; i++) {
        const rpm = ((i + 0.5) / 24) * rpmMax, height = 34 + 138 * (i / 23) ** 1.8, hot = rpm > red;
        out += `<rect x="${4 + i * 14.8}" y="${(246 - height).toFixed(1)}" width="11.8" height="${height.toFixed(1)}" rx="2" data-at="${(i / 24) * rpmMax}" ${hot ? 'class="red"' : ''} style="--on: ${hot ? '#ff2418' : mix('#00c2ff', '#c01fff', i / 18 > 1 ? 1 : i / 18)}"/>`;
      }
      let labels = '';
      const top = rpmMax / 1000;
      for (let k = 0; k <= top; k++) labels += write(k === 0 ? 8 : k === top ? 350 : 4 + (k / top) * 355.2, 268, 20, k, `font-weight="600" ${k * 1000 > red ? 'style="fill: #ff6a5e"' : ''}`);
      return svg(360, 274, `${readout('0D', 108, 96, 116, { gap: 27, small: 19 })}${symbol('0D', 58, 117, 1, 'data-w="0D" data-by')}
        <g data-w="0C">${symbol('0C', 20, 164, 1)}${write(36, 175, 32, '--', 'data-v="0C" font-weight="700" style="fill: var(--accent); text-anchor: start"')}${write(122, 175, 16, 'rpm', 'class="unit" style="text-anchor: start"')}</g><g data-seg="0C">${out}</g>${labels}`);
    },
    cells: usual,
  },
  neon: {
    name: 'ฟ้านีออน', accent: '#19b5ff',
    main(uid, red) {
      const s = rpmScale();
      // แสงเรืองใช้แถบจางซ้อนกัน ไม่ใช้ฟิลเตอร์เบลอที่กินแรงเครื่อง
      return svg(360, 310, `<g opacity=".13">${s.fill(146, 58, '#1f8cff')}</g><g opacity=".2">${s.fill(146, 44, '#1f8cff')}</g>${s.segments(60, 128, 164, 5, (share) => mix('#0a5cff', '#2ef2ff', share), red)}${s.band(122, 2, '#2d5f8a')}${s.labels(1000, 106, 26, '#d8ecff', thousands)}
        ${hub(uid, 82, '#2f7dff', 2)}${disc(180, 172, 77, 'none', '#174a88', 4)}${symbol('0D', 180, 118, 1.1)}${readout('0D', 180, 196, 80)}${rpmRead()}`);
    },
    cells: usual,
  },
  sport: {
    name: 'แดงสปอร์ต', accent: '#ff2a1c',
    main(uid, red) {
      const s = rpmScale();
      const heat = scale({ id: '05', from: 218, sweep: -76, min: 40, max: 120 });
      const hot = limitsOf('05')[1];
      return svg(360, 362, `${s.band(165, 4, '#ff2418')}${s.band(152, 14, '#4a0a0d')}${s.band(152, 14, '#e01010', red)}${alarm(s, 152, 22)}${s.ticks(250, 136, 146, '#ff8d84', 1.5)}${s.ticks(1000, 128, 160, '#fff', 4)}
        ${s.labels(1000, 110, 28, '#fff', thousands)}${s.needle(84, 158, 12, '#ff2418')}${hub(uid, 84, '#ff2418', 3)}${symbol('0D', 180, 116, 1.1)}${readout('0D', 180, 196, 80, { cls: 'gold' })}
        ${rpmRead(298, 32)}${heat.band(152, 10, '#16324a')}${hot == null ? '' : heat.band(152, 10, '#6b1f1c', hot, 120)}${heat.fill(152, 10, '#1fb0ff')}${write(64, 318, 15, 'C', 'class="unit"')}${write(296, 318, 15, 'H', 'class="unit"')}
        <g data-w="05">${symbol('05', 140, 345, 0.95)}${write(181, 356, 28, '--', 'data-v="05" font-weight="700"')}${write(207, 355, 16, '°C', 'class="unit" style="text-anchor: start"')}</g>`);
    },
    cells: () => ['volt', 'boost', 'extra', 'extra2'].map((id) => cell(id)).join(''),
  },
  classic: {
    name: 'คลาสสิก', accent: '#ffae00',
    main(uid, red) {
      const s = rpmScale();
      return svg(360, 344, `<defs><radialGradient id="${uid}" cx=".5" cy=".35" r=".75"><stop offset="0" stop-color="#f6f3ea"/><stop offset=".75" stop-color="#e2dfd4"/><stop offset="1" stop-color="#bdb9ac"/></radialGradient></defs>
        ${disc(180, 172, 168, `url(#${uid})`, '#8d9299', 5)}${alarm(s, 158, 10)}${s.band(158, 10, '#ffa800', Math.max(0, red - 800), red)}${s.band(158, 10, '#f01408', red)}
        ${s.ticks(200, 150, 162, '#2a2a2a', 1.5)}${s.ticks(1000, 140, 162, '#111', 5)}${s.labels(1000, 120, 32, '#111', thousands)}${s.needle(60, 154, 14, '#f01408')}
        ${hub(uid, 82, '#9aa0a8', 4)}${symbol('0D', 180, 118, 1.1)}${readout('0D', 180, 196, 78)}${rpmRead(310, 34, 'class="ink"')}`);
    },
    cells: () => ['05', 'volt', 'boost', 'extra'].map((id) => mini(id, true)).join(''),
  },
  twin: {
    name: 'ความเร็ว + บูสต์', accent: '#00c8ff',
    main(uid) {
      const s = scale({ id: '0D', max: 180 });
      return svg(360, 290, `${s.band(150, 26, '#062c48')}${s.fill(150, 26, '#00c8ff')}${s.band(167, 2, '#8fdcff')}${s.ticks(5, 126, 132, '#7fa8c0', 1.5)}${s.ticks(20, 122, 134, '#fff', 3.5)}
        ${s.labels(20, 106, 20, '#d8ecff')}${hub(uid, 84, '#00c8ff', 2)}${symbol('0D', 180, 114, 1.2)}${readout('0D', 180, 198, 88)}`);
    },
    cells: () => wideBoost() + ['0C', '05', 'volt'].map((id) => cell(id)).join(''),
  },
  arch: {
    name: 'โค้งกว้าง', accent: '#ffd000',
    main(uid, red) {
      const s = scale({ id: '0C', cx: 180, cy: 196, from: -78, sweep: 156, max: rpmMax });
      const color = (share) => (share < 0.5 ? mix('#0a84ff', '#00e8a8', share * 2) : mix('#00e8a8', '#ffd000', share * 2 - 1));
      return svg(360, 292, `<g opacity=".13">${s.fill(154, 44, '#00e8a8')}</g>${s.segments(56, 138, 169, 5.5, color, red)}${s.band(175, 3, '#59636f')}${s.band(175, 5, '#ff2418', red)}${s.labels(1000, 121, 22, '#e8eef4', thousands)}
        ${symbol('0D', 132, 230, 0.9, 'data-w="0D" data-by')}${readout('0D', 180, 211, 108, { gap: 24 })}<g data-w="0C">${symbol('0C', 104, 268, 1.2)}${write(181, 283, 46, '--', 'data-v="0C" font-weight="700" style="fill: var(--accent)"')}${write(246, 282, 18, 'rpm', 'class="unit" style="text-anchor: start"')}</g>`);
    },
    cells: usual,
  },
  turbo: {
    name: 'เน้นบูสต์', accent: '#a070ff',
    main(uid) {
      const s = scale({ id: 'boost', max: 1.5 });
      const high = limitsOf('boost')[1];
      return svg(360, 310, `<defs>${gradient(uid, [[0, '#4a1fff'], [1, '#d14dff']])}</defs>${s.band(146, 34, '#1a1240')}${high == null ? '' : s.band(146, 34, '#960f26', high, 1.5)}${s.fill(146, 34, `url(#${uid})`)}${s.band(167, 3, '#a070ff')}
        ${s.ticks(0.05, 122, 128, '#8f89c0', 1.5)}${s.ticks(0.25, 116, 128, '#fff', 4)}${s.labels(0.25, 100, 17, '#e6e1ff')}${s.mark('peak', 130, 165, '#ffe14d')}${s.needle(74, 162, 10, '#fff')}
        ${hub(uid, 70, '#a070ff', 2)}${symbol('boost', 180, 122, 1.2)}${readout('boost', 180, 190, 58, { gap: 24 })}
        <g>${write(180, 282, 15, 'สูงสุด', 'class="unit"')}${write(180, 306, 25, '--', 'data-v="peak" font-weight="700" style="fill: #ffe14d"')}</g>`);
    },
    cells: () => ['0D', '0C', '05', 'volt'].map((id) => cell(id)).join(''),
  },
  grid: {
    name: 'ตัวเลขล้วน', accent: '#5aa2ff', plain: true,
    cells: () => `${cell('0D', 'top')}<li class="head">เครื่องยนต์</li>${['0C', '05', 'boost', 'volt', 'extra', 'extra2'].filter((id) => !['km', 'drive', 'clock'].includes(resolve(id))).map((id) => cell(id)).join('')}<li class="head">ทริป</li>${['km', 'drive', 'clock'].map((id) => cell(id, 'third')).join('')}`,
    art: () => svg(360, 250, [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
      const x = 62 + (i % 3) * 118, y = 58 + Math.floor(i / 3) * 80;
      return `${write(x, y, 42, ['84', '2150', '88', '0.55', '13.9', '46', '12.5', '0:15', '10:30'][i], 'font-weight="700"')}<rect x="${x - 46}" y="${y + 12}" width="92" height="4" fill="#5aa2ff"/>`;
    }).join('')),
  },
  sprint: {
    name: 'จับเวลา 0–100', accent: '#00eba0',
    main(uid) {
      const s = scale({ id: '0D', max: 100 });
      return svg(360, 310, `${s.band(150, 24, '#06352a')}${s.fill(150, 24, '#00eba0')}${s.ticks(10, 126, 134, '#fff', 3)}${s.labels(20, 110, 18, '#d6f5ec')}${hub(uid, 87, '#1f6b57', 2)}
        ${symbol('drive', 180, 106, 1.1)}<g class="time">${write(180, 200, 78, '--', 'data-v="sprint" font-weight="700"')}</g>${write(180, 228, 18, 'วินาที', 'class="unit"')}${write(180, 300, 22, '', 'data-v="phase" font-weight="600" style="fill: var(--accent)"')}`);
    },
    cells: () => ['0D', '05', 's60', 'best'].map((id) => cell(id)).join('') + '<li class="runs"><b>3 ครั้งล่าสุด</b><output data-v="runs">--</output></li>',
    foot: 'จอดนิ่งแล้วออกตัว ระบบจับเวลาเอง คลาดได้ราว 0.5 วินาที ใช้ในที่ปิดเท่านั้น',
  },
  list: { name: 'รายการค่า', accent: '#58d6d0', plain: true, cells: () => '', art: () => svg(360, 250, [0, 1, 2, 3, 4].map((i) => `${write(24, 46 + i * 46, 24, ['ความเร็ว', 'รอบเครื่อง', 'หม้อน้ำ', 'แบต', 'บูสต์'][i], 'style="text-anchor: start; fill: #a7b0ba"')}${write(336, 46 + i * 46, 30, ['84', '2150', '88', '13.9', '0.55'][i], 'font-weight="700" style="text-anchor: end; fill: #58d6d0"')}<path d="M24 ${58 + i * 46}H336" stroke="#2a3038"/>`).join('')) },
};

/* ภาพย่อของสามแบบเดิม */
const OLD = {
  needle: ['เข็ม', '#1fb6ff', () => {
    const s = scale({ id: 'x', max: 8, cy: 150 });
    return svg(360, 290, `${disc(180, 150, 140, '#071a22', '#9fb3bd', 4)}${s.band(124, 24, '#00c8e8')}${s.ticks(1, 112, 136, '#fff', 4)}<path d="M184 154L88 92L176 144Z" fill="#ff2418"/>${disc(180, 150, 16, '#222')}${write(180, 236, 62, '84', 'font-weight="700"')}`);
  }],
  digital: ['ดิจิทัล', '#1fb6ff', () => svg(360, 250, `${write(180, 138, 150, '84', 'font-weight="700"')}${write(180, 190, 46, '2150', 'font-weight="700" style="fill: #1fb6ff"')}${[...Array(18)].map((_, i) => `<rect x="${20 + i * 18}" y="208" width="14" height="26" fill="${i < 7 ? '#1fb6ff' : '#2b4055'}"/>`).join('')}`)],
  ring: ['วงแหวน', '#ff7800', () => {
    const s = rpmScale();
    return svg(360, 310, `${s.band(150, 30, '#3a2f2b')}${s.band(150, 30, '#c21a10', 4400)}${s.band(150, 30, '#ff7800', 0, 2150)}${write(180, 200, 140, '84', 'font-weight="700"')}${write(180, 268, 54, '2150', 'font-weight="700" style="fill: #ff7800"')}`);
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
  for (const el of root.querySelectorAll(`[data-arc="${id}"]`)) glide(el, share(el.dataset), (s) => { el.style.strokeDasharray = `${s.toFixed(4)} 2`; });
  for (const el of root.querySelectorAll(`[data-needle="${id}"]`)) glide(el, share(el.dataset), (s) => { el.style.transform = `rotate(${(Number(el.dataset.from) + s * el.dataset.sweep).toFixed(2)}deg)`; });
  for (const el of root.querySelectorAll(`.mark[data-needle="${id}"]`)) el.classList.toggle('off', !value);
  for (const el of root.querySelectorAll(`[data-bar="${id}"]`)) paintBar(el, value);
  for (const group of root.querySelectorAll(`[data-seg="${id}"]`)) {
    const cells = [...group.children];
    const step = cells[1].dataset.at - cells[0].dataset.at;
    glide(group, Math.min(1, (value ?? 0) / (step * cells.length)), (s) => fillCells(cells, s * cells.length));
  }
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
  const list = rows.map(([id, name, unit]) => `<li data-w="${id}"><b>${icon(id)}${name}</b><small data-note="${id}" data-unit=""></small><svg class="spark" data-spark="${id}" viewBox="0 0 72 30" aria-hidden="true"><path/></svg><div><output data-v="${id}">--</output> <span>${unit}</span></div><i data-range="${id}"></i></li>`).join('');
  root.innerHTML = `${main ? `<div class="f-main">${main(`f${++uid}`, redline)}<time data-v="clock"></time></div>` : ''}
    <div class="f-side"><ul>${current === 'list' ? list || '<li class="none">ต่อกับรถแล้วค่าทั้งหมดจะขึ้นที่นี่</li>' : cells()}</ul>${foot ? `<p>${foot}</p>` : ''}</div>`;
  for (const [id, [value, bad, note]] of values) apply(root, id, value, bad, note);
  for (const id of range.keys()) paintRange(id);
  paintOver();
}

/** ทั้งวงเป็นสีแดงเมื่อรอบเข้าเขตแดง แม้ปิดเสียงเตือนไว้ */
function paintOver() {
  root.classList.toggle('over', (values.get('0C')?.[0] ?? 0) >= redline);
}

const sparks = new Map(); // id -> ค่าล่าสุด 40 ค่า
const sparkAt = new Map(); // id -> เวลาที่เพิ่มจุดล่าสุด
function paintSpark(id) {
  const line = root.querySelector(`[data-spark="${id}"] path`);
  const list = sparks.get(id);
  if (!line || META[id]?.show || !list || list.length < 2) return;
  const min = Math.min(...list), max = Math.max(...list);
  const span = Math.max(max - min, Math.abs(max) * 0.1, 0.1); // ค่าที่แทบนิ่งต้องดูนิ่ง
  const middle = (min + max) / 2;
  line.setAttribute('d', list.map((v, i) => `${i ? 'L' : 'M'}${(2 + (i / (list.length - 1)) * 68).toFixed(1)} ${(15 - ((v - middle) / span) * 24).toFixed(1)}`).join(''));
}

function paintRange(id) {
  paintSpark(id);
  const el = root.querySelector(`[data-range="${id}"]`);
  if (el) el.textContent = `${range.get(id).map((v) => text(id, v)).join(' – ')}`;
}

export function setFace(id, value, bad = false, note = '') {
  values.set(id, [value, bad, note]);
  if (!current) return;
  apply(root, id, value, bad, note);
  if (id === '0C') paintOver();
}

/** ค่าสดจากรถ ใช้กับต่ำสุด-สูงสุดและการจับเวลา */
export function feedFace(id, value, now) {
  if (value != null) {
    const [low, high] = range.get(id) ?? [value, value];
    range.set(id, [Math.min(low, value), Math.max(high, value)]);
    // เส้นย่อเก็บวินาทีละจุด จะได้เห็นแนวโน้มราว 40 วินาทีแม้ค่ามาถี่
    const line = sparks.get(id) ?? [];
    if (now - (sparkAt.get(id) ?? -Infinity) >= 1000) {
      sparkAt.set(id, now);
      sparks.set(id, [...line.slice(-39), value]);
    } else line[line.length - 1] = value;
    if (current === 'list') paintRange(id);
  }
  if (id !== '0D') return;
  const { phase, elapsed, times, best, runs } = sprint.read(value, now);
  const seconds = (ms) => (ms == null ? null : ms / 1000);
  setFace('sprint', phase === 'run' ? seconds(elapsed) : seconds(times[100]));
  setFace('s60', seconds(times[60]));
  setFace('best', seconds(best));
  setFace('runs', runs.length ? runs.map((ms) => (ms / 1000).toFixed(1)).join('  ·  ') : null);
  if (current === 'sprint') root.classList.toggle('running', phase === 'run');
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
  sparks.clear();
  sparkAt.clear();
  sprint = createSprint();
  for (const id of ['sprint', 's60', 'best', 'runs']) setFace(id, null);
  setFace('phase', 'จอดให้นิ่งก่อน');
}
