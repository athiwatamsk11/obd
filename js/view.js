// วาดหน้าปัด ช่องค่า และกราฟ ไม่ยุ่งกับการเชื่อมต่อ
import { beep, createAlarm } from './alarm.js';
import { barHtml, createHold, paintBar, setBarLimits } from './bars.js';
import { createBoost } from './boost.js';
import { initCluster, setCluster, setHold, setPeak, setRedline, showSub } from './cluster.js';
import { horsepower, kmPerLitre, litresPerHour, META } from './derived.js';
import { feedFace, initFaces, resetFaces, setFace, setFaceRedline, setFaceRows } from './faces.js';
import { icon } from './icons.js';
import { createRecorder } from './recorder.js';
import { initRing, setRing, setRingHold, setRingRedline } from './ring.js';
import { activeAlert, ALERTS, judge, readAlerts } from './settings.js';
import { createTrip } from './trip.js';

const $ = (id) => document.getElementById(id);
const VOLT = { name: 'แรงดันแบต', unit: 'V', digits: 1 };
const BOOST = { name: 'บูสต์เทอร์โบ', unit: 'bar', digits: 2 };
const info = (id) => ({ volt: VOLT, boost: BOOST })[id] ?? META[id];
const KEEP_MS = 300_000;
// ช่วงแกนตั้งขั้นต่ำ กันไม่ให้ค่าที่แกว่งเล็กน้อยดูเหมือนเปลี่ยนแรง
const MIN_SPAN = { rpm: 1000, 'กม./ชม.': 20, '°C': 10, kPa: 20, V: 2, '%': 20, bar: 0.5 };

let alerts = readAlerts(null);
let sensors = [];
let boost = createBoost(NaN);
let peak = 0; // บูสต์สูงสุดตั้งแต่เชื่อมต่อ
const latest = new Map();
const history = new Map();

const format = (id, value) => (value == null ? '–' : META[id]?.show?.(value) ?? value.toFixed({ volt: 1, boost: 2, '0C': 0 }[id] ?? META[id]?.digits ?? 0));

// น้ำมันของรถคันนี้: { pid, fuel, factor, price } และความกดอากาศที่รถบอก
let fuel = null;
let baro = null;
let smooth = null; // อัตราใช้น้ำมันแบบเฉลี่ยสั้น ๆ ไม่ให้ กม./ลิตร กระโดด
let smoothAt = 0;
export const setBaro = (value) => { baro = value; };
export function setFuel(next) {
  fuel = next;
  paintTrip();
}
export const tripFuel = () => trip.data.fuelL;
export function scaleTripFuel(ratio) {
  trip.scaleFuel(ratio);
  unsaved = true;
  saveTrip();
  paintTrip();
}

/** ค่าที่คิดต่อจากค่าที่เพิ่งอ่านได้ */
function derive(id, value) {
  if (id === fuel?.pid) {
    const lph = value == null ? null : latest.get('0C') === 0 ? 0 : litresPerHour(id, value, fuel.fuel, fuel.factor);
    const now = Date.now();
    smooth = lph == null || smooth == null ? lph : smooth + (lph - smooth) * (1 - Math.exp((smoothAt - now) / 1600));
    smoothAt = now;
    show('lph', lph);
    show('kmpl', kmPerLitre(latest.get('0D'), smooth));
    show('avg', trip.economy);
  }
  if (id === '10' && fuel?.petrol) show('hp', value == null ? null : horsepower(value));
  if (id === '0B' && baro != null) show('vac', value == null ? null : Math.max(0, baro - value));
  if (id === '07') show('trim', value == null || latest.get('06') == null ? null : value + latest.get('06'));
}

// ขีดรอบสูงสุดล่าสุด ใช้ร่วมกันทุกหน้าปัด
const hold = createHold();
function showHold(rpm) {
  setFace('hold', rpm);
  setHold(rpm);
  setRingHold(rpm);
  $('blocks').querySelectorAll('i').forEach((block, i) => { block.classList.toggle('held', rpm != null && i === Math.ceil(rpm / 250) - 1); });
}

let dialMax = 6000;
let hasBoost = true; // ใช้ค่าของรถคันล่าสุดจนกว่าจะบอกใหม่
let slotNow = 'boost';

/* ---------- แถบรอบเครื่องแบบดิจิทัล ---------- */
let scaleMax = 0;

function drawScale(max) {
  scaleMax = max;
  // ช่องละ 250 rpm พร้อมเลขพันกำกับ
  let blocks = '';
  for (let rpm = 250; rpm <= max; rpm += 250) blocks += rpm > alerts.rpm.limit ? '<i class="red"></i>' : '<i></i>';
  for (let k = 0; k < max / 1000; k++) blocks += `<span style="grid-column: ${k * 4 + 1} / span 4">${k}</span>`;
  $('blocks').innerHTML = blocks;
}

function drawBlocks(rpm) {
  if (rpm > 5800 && scaleMax < 8000) drawScale(8000);
  $('blocks').querySelectorAll('i').forEach((block, i) => { block.classList.toggle('on', (rpm ?? 0) > i * 250); });
}

/* ---------- ค่าและช่อง ---------- */
export function setSensors(list, { boost: turbo = hasBoost, slot = slotNow } = {}) {
  hasBoost = turbo;
  slotNow = slot;
  const ids = list.flatMap((id) => (id === '0B' && turbo ? ['boost', '0B'] : id)); // บูสต์คิดจากแรงดันท่อไอดี
  sensors = ids;
  $('tiles').replaceChildren(...ids.filter((id) => id !== '0C' && id !== '0D').map((id) => {
    const item = document.createElement('li');
    item.dataset.id = id;
    item.classList.toggle('slot', id === slot);
    item.innerHTML = '<b></b><div><output>–</output> <span class="unit"></span></div>' + barHtml(id) + '<small></small>';
    item.querySelector('b').innerHTML = `${icon(id)}${info(id).name}`;
    item.querySelector('.unit').textContent = info(id).unit;
    return item;
  }));
  for (const id of ['05', 'boost']) showSub(id, ids.length ? ids.includes(id) : id !== 'boost' || turbo);
  buildCharts();
  setFaceRows(ids.map((id) => [id, info(id).name, info(id).unit]), slot);
  ids.forEach((id) => { if (latest.has(id)) paint(id); });
}

/* ---------- ทริป ---------- */
let trip = createTrip();
let keepTrip = true; // ข้อมูลจำลองไม่ปนกับทริปจริง
let savedAt = 0;
let unsaved = false; // กันหน้าที่เปิดค้างไว้เฉย ๆ เขียนทับทริปจากอีกหน้า

let recorder = createRecorder(null);

function loadTrip() {
  try { return JSON.parse(localStorage.getItem('trip')); } catch { return null; }
}

export function saveTrip() {
  if (!keepTrip) return;
  recorder.save();
  if (!unsaved) return;
  unsaved = false;
  try { localStorage.setItem('trip', JSON.stringify(trip.data)); } catch { /* ไม่จำก็ยังใช้ได้ */ }
}

export function useTrip(simulated) {
  if (keepTrip && simulated) saveTrip();
  if (keepTrip === simulated || !simulated) trip = createTrip(simulated ? null : loadTrip());
  keepTrip = !simulated;
  if (keepTrip) recorder.load();
  paintTrip();
}

export function resetTrip() {
  trip = createTrip();
  recorder.clear();
  unsaved = true;
  saveTrip();
  paintTrip();
}

function paintTrip() {
  const { km, movingMs, maxSpeed, maxTemp, maxBoost } = trip.data;
  const minutes = Math.floor(movingMs / 60_000);
  const texts = {
    km: km.toFixed(1),
    time: `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`,
    average: trip.average.toFixed(0),
    speed: maxSpeed.toFixed(0),
    temp: maxTemp ? maxTemp.toFixed(0) : '–',
    boost: maxBoost.toFixed(2),
  };
  const { fuelL, idleMs, idleL } = trip.data;
  texts.idle = Math.floor(idleMs / 60_000);
  texts['idle-fuel'] = fuelL > 0 ? ` · ${idleL.toFixed(2)} ลิตร` : '';
  texts.fuel = fuelL.toFixed(2);
  texts.economy = trip.economy?.toFixed(1) ?? '–';
  texts.cost = fuel?.price ? (fuelL * fuel.price).toFixed(0) : '–';
  for (const [key, text] of Object.entries(texts)) $(`trip-${key}`).textContent = text;
  document.querySelectorAll('.fuel-row').forEach((row) => { row.hidden = !fuel && !fuelL; });
  $('trip-boost').closest('div').hidden = !hasBoost;
  setFace('km', km);
  setFace('drive', texts.time);

  const { seconds, first, last } = recorder.summary();
  const clock = (s) => new Date(s * 1000).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  $('drive-info').textContent = seconds
    ? `${seconds < 60 ? 'ไม่ถึง 1' : Math.floor(seconds / 60)} นาที · ${clock(first)}–${clock(last)}`
    : 'จะเริ่มเองเมื่อต่อกับรถ';
  $('drive-actions').hidden = !seconds;
}

/** จดเหตุการณ์ลงบันทึกการขับ เช่น หลุดหรือต่อกลับได้ */
export function noteDrive(event) {
  if (keepTrip) recorder.note(event, Date.now());
}

export function driveFile() {
  const day = new Date((recorder.summary().first ?? 0) * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}-${pad(day.getHours())}${pad(day.getMinutes())}`;
  return { name: `drive-${stamp}.csv`, text: recorder.toCsv() };
}

let soundOn = true;
export const setSound = (on) => { soundOn = on; };
// ค่ามาถี่ขึ้นแล้ว จึงกำหนดเวลาขั้นต่ำ กันแรงดันตกชั่วขณะตอนสตาร์ตหรือค่ากระโดดครั้งเดียวทำให้เตือน
const HOLD_MS = { volt: 2000, '05': 1000 };
// แต่ละหัวข้อนับแยกกัน ถ้าเตือนพร้อมกันเสียงจะไม่ซ้อน
const checks = Object.fromEntries(Object.keys(ALERTS).map((key) => [key, createAlarm(() => !soundOn || beep(), key === 'chargeLow' ? 5000 : HOLD_MS[ALERTS[key].id])]));

/** ใช้เกณฑ์เตือนชุดใหม่ทันที */
export function setAlerts(next, max = 6000) {
  const moved = next.rpm.limit !== alerts.rpm.limit || max !== dialMax;
  alerts = next;
  dialMax = max;
  setBarLimits(alerts, max);
  if (moved) {
    setRedline(alerts.rpm.limit, max);
    setRingRedline(alerts.rpm.limit, max);
    drawScale(max);
  }
  setFaceRedline(alerts.rpm.limit, max); // เขตเตือนของทุกค่าวาดอยู่บนวงด้วย
  for (const id of latest.keys()) paint(id);
  if (!latest.has('0C')) setCluster('0C', null);
  if (!latest.has('0D')) setRing('0D', null);
}

export function resetHistory() {
  history.clear();
  latest.clear();
  peak = 0;
  setPeak(null);
  setFace('peak', null);
  resetFaces();
}

export function show(id, value) {
  latest.set(id, value);
  if (!history.has(id)) history.set(id, []);
  const list = history.get(id);
  const now = Date.now();
  // กราฟเก็บไม่เกินราว 4 จุดต่อวินาที แทนจุดล่าสุดถ้ามาถี่กว่านั้น
  if (list.length > 1 && now - list.at(-2).t < 250 && (value == null) === (list.at(-1).v == null)) list.pop();
  list.push({ t: now, v: value });
  while (list.length && list[0].t < now - KEEP_MS) list.shift();
  paint(id);
  if (id === '0C') showHold(hold(value, now));
  trip.read(id, value, now);
  feedFace(id, value, now);
  if (keepTrip) recorder.add(id, value, now);
  if (value) unsaved = true;
  if (id === '0D') {
    if (!$('tab-graph').hidden) paintTrip();
    if (now - savedAt > 5000) {
      savedAt = now;
      paintTrip();
      saveTrip();
    }
  }
  derive(id, value);
  const active = activeAlert(alerts, id, value, latest.get('0C'));
  for (const key of Object.keys(ALERTS)) if (ALERTS[key].id === id) checks[key](key === active, now);
  if (id === '0B' && hasBoost) {
    const before = boost.air;
    const bar = boost.read(value, latest.get('0C'));
    if (boost.air !== before) try { localStorage.setItem('air', boost.air); } catch { /* ไม่จำก็ยังใช้ได้ */ }
    if (bar != null) {
      setPeak(peak = Math.max(peak, bar));
      setFace('peak', peak);
    }
    show('boost', bar);
  }
}

/** ล้างตัวเลขบนหน้าปัด แต่เก็บกราฟไว้ดูย้อนหลังได้ */
export function clearValues() {
  for (const id of ['0C', '0D', ...sensors]) {
    latest.set(id, null);
    paint(id);
  }
}

function paint(id) {
  const value = latest.get(id);
  let [state, note] = judge(alerts, id, value, latest.get('0C')) ?? ['', null];
  setFace(id, value, state === 'bad', note?.replace(/^⚠ .*?(ต่ำกว่า|ถึง)/, '⚠ $1')); // ชื่อค่าอยู่บนวงแล้ว ข้อความยาวจะทับขอบ
  if (id === '0C') {
    drawBlocks(value);
    $('tab-dash').classList.toggle('over', (value ?? 0) >= alerts.rpm.limit); // ทั้งวงเป็นสีแดง
    if (value == null) showHold(hold(null, 0));
  }
  if (id === '0C' || id === '0D') {
    const bad = state === 'bad';
    setCluster(id, value, bad, note);
    setRing(id, value, bad, note);
    const output = $(`v-${id}`);
    output.textContent = format(id, value);
    output.parentElement.classList.toggle('bad', bad);
    output.nextElementSibling.textContent = bad ? note : info(id).unit;
    return;
  }
  const tile = $('tiles').querySelector(`[data-id="${id}"]`);
  if (!tile) return;
  tile.querySelector('output').textContent = format(id, value);
  if (note === null) {
    const seen = history.get(id).filter((p) => p.v != null).map((p) => p.v);
    note = `ต่ำสุด ${format(id, Math.min(...seen))} สูงสุด ${format(id, Math.max(...seen))}`;
  }
  tile.classList.toggle('bad', state === 'bad');
  const bar = tile.querySelector('.level');
  if (bar) paintBar(bar, value);
  setCluster(id, value, state === 'bad');
  tile.querySelector('small').textContent = note;
}

/* ---------- กราฟ ---------- */
let pointer = null; // ตำแหน่งที่ชี้ เป็นสัดส่วน 0-1 ใช้ร่วมกันทุกกราฟ
const LEFT = 44;

function buildCharts() {
  $('charts').replaceChildren(...sensors.filter((id) => !info(id).show).map((id) => {
    const chart = document.createElement('div');
    chart.className = 'chart';
    chart.dataset.id = id;
    chart.innerHTML = '<div><b></b><output></output></div><svg role="img"></svg><small></small>';
    chart.querySelector('b').textContent = info(id).name;
    const svg = chart.querySelector('svg');
    const move = (event) => {
      const box = svg.getBoundingClientRect();
      pointer = Math.min(1, Math.max(0, (event.clientX - box.left - LEFT) / (box.width - LEFT)));
      drawCharts();
    };
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerleave', () => { pointer = null; drawCharts(); });
    return chart;
  }));
}

export function drawCharts() {
  if ($('tab-graph').hidden) return;
  paintTrip();
  if ($('p-trip-chart').hidden) return;
  const range = Number(document.querySelector('[name="range"]:checked').value) * 1000;
  const ends = [...history.values()].map((list) => list.at(-1)?.t ?? 0);
  const end = Math.max(0, ...ends); // หยุดที่ค่าสุดท้ายเมื่อเลิกเชื่อมต่อ
  $('graph-empty').hidden = end > 0;
  $('charts').hidden = end === 0;
  for (const chart of $('charts').children) drawChart(chart, end - range, range);
}

function drawChart(chart, start, range) {
  const { id } = chart.dataset;
  const { name, unit } = info(id);
  const svg = chart.querySelector('svg');
  const width = svg.clientWidth, height = svg.clientHeight;
  const points = (history.get(id) ?? []).filter((p) => p.t >= start);
  const valid = points.filter((p) => p.v != null);
  const output = chart.querySelector('output');
  if (!valid.length) {
    svg.replaceChildren();
    output.textContent = '–';
    chart.querySelector('small').textContent = 'ไม่มีข้อมูลในช่วงนี้';
    return;
  }
  const values = valid.map((p) => p.v);
  const min = Math.min(...values), max = Math.max(...values);
  const span = Math.max((max - min) * 1.15, MIN_SPAN[unit] ?? (Math.abs(max) * 0.2 || 1));
  let low = (min + max - span) / 2;
  if (min >= 0 && low < 0) low = 0;
  const high = low + span;
  const x = (t) => LEFT + ((t - start) / range) * (width - LEFT - 6);
  const y = (v) => 8 + (1 - (v - low) / (high - low)) * (height - 16);

  let path = '';
  let previous = null;
  for (const p of points) {
    if (p.v != null) path += `${previous && p.t - previous.t < 8000 ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
    previous = p.v == null ? null : p;
  }
  const grid = [high, (low + high) / 2, low].map((v) => `<line class="grid" x1="${LEFT}" x2="${width}" y1="${y(v)}" y2="${y(v)}"/>`
    + `<text x="${LEFT - 8}" y="${y(v) + 4}" text-anchor="end">${format(id, v)}</text>`).join('');

  let picked = valid.at(-1);
  let cross = '';
  let when = '';
  if (pointer !== null) {
    const target = start + pointer * range;
    picked = valid.reduce((a, b) => (Math.abs(b.t - target) < Math.abs(a.t - target) ? b : a));
    cross = `<line class="cross" x1="${x(picked.t)}" x2="${x(picked.t)}" y1="0" y2="${height}"/>`;
    when = `${new Date(picked.t).toLocaleTimeString('th-TH')} · `;
  }
  svg.innerHTML = `${grid}<path class="series" d="${path}"/>${cross}<circle class="dot" r="4.5" cx="${x(picked.t)}" cy="${y(picked.v)}"/>`;
  output.textContent = `${when}${format(id, picked.v)} ${unit}`;
  const average = values.reduce((sum, v) => sum + v, 0) / values.length;
  const summary = `ต่ำสุด ${format(id, min)} · เฉลี่ย ${format(id, average)} · สูงสุด ${format(id, max)}`;
  chart.querySelector('small').textContent = summary;
  svg.setAttribute('aria-label', `${name} ${summary} ${unit}`);
}

export function initView() {
  try { boost = createBoost(Number(localStorage.getItem('air') ?? NaN)); } catch { /* ใช้ความดันมาตรฐาน */ }
  trip = createTrip(loadTrip());
  try { recorder = createRecorder(localStorage); } catch { /* เก็บในหน่วยความจำแทน */ }
  initCluster($('cluster'), $('meters'), $('boost'));
  initRing($('ring'));
  initFaces($('face'));
  setBarLimits(alerts, dialMax);
  drawScale(6000);
  document.querySelectorAll('[name="range"]').forEach((input) => input.addEventListener('change', drawCharts));
  window.addEventListener('resize', drawCharts);
  setInterval(drawCharts, 500);
}
