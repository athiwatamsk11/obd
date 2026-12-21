import { beep, checkSound, refreshSound, resumeSound, soundReady, soundState, unlockSound, watchSound } from './alarm.js';
import { BleTransport, isSupported } from './ble.js';
import { brandOf } from './brand.js';
import { calmCharge, carKey, choices, derivable, derivedList, dialOf, FAST, MAX_PICKS, newCar, required, slotChoices, slotOf, slowList } from './car.js';
import { calibrate, DERIVED, FUELS, fuelPid, META } from './derived.js';
import { Elm327, PIDS } from './elm327.js';
import { gallery, showFace } from './faces.js';
import { createReport, survey } from './report.js';
import { describe, parseVin, runScan, toText, verdict } from './scan.js';
import { ALERTS, limitText, nudge, readAlerts } from './settings.js';
import { SimulatorTransport } from './simulator.js';
import {
  clearValues, drawCharts, driveFile, initView, noteDrive, resetHistory, resetTrip, saveTrip, scaleTripFuel, setAlerts, setBaro, setFuel, setSensors, setSound, show, tripFuel, useTrip,
} from './view.js';

const $ = (id) => document.getElementById(id);

let reportText = '';
let lastReport = null;
let session = null; // { transport, elm } ของการเชื่อมต่อปัจจุบัน
const logLines = [];
const report = createReport();

let askedVin = false;
function log(kind, text) {
  report.add(kind, text);
  if (kind === 'tx') askedVin = text.startsWith('0902');
  else if (kind === 'rx' && askedVin) text = '[ซ่อนเลขตัวถัง]';
  const mark = { tx: '→', rx: '←', err: '!', info: '·' }[kind];
  const time = new Date().toTimeString().slice(0, 8);
  logLines.push(`${time} ${mark} ${text.replace(/[\r\n]+/g, ' | ')}`);
  if (logLines.length > 500) logLines.shift();
  const box = $('log');
  if (box.closest('details').open) {
    box.textContent = logLines.join('\n');
    box.scrollTop = box.scrollHeight;
  }
}

function step(name, state, text) {
  const row = document.querySelector(`[data-step="${name}"]`);
  row.className = state || (/^(กำลัง|ลอง)/.test(text) ? 'busy' : '');
  row.querySelector('span').textContent = text;
}

const message = (text) => { $('message').textContent = text; };

function openTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => { tab.hidden = tab.id !== `tab-${name}`; });
  document.querySelectorAll('nav button').forEach((button) => {
    if (button.dataset.go === (name === 'faces' ? 'dash' : name)) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('dial-mode').hidden = name !== 'dash';
  window.scrollTo(0, 0);
  drawCharts();
}

/** แท็บย่อยในแต่ละหน้า ใช้ลูกศรซ้ายขวาบนคีย์บอร์ดได้ */
function openSub(tab) {
  for (const other of tab.parentElement.children) {
    const on = other === tab;
    other.setAttribute('aria-selected', on);
    other.tabIndex = on ? 0 : -1;
    $(other.getAttribute('aria-controls')).hidden = !on;
  }
  tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  drawCharts();
}
document.querySelectorAll('.subtabs').forEach((bar) => {
  const tabs = [...bar.children];
  tabs.forEach((tab, i) => {
    tab.tabIndex = i ? -1 : 0;
    tab.addEventListener('click', () => {
      // แท็บติดขอบบนอยู่: เนื้อหาใหม่ต้องเริ่มจากต้น ไม่ใช่กลางหน้า
      const top = bar.parentElement.getBoundingClientRect().top + scrollY;
      openSub(tab);
      if (scrollY > top) window.scrollTo(0, top);
    });
    tab.addEventListener('keydown', ({ key }) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[key];
      if (!by) return;
      const next = tabs[(i + by + tabs.length) % tabs.length];
      openSub(next);
      next.focus();
    });
  });
});

/** จำตัวเลือกการแสดงผลไว้ และใช้ทันที */
function choice(name, apply) {
  const inputs = [...document.querySelectorAll(`[name="${name}"]`)];
  const saved = inputs.find((input) => input.value === recall(name));
  if (saved) saved.checked = true;
  apply(inputs.find((input) => input.checked).value);
  inputs.forEach((input) => input.addEventListener('change', () => {
    remember(name, input.value);
    apply(input.value);
  }));
}

function setReady(ready) {
  $('scan').hidden = !ready;
  $('survey').hidden = !ready;
  $('scan-need').hidden = ready;
}

function showButtons(connected) {
  $('connect').hidden = connected;
  $('simulate').hidden = connected;
  $('welcome').hidden = connected;
  $('disconnect').hidden = !connected;
  $('retry').hidden = true;
  setReady(false);
}

function showLink(text, state = '') {
  $('device').textContent = text;
  $('link').className = state;
}

// บางเบราว์เซอร์ไม่ให้เก็บค่า ถ้าเก็บไม่ได้ก็ยังใช้งานได้ตามปกติ
function recall(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function remember(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ไม่จำก็ยังใช้ได้ */ }
}

function checkBrowser() {
  if (isSupported()) return step('browser', 'ok', 'รองรับ');
  step('browser', 'bad', 'ไม่รองรับ');
  $('connect').disabled = true;
  message(window.isSecureContext
    ? 'เบราว์เซอร์นี้ต่อ BLE ไม่ได้ บน iPhone ให้เปิดหน้านี้ในแอป Bluefy ส่วนแบบจำลองยังลองได้'
    : 'ต้องเปิดหน้านี้ผ่าน https:// จึงจะใช้ BLE ได้ ส่วนแบบจำลองยังลองได้');
}

async function start(transport) {
  const current = { transport };
  session = current;
  report.start();
  resetHistory();
  useTrip(transport instanceof SimulatorTransport);
  setSensors([]);
  clearValues();
  $('report').hidden = true;
  showButtons(true);
  message('');
  ['ble', 'elm', 'ecu'].forEach((name) => step(name, '', 'รอ'));
  try {
    if (!await openAdapter(current)) return;
    setSensors(['volt']);
    show('volt', await current.elm.readVoltage().catch(() => null));
  } catch (error) {
    log('err', error.message);
    keepReport(transport);
    if (session !== current) return;
    step(current.stage, 'bad', 'ไม่ผ่าน');
    finish(`${error.message} ดูรายละเอียดได้ที่บันทึกการสื่อสารในแท็บเชื่อมต่อ`);
    await transport.disconnect();
    return;
  }
  await connectCar(current);
}

/** ต่ออะแดปเตอร์และตั้งค่าเริ่มต้น ใช้ทั้งต่อครั้งแรกและต่อกลับ คืน false ถ้าผู้ใช้ยกเลิกไปแล้ว */
async function openAdapter(current) {
  const { transport } = current;
  current.ready = false;
  current.stage = 'ble';
  if (transport.connect) {
    step('ble', '', 'กำลังต่อ');
    await transport.connect();
  }
  if (session !== current) {
    transport.disconnect();
    return false;
  }
  step('ble', 'ok', 'ต่อแล้ว');
  showLink(`${transport.name} กำลังต่อกับรถ`);

  current.stage = 'elm';
  step('elm', '', 'กำลังถาม');
  const elm = new Elm327(transport, log);
  current.elm = elm;
  const onClose = transport.onClose;
  transport.onClose = () => {
    onClose();
    if (current.elm === elm) lose(current);
  };
  step('elm', 'ok', (await elm.initAdapter()) || 'ตอบแล้ว');
  if (session !== current) return false;
  if (current.elm !== elm) throw new Error('มีการต่อครั้งใหม่กว่าแล้ว');
  current.ready = true;
  return true;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RECONNECT_TRIES = 40;
const CAR_TRIES = 30;

/** อะแดปเตอร์หลุด: ลองต่อกลับเองโดยไม่ต้องให้ผู้ใช้แตะจอ */
async function lose(current) {
  if (session !== current || !current.ready) return;
  const { transport } = current;
  current.ready = false;
  noteDrive('adapter_lost');
  saveTrip();
  clearValues();
  setReady(false);
  $('retry').hidden = true;
  step('ble', 'bad', 'หลุด');
  step('elm', '', 'รอ');
  step('ecu', '', 'รอ');
  for (let n = 1; n <= RECONNECT_TRIES; n++) {
    transport.cancel?.();
    showLink(`หลุด กำลังต่อกลับ ครั้งที่ ${n}`);
    message('การเชื่อมต่อหลุด กำลังต่อกลับให้เอง ระหว่างนี้ไม่มีการเตือนจากแอป');
    await sleep(Math.min(n, 5) * 1000);
    if (session !== current) return;
    let timer;
    try {
      // บางเบราว์เซอร์รอไม่มีกำหนดถ้าหาอุปกรณ์ไม่เจอ จึงต้องตัดเอง
      const opened = await Promise.race([
        openAdapter(current),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('ต่อกลับนานเกินไป')), 25000); }),
      ]);
      if (!opened) return;
      noteDrive('adapter_back');
      await connectCar(current);
      return;
    } catch (error) {
      log('err', error.message);
      if (session !== current) return;
    } finally {
      clearTimeout(timer);
    }
  }
  finish('ต่อกลับไม่สำเร็จ ตรวจว่าอะแดปเตอร์ยังเสียบแน่น แล้วกดเชื่อมต่ออีกครั้ง');
  transport.disconnect();
}

/** กันจอดับ เบราว์เซอร์จะปลดเองเมื่อสลับแอป จึงต้องขอใหม่ตอนกลับมา */
async function holdScreen(current) {
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (!lock) return;
    current.lock?.release();
    current.lock = lock;
    if (session !== current) lock.release();
  } catch { /* ไม่รองรับก็ยังใช้ได้ */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session?.supported) holdScreen(session);
});

/** everyProtocol = ลองทุกแบบ ไม่ใช่เฉพาะแบบที่เคยต่อได้ */
async function connectCar(current, everyProtocol = false) {
  const { elm, transport } = current;
  const live = () => session === current && current.elm === elm && current.ready;
  clearTimeout(current.retryTimer);
  $('retry').hidden = true;
  message('');
  step('ecu', '', 'กำลังหาโปรโตคอล');
  showLink(`${transport.name} กำลังต่อกับรถ`);
  try {
    // กดลองใหม่เอง = ลองทุกแบบ เผื่อเป็นรถคนละคันกับที่เลือกไว้
    const mode = everyProtocol ? 'auto' : current.supported ? 'last' : $('protocol').value;
    const supported = await elm.connectEcu((text) => {
      if (live()) step('ecu', '', text);
    }, mode, recall('lastProtocol'));
    remember('lastProtocol', elm.protocolName);
    if (!live()) return;
    step('ecu', 'ok', `รองรับ ${supported.size} รายการ`);
    holdScreen(current);
    current.supported = supported;
    current.carTries = 0;
    refreshSound();
    noteDrive('car_connected');
    const simulated = transport instanceof SimulatorTransport;
    useCar(simulated ? 'sim' : carKey(supported), supported, simulated || elm.protocolName === OWN_CAR);
    const paintLink = () => showLink(simulated ? 'ข้อมูลจำลอง ไม่ใช่ค่าจากรถ'
      : current.brand ? `${current.brand} ต่อแล้ว` : `${transport.name} ต่อกับรถแล้ว`, simulated ? 'sim' : 'live');
    paintLink();
    setReady(true);
    if (!$('tab-link').hidden) openTab('dash');
    if (current.brand === undefined && !simulated && elm.protocolName !== OWN_CAR) {
      // ถามครั้งเดียวต่อการเชื่อมต่อ เก็บแค่ยี่ห้อ ไม่เก็บเลขตัวถัง
      const reply = await elm.send('0902', 4000).catch((error) => {
        if (error.code === 'CLOSED') throw error;
        return '';
      });
      if (!live()) return;
      const vin = parseVin(reply);
      current.brand = brandOf(vin);
      if (!current.brand) log('info', `ยี่ห้อ: ${vin ? 'อ่านเลขตัวถังได้ครบ แต่ไม่รู้จักรหัสผู้ผลิต' : /4902/.test(reply.replace(/\s/g, '')) ? 'รถตอบ แต่เลขตัวถังไม่ครบหรือว่าง' : 'รถไม่ส่งเลขตัวถัง'}`);
      if (current.brand) {
        paintLink();
        if (['รถเบนซิน', 'รถคันใหม่'].includes(car.name)) changeCar({ name: current.brand });
      }
    }
    // ความกดอากาศแทบไม่เปลี่ยน อ่านครั้งเดียวพอ
    setBaro(supported.has('33') ? await elm.readPid('33').catch((error) => { if (error.code === 'CLOSED') throw error; return null; }) : null);
    if (!live()) return;
    current.needSurvey = elm.protocolName !== OWN_CAR && !simulated && !surveys()[carKey(supported)];
    step('ecu', '', 'กำลังหาวิธีอ่านที่เร็วที่สุด');
    await elm.tune([...new Set([...FAST, ...slowList(car)])].filter((pid) => supported.has(pid)));
    if (!live()) return;
    step('ecu', 'ok', `รองรับ ${supported.size} รายการ${elm.batch ? ` อ่านครั้งละ ${elm.batch} ค่า` : ''}`);
    report.live();
    await poll(current, supported, live);
  } catch (error) {
    if (!live()) return;
    report.paused();
    log('err', error.message);
    keepReport(transport);
    step('ecu', 'bad', error.message);
    setReady(false);
    clearValues();
    showLink(`${transport.name} รถไม่ตอบ`);
    if (!current.supported) openTab('link');
    const volts = await elm.readVoltage().catch(() => null);
    if (!live()) return;
    if (volts === null && current.supported) {
      lose(current); // อะแดปเตอร์เองก็เงียบ แปลว่าสัญญาณขาดโดยเบราว์เซอร์ไม่แจ้ง
      return;
    }
    show('volt', volts);
    const suffix = volts ? ` (แรงดันแบต ${volts.toFixed(1)} V)` : '';
    $('retry').hidden = false;
    current.carTries = (current.carTries ?? 0) + 1;
    if (current.supported && current.carTries <= CAR_TRIES) {
      if (current.carTries === 1) noteDrive('car_lost');
      message(`รถหยุดตอบ${suffix} กำลังลองต่อใหม่ให้เอง ระหว่างนี้ไม่มีการเตือนจากแอป ถ้าดับเครื่องแล้วกดตัดการเชื่อมต่อได้เลย`);
      current.retryTimer = setTimeout(() => { if (live()) connectCar(current); }, 4000);
    } else {
      message(`อะแดปเตอร์ใช้ได้ แต่รถไม่ตอบ${suffix} ให้สตาร์ตเครื่อง เสียบอะแดปเตอร์ให้แน่น แล้วลองอีกครั้ง`);
    }
  }
}

/** เข็มและแถบไหลตามจังหวะที่ค่ามาจริง ค่ามาถี่ก็ตามทันถี่ */
function setGlide(ms) {
  const root = document.documentElement.style;
  if (ms) root.setProperty('--glide', `${Math.min(0.4, Math.max(0.1, ms / 1000)).toFixed(2)}s`);
  else root.removeProperty('--glide');
}

const MIN_ROUND = 80; // ไม่อ่านถี่เกินที่ตามองทัน จะได้ไม่เปลืองแบตโทรศัพท์
const VOLT_EVERY = 1000; // แรงดันแบตต้องถามแยก จึงไม่ถามทุกรอบ

async function poll(current, supported, live) {
  const { elm } = current;
  const fast = FAST.filter((pid) => supported.has(pid));
  let failures = 0;
  let cycleAt = 0;
  let next = 0;
  let voltAt = -Infinity;
  let doubt = 0; // การถามหลายค่าพลาดบ่อยแค่ไหน
  let glide = 0;
  setGlide(0);

  const trouble = (error) => {
    failures += error.code === 'TIMEOUT' ? 3 : 1; // เงียบสนิทแปลว่าน่าจะหลุด ไม่ต้องรอนาน
    if (failures >= 8) throw error;
  };
  const put = (id, value) => {
    show(id, value);
    if (id === '0D') current.parked = value === 0;
  };
  /** คืน false เมื่อเลิกอ่านแล้ว */
  const readOne = async (id) => {
    let value = null;
    try {
      value = id === 'volt' ? await elm.readVoltage() : await elm.readPid(id);
      if (id !== 'volt') failures = 0;
    } catch (error) {
      if (error.code === 'CLOSED') return false;
      trouble(error);
    }
    if (!live()) return false;
    put(id, value);
    return true;
  };
  const readTogether = async (ids) => {
    try {
      const values = await elm.readBatch(ids);
      failures = 0;
      doubt = Math.max(0, doubt - 0.02);
      if (!live()) return false;
      for (const id of ids) put(id, values.get(id));
      return true;
    } catch (error) {
      if (error.code === 'CLOSED') return false;
      if (++doubt >= 3) {
        elm.batch = 0;
        setGlide(0);
        log('info', 'รถตอบหลายค่าพร้อมกันไม่ครบบ่อย กลับไปอ่านทีละค่า');
      }
      if (error.code === 'TIMEOUT') {
        trouble(error);
        if (!live()) return false;
        ids.forEach((id) => put(id, null));
        return true;
      }
    }
    for (const id of ids) if (!await readOne(id)) return false;
    return true;
  };
  const cycled = () => {
    const now = performance.now();
    if (cycleAt) $('pace').textContent = `ตอนนี้อ่านครบทุกค่าทุก ${((now - cycleAt) / 1000).toFixed(1)} วินาที`;
    cycleAt = now;
  };

  for (let round = 0; live(); round++) {
    if (current.scanning) await current.scanning;
    if (current.needSurvey && current.parked) {
      // รอให้รถจอดก่อน เพราะระหว่างสำรวจหน้าปัดหยุดและไม่มีการเตือน
      current.needSurvey = false;
      await runSurvey(current, supported);
      if (!live()) return;
      report.live();
    }
    // ผู้ใช้เปลี่ยนค่าที่เลือกระหว่างอ่านได้
    const burn = fuelPid(car);
    const slow = slowList(car).filter((id) => id !== burn);
    if (elm.batch) {
      const began = performance.now();
      const rest = slow.filter((id) => id !== 'volt');
      const always = [...fast, ...(burn ? [burn] : [])].slice(0, elm.batch);
      // เหลือที่ว่างเท่าไรก็เติมค่าอื่นหมุนเวียนกันไป
      const room = Math.min(rest.length, elm.batch - always.length);
      if (room > 0) {
        const turn = Array.from({ length: room }, (_, i) => rest[(next + i) % rest.length]);
        next = (next % rest.length) + room;
        always.push(...turn);
        if (next >= rest.length) {
          next -= rest.length;
          cycled();
        }
      }
      if (!await readTogether(always)) return;
      if (room <= 0 && rest.length && !await readOne(rest[next++ % rest.length])) return;
      if (began - voltAt >= VOLT_EVERY) {
        voltAt = began;
        if (!await readOne('volt')) return;
      }
      const took = performance.now() - began;
      if (took < MIN_ROUND) await sleep(MIN_ROUND - took);
      if (elm.batch) {
        const pace = Math.max(took, MIN_ROUND);
        const smooth = glide ? glide + (pace - glide) * 0.2 : pace;
        if (round % 10 === 0) setGlide(smooth * 1.2);
        glide = smooth;
      }
      continue;
    }
    // อ่านทีละค่า: ค่าที่เปลี่ยนเร็วอ่านทุกรอบ ค่าที่ใช้คิดน้ำมันทุก 3 รอบ ที่เหลือสลับกันรอบละหนึ่งค่า
    const turn = burn && round % 3 === 2 ? burn : slow[next++ % slow.length];
    if (turn === slow[0]) cycled();
    for (const id of [...fast, turn]) if (!await readOne(id)) return;
  }
}

// รถที่รู้จักดีแล้ว ไม่ต้องสำรวจเอง แต่กดปุ่มเก็บข้อมูลได้
const OWN_CAR = 'KWP ช้า ECU 13 (9600)';
/** ผลสำรวจของรถแต่ละคัน เก็บไว้ใส่ในไฟล์บันทึกทุกครั้ง แม้จะต่อใหม่ไปแล้ว */
function surveys() {
  try { return JSON.parse(recall('surveys')) ?? {}; } catch { return {}; }
}

async function runSurvey(current, supported) {
  const { elm, transport } = current;
  report.paused();
  const text = await survey(elm, supported, (progress) => {
    if (session === current) message(`เก็บข้อมูลรถ: ${progress} ระหว่างนี้หน้าปัดหยุดและไม่มีการเตือน`);
  });
  const found = `[สำรวจรถ ${new Date().toLocaleString('th-TH')}]\n${text}`;
  current.survey = found;
  if (!(transport instanceof SimulatorTransport)) {
    const { [carKey(supported)]: _, ...rest } = surveys();
    remember('surveys', JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-3), [carKey(supported), found]])));
  }
  keepReport(transport);
  if (session !== current) return;
  const done = 'เก็บข้อมูลรถเสร็จแล้ว ส่งไฟล์ได้ที่แท็บเชื่อมต่อ';
  message(done);
  setTimeout(() => { if ($('message').textContent === done) message(''); }, 8000);
}

function buildReport(transport) {
  const since = new Date(report.started);
  const pad = (n) => String(n).padStart(2, '0');
  const from = `${since.getFullYear()}-${pad(since.getMonth() + 1)}-${pad(since.getDate())} ${pad(since.getHours())}:${pad(since.getMinutes())}:${pad(since.getSeconds())}`;
  const [head, ...rows] = driveFile().text.trim().split('\n');
  const drive = rows.filter((row) => row.slice(0, 19) >= from).slice(-1800);
  return report.toText({
    เวลาเริ่ม: from,
    อะแดปเตอร์: transport?.name ?? '-',
    ยี่ห้อ: session?.brand ?? 'ไม่ทราบ',
    ข้อมูล: transport instanceof SimulatorTransport ? '*** จำลอง ***' : 'จากรถจริง',
    โปรโตคอลที่เลือก: $('protocol').value,
    โปรโตคอลที่ต่อได้: session?.elm?.protocolName ?? '-',
    รุ่นแอป: document.querySelector('script[src*="app.js"]')?.src.split('v=')[1] ?? 'ในเครื่อง',
    เบราว์เซอร์: navigator.userAgent,
  }, drive.length ? [head, ...drive].join('\n') : '', session?.survey ?? (session?.supported && surveys()[carKey(session.supported)]) ?? '');
}

/** เก็บไว้ในเครื่อง ปิดแอปแล้วยังส่งไฟล์ได้ */
function keepReport(transport = session?.transport) {
  if (!transport) return;
  lastReport = buildReport(transport);
  remember('report', lastReport);
  $('report-ready').textContent = `บันทึกล่าสุด ${new Date().toLocaleTimeString('th-TH')} ไม่มีเลขตัวถังอยู่ในไฟล์`;
}

async function scan(current) {
  $('scan').disabled = true;
  $('report').hidden = true;
  let done;
  current.scanning = new Promise((resolve) => { done = resolve; }); // หยุดอ่านค่าสดชั่วคราว
  try {
    const result = await runScan(current.elm, current.supported, (text) => {
      if (session === current) message(text);
    });
    if (session !== current) return;
    renderReport(result);
    message(''); // ผลสแกนที่ขึ้นมาบอกอยู่แล้วว่าเสร็จ
  } catch (error) {
    log('err', error.message);
    if (session === current) message(`สแกนไม่สำเร็จ: ${error.message}`);
  } finally {
    current.scanning = null;
    done();
    $('scan').disabled = false;
  }
}

function renderReport(result) {
  const simulated = session.transport instanceof SimulatorTransport;
  reportText = (simulated ? '*** ข้อมูลจำลอง ***\n' : '') + toText(result);
  const [state, text] = verdict(result);
  $('verdict').className = state;
  $('verdict').textContent = text;
  const panels = { code: [], sensor: [], car: [] };
  const place = { 'โค้ดปัญหา': 'code', 'ความพร้อมระบบไอเสีย': 'code', 'ค่าเซ็นเซอร์': 'sensor' };
  for (const { title, rows } of describe(result)) {
    const heading = document.createElement('h2');
    heading.textContent = title;
    const list = document.createElement('ul');
    list.className = 'rows';
    for (const [name, value, state] of rows) {
      const item = document.createElement('li');
      item.className = state;
      const label = document.createElement('b');
      label.textContent = name;
      const text = document.createElement('span');
      text.textContent = value;
      item.append(label, text);
      list.append(item);
    }
    const group = document.createElement('div');
    group.className = 'group';
    group.append(heading, list);
    panels[place[title] ?? 'car'].push(group);
  }
  for (const [name, groups] of Object.entries(panels)) $(`p-scan-${name}`).replaceChildren(...groups);
  openSub($('t-scan-code'));
  $('report').hidden = false;
}

function finish(text) {
  keepReport();
  session?.lock?.release();
  clearTimeout(session?.retryTimer);
  session = null;
  saveTrip();
  useTrip(false);
  if (carId === 'sim') lastCar();
  clearValues();
  showButtons(false);
  showLink('ยังไม่ได้เชื่อมต่อ');
  message(text);
}

$('connect').addEventListener('click', async () => {
  const transport = new BleTransport(log);
  $('connect').disabled = true;
  try {
    await transport.choose();
  } catch (error) {
    log('err', error.message);
    openTab('link');
    message('ยังไม่ได้เลือกอุปกรณ์ ถ้าไม่เห็นอะแดปเตอร์ในรายการ ให้ปิดแอป OBD อื่นก่อน ถ้ายังไม่เห็น อะแดปเตอร์อาจไม่ใช่แบบ BLE');
    return;
  } finally {
    $('connect').disabled = false;
  }
  start(transport);
});

$('go-connect').addEventListener('click', () => {
  if ($('connect').disabled) openTab('link');
  else $('connect').click();
});
document.querySelectorAll('[data-go]').forEach((button) => {
  button.addEventListener('click', () => openTab(button.dataset.go));
});
$('simulate').addEventListener('click', () => start(new SimulatorTransport()));
$('scan').addEventListener('click', () => scan(session));
$('retry').addEventListener('click', () => connectCar(session, true));
$('survey').addEventListener('click', async () => {
  const current = session;
  if (!current?.supported || current.scanning) return;
  $('survey').disabled = true;
  $('scan').disabled = true;
  let done;
  current.scanning = new Promise((resolve) => { done = resolve; });
  try {
    await runSurvey(current, current.supported);
  } catch (error) {
    log('err', error.message);
    if (session === current) message(`เก็บข้อมูลไม่สำเร็จ: ${error.message}`);
  } finally {
    current.scanning = null;
    done();
    if (session === current && current.ready) report.live();
    $('survey').disabled = false;
    $('scan').disabled = false;
  }
});
$('disconnect').addEventListener('click', () => {
  const { transport } = session;
  noteDrive('stopped');
  finish('ตัดการเชื่อมต่อแล้ว');
  ['ble', 'elm', 'ecu'].forEach((name) => step(name, '', 'รอ'));
  transport.disconnect();
});

$('log').closest('details').addEventListener('toggle', () => {
  $('log').textContent = logLines.join('\n');
});
function copyButton(id, getText) {
  const button = $(id);
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getText());
      button.textContent = 'คัดลอกแล้ว';
    } catch {
      button.textContent = 'คัดลอกไม่ได้ ให้เลือกข้อความเอง';
    }
    setTimeout(() => { button.textContent = label; }, 2000);
  });
}
$('protocol').value = recall('protocol') ?? 'auto';
$('protocol').addEventListener('change', () => remember('protocol', $('protocol').value));
copyButton('copy', () => logLines.join('\n'));
copyButton('copy-report', () => reportText);
copyButton('copy-drive', () => driveFile().text);
$('save-drive').addEventListener('click', () => {
  const { name, text } = driveFile();
  shareFile(name, text, 'text/csv');
});
$('save-report').addEventListener('click', () => {
  keepReport();
  const text = lastReport ?? recall('report');
  if (!text) { message('ยังไม่มีบันทึก ให้ต่อกับรถก่อนหนึ่งครั้ง'); return; }
  const start = text.match(/เวลาเริ่ม: (\S+) (\d+):(\d+)/);
  shareFile(`obd-report-${start ? `${start[1]}-${start[2]}${start[3]}` : 'log'}.txt`, text, 'text/plain');
});

async function shareFile(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return; // ผู้ใช้ปิดหน้าต่างแชร์เอง
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

// กดสองครั้งกันพลาด เพราะล้างแล้วเอาคืนไม่ได้
function pressTwice(id, ask, action) {
  const button = $(id);
  const label = button.textContent;
  let timer = null;
  const disarm = () => {
    clearTimeout(timer);
    timer = null;
    button.textContent = label;
  };
  button.addEventListener('click', () => {
    if (timer) {
      action();
      disarm();
      return;
    }
    button.textContent = ask;
    timer = setTimeout(disarm, 3000);
  });
}
pressTwice('trip-reset', 'กดอีกครั้ง ล้างบันทึกด้วย', resetTrip);
window.addEventListener('pagehide', () => { saveTrip(); keepReport(); });

for (const touch of ['click', 'touchend']) document.addEventListener(touch, unlockSound);
// เสียงถูกหยุดโดยไม่มีใครรู้อันตรายกว่าไม่มีเสียง จึงต้องบอกบนจอ
function paintMuted() {
  const wanted = document.querySelector('[name="sound"]:checked').value === 'on';
  $('muted').hidden = !session || !wanted || soundReady();
}
let heardState = ''; let soundNotes = 0; // จำกัดจำนวนบรรทัด ไม่ให้เบียดข้อผิดพลาดอื่นในบันทึก
watchSound(() => {
  paintMuted();
  const state = soundState();
  if (session && state !== heardState && soundNotes++ < 60) log('info', `เสียงเตือน: ${state}`);
  heardState = state;
});
setInterval(() => { if (session && document.visibilityState === 'visible') checkSound(); }, 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  resumeSound();
  setTimeout(paintMuted, 800);
});
$('try-sound').addEventListener('click', () => {
  unlockSound();
  setTimeout(() => { if (!beep()) message('เบราว์เซอร์นี้เล่นเสียงไม่ได้ ให้ดูคำเตือนบนจอแทน'); }, 200);
});

/* ---------- ตั้งค่าการเตือน ---------- */
let alerts = readAlerts(null);
let car = null; // รถที่กำลังตั้งค่า: คันที่ต่ออยู่ หรือคันล่าสุด
let carId = null;

function cars() {
  try { return JSON.parse(recall('cars')) ?? {}; } catch { return {}; }
}
function oldAlerts() { // เกณฑ์ที่ตั้งไว้ก่อนแอปจะแยกตามรถ เป็นของ Sport Rider
  try { return JSON.parse(recall('alerts')); } catch { return null; }
}

/** ใช้ค่าของรถคันนี้ ถ้าไม่เคยเจอจะสร้างให้ */
function useCar(id, supported, own) {
  carId = id;
  const saved = cars()[id];
  car = calmCharge({ ...newCar(supported, own), ...saved });
  if (!saved) {
    if (own) car.alerts = oldAlerts();
    saveCar();
  }
  if (id !== 'sim') remember('car', id);
  applyCar();
}

function saveCar() {
  const { [carId]: _, ...rest } = cars();
  remember('cars', JSON.stringify({ ...rest, [carId]: car }));
}

/** กลับไปใช้รถจริงคันล่าสุด หลังดูแบบจำลองหรือเพิ่งเปิดแอป */
function lastCar() {
  const id = recall('car');
  const saved = cars()[id];
  car = saved ? { ...newCar(new Set(saved.pids), saved.dial === 6000), ...saved } : null;
  if (car) car = calmCharge(car);
  carId = car ? id : null;
  applyCar();
}

function applyCar() {
  alerts = readAlerts(car ? car.alerts : oldAlerts());
  setAlerts(alerts, dialOf(car, alerts.rpm.limit));
  const pid = car && fuelPid(car);
  setFuel(pid ? { pid, petrol: car.petrol, fuel: car.fuel, factor: car.factor, price: car.price } : null);
  if (car) setSensors([...FAST.filter((p) => car.pids.includes(p)), ...derivedList(car), ...slowList(car)], { boost: car.boost, slot: slotOf(car) });
  document.querySelector('[name="dial"][value="turbo"]')?.parentElement.toggleAttribute('hidden', Boolean(car && !car.boost));
  paintAlerts();
  paintCar();
}

function changeCar(change) {
  car = { ...car, ...change };
  saveCar();
  applyCar();
}

function paintCar() {
  document.querySelectorAll('.car-none').forEach((el) => { el.hidden = Boolean(car); });
  document.querySelectorAll('.car').forEach((el) => { el.hidden = !car; });
  if (!car) return;
  $('car-name').value = car.name;
  $('car-turbo').checked = car.boost;
  $('car-turbo').closest('label').hidden = !car.pids.includes('0B');
  $('car-slot').replaceChildren(...slotChoices(car).map((id) => new Option(id === 'boost' ? 'บูสต์เทอร์โบ' : META[id].name, id)));
  $('car-slot').value = slotOf(car);
  $('fuel').hidden = !fuelPid(car);
  $('fuel-type').closest('label').hidden = fuelPid(car) !== '10';
  $('fuel-type').value = car.fuel;
  $('fuel-price').value = car.price ?? '';
  $('fuel-factor').textContent = car.factor === 1 ? 'ยังไม่ได้เทียบ' : `ตอนนี้คูณ ${car.factor.toFixed(2)}`;
  $('derived').replaceChildren(...derivable(car).map((id) => {
    const item = document.createElement('li');
    item.innerHTML = `<label class="check"><input type="checkbox"><span>${DERIVED[id].name} <small>${DERIVED[id].unit}</small></span></label>`;
    const box = item.querySelector('input');
    box.checked = car.derived.includes(id);
    box.addEventListener('change', () => {
      const rest = car.derived.filter((d) => d !== id);
      const at = derivable(car).indexOf(id);
      changeCar({ derived: box.checked ? [...rest, id] : rest });
      $('derived').querySelectorAll('input')[at]?.focus({ preventScroll: true });
    });
    return item;
  }));
  $('derived').parentElement.hidden = !derivable(car).length;
  const needed = required(car);
  const reading = slowList(car);
  const full = reading.length - 1 >= MAX_PICKS;
  $('picks').replaceChildren(...choices(new Set(car.pids)).map((pid) => {
    const item = document.createElement('li');
    const on = reading.includes(pid);
    const locked = needed.includes(pid);
    item.innerHTML = `<label class="check"><input type="checkbox"><span>${PIDS[pid].name} <small>${PIDS[pid].unit}</small></span></label>`;
    const box = item.querySelector('input');
    box.checked = on;
    box.disabled = locked || (!on && full);
    box.addEventListener('change', () => {
      const picks = car.picks.filter((p) => p !== pid);
      changeCar({ picks: box.checked ? [...picks, pid] : picks });
      [...$('picks').querySelectorAll('input')].find((_, i) => choices(new Set(car.pids))[i] === pid)?.focus({ preventScroll: true });
    });
    return item;
  }));
  $('picks-count').textContent = `${reading.length - 1} จากสูงสุด ${MAX_PICKS}`;
}
$('car-name').addEventListener('change', () => changeCar({ name: $('car-name').value.trim().slice(0, 30) || car.name }));
$('car-turbo').addEventListener('change', () => changeCar({ boost: $('car-turbo').checked }));
$('fuel-type').replaceChildren(...Object.entries(FUELS).map(([id, { name }]) => new Option(name, id)));
$('fuel-type').addEventListener('change', () => changeCar({ fuel: $('fuel-type').value }));
$('fuel-price').addEventListener('change', () => {
  const price = Number($('fuel-price').value);
  changeCar({ price: price > 0 && price < 1000 ? price : null });
});
$('fuel-match').addEventListener('click', () => {
  const actual = Number($('fuel-actual').value);
  const estimated = tripFuel();
  const say = (text) => { $('fuel-said').textContent = text; };
  if (!(actual > 0)) return say('ใส่จำนวนลิตรที่เติมจริงก่อน');
  if (estimated < 3) return say(`ทริปนี้คิดน้ำมันได้ ${estimated.toFixed(1)} ลิตร น้อยเกินไป ให้ใช้อย่างน้อย 3 ลิตรก่อน`);
  const factor = calibrate(car.factor, estimated, actual);
  scaleTripFuel(factor / car.factor);
  changeCar({ factor });
  $('fuel-actual').value = '';
  say(`ปรับแล้ว ทริปนี้เป็น ${tripFuel().toFixed(1)} ลิตร`);
});
$('car-slot').addEventListener('change', () => changeCar({ slot: $('car-slot').value }));

function paintAlerts() {
  for (const item of $('alerts').children) {
    const { key } = item.dataset;
    const { min, max } = ALERTS[key];
    const { on, limit } = alerts[key];
    item.querySelector('[role="switch"]').checked = on;
    item.querySelector('output').textContent = limitText(key, limit);
    const [less, more] = item.querySelectorAll('button');
    less.disabled = limit <= min;
    more.disabled = limit >= max;
  }
}

function changeAlerts(next) {
  alerts = next;
  if (car) {
    car = { ...car, alerts };
    saveCar();
  } else remember('alerts', JSON.stringify(alerts));
  setAlerts(alerts, dialOf(car, alerts.rpm.limit));
  paintAlerts();
}

$('alerts').replaceChildren(...Object.entries(ALERTS).map(([key, { name, hint, unit, below }]) => {
  const item = document.createElement('li');
  item.dataset.key = key;
  item.innerHTML = `<label class="switch"><span><b>${name}</b>${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" role="switch"></label>
    <div class="limit"><span>${below ? 'เตือนเมื่อต่ำกว่า' : 'เตือนเมื่อถึง'}</span>
      <button aria-label="ลดเกณฑ์ ${name}">−</button><span class="now"><output aria-live="polite"></output> <small>${unit}</small></span><button aria-label="เพิ่มเกณฑ์ ${name}">+</button></div>`;
  item.querySelector('input').addEventListener('change', (event) => {
    changeAlerts({ ...alerts, [key]: { ...alerts[key], on: event.target.checked } });
  });
  item.querySelectorAll('button').forEach((button, i) => button.addEventListener('click', () => {
    changeAlerts({ ...alerts, [key]: { ...alerts[key], limit: nudge(key, alerts[key].limit, i ? 1 : -1) } });
  }));
  return item;
}));
pressTwice('alerts-reset', 'กดอีกครั้งเพื่อคืนค่า', () => changeAlerts(readAlerts(car ? newCar(new Set(car.pids), car.dial === 6000).alerts : null)));

initView();
choice('sound', (value) => {
  setSound(value === 'on');
  paintMuted();
});
$('faces').replaceChildren(...gallery());
lastCar();
const dials = [...document.querySelectorAll('[name="dial"]')];
const dialAt = () => dials.findIndex((input) => input.checked);
const stepDial = (by) => {
  const shown = dials.filter((input) => !input.parentElement.hidden || input.checked);
  shown[(shown.findIndex((input) => input.checked) + by + shown.length) % shown.length].click();
  const face = $('face');
  face.classList.remove('slide-next', 'slide-prev');
  void face.offsetWidth; // เริ่มการเลื่อนใหม่ทุกครั้งที่เปลี่ยนแบบ
  face.classList.add(by > 0 ? 'slide-next' : 'slide-prev');
};
// แตะแบบที่เลือกอยู่แล้วก็ต้องกลับไปหน้าปัด จึงฟัง click ไม่ใช่ change
dials.forEach((input) => input.addEventListener('click', () => openTab('dash')));
$('dial-prev').addEventListener('click', () => stepDial(-1));
$('dial-next').addEventListener('click', () => stepDial(1));

// ปัดซ้ายขวาบนหน้าปัดเพื่อเปลี่ยนแบบ
let touch = null;
$('tab-dash').addEventListener('touchstart', ({ touches: [{ clientX, clientY }, second] }) => {
  touch = second ? null : { x: clientX, y: clientY };
}, { passive: true });
$('tab-dash').addEventListener('touchend', ({ changedTouches: [{ clientX, clientY }] }) => {
  if (!touch) return;
  const dx = clientX - touch.x;
  if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(clientY - touch.y)) stepDial(dx < 0 ? 1 : -1);
  touch = null;
});

const paintBar = () => {
  document.querySelector('[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
};
choice('dial', (value) => {
  const page = document.documentElement;
  page.dataset.dial = value;
  page.style.cssText = showFace(value); // แบบใหม่มีสีของตัวเอง แบบเดิมใช้สีที่เลือกไว้
  page.toggleAttribute('data-face', Boolean(page.style.cssText));
  $('dial-name').textContent = dials[dialAt()].parentElement.querySelector('b').textContent;
  $('dial-count').textContent = `${dialAt() + 1}/${dials.length}`;
  paintBar();
  // แบบวงออกแบบมาคู่กับสีส้ม เปลี่ยนให้เฉพาะครั้งแรก หลังจากนั้นตามที่ผู้ใช้เลือก
  if (value === 'ring' && !recall('ringSeen')) {
    remember('ringSeen', '1');
    document.querySelector('[name="theme"][value="orange"]').click();
  }
});
choice('theme', (value) => {
  document.documentElement.dataset.theme = value;
  paintBar();
});
['ble', 'elm', 'ecu'].forEach((name) => step(name, '', 'รอ'));
checkBrowser();
// เข็มกวาดหนึ่งรอบตอนเปิดแอป เหมือนเรือนไมล์รถจริง ยังไม่มีค่าจากรถจึงไม่สับสน
document.documentElement.classList.add('boot');
setTimeout(() => document.documentElement.classList.remove('boot'), 1400);

