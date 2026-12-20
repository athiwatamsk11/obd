import { beep, resumeSound, soundReady, unlockSound, watchSound } from './alarm.js';
import { BleTransport, isSupported } from './ble.js';
import { Elm327 } from './elm327.js';
import { gallery, showFace } from './faces.js';
import { describe, runScan, toText, verdict } from './scan.js';
import { ALERTS, limitText, nudge, readAlerts } from './settings.js';
import { SimulatorTransport } from './simulator.js';
import {
  clearValues, drawCharts, driveFile, initView, noteDrive, resetHistory, resetTrip, saveTrip, setAlerts, setSensors, setSound, show, useTrip,
} from './view.js';

const $ = (id) => document.getElementById(id);
const FAST = ['0C', '0D'];
const SLOW = ['05', '5C', '0B', '0F', '10', '04', '11', '2F', '46'];

let reportText = '';
let session = null; // { transport, elm } ของการเชื่อมต่อปัจจุบัน
const logLines = [];

function log(kind, text) {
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
  row.className = state;
  row.querySelector('span').textContent = text;
}

const message = (text) => { $('message').textContent = text; };

function openTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => { tab.hidden = tab.id !== `tab-${name}`; });
  document.querySelectorAll('nav button').forEach((button) => {
    if (button.dataset.go === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('dial-mode').hidden = name !== 'dash';
  window.scrollTo(0, 0);
  drawCharts();
}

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
    const mode = current.supported && !everyProtocol ? 'last' : $('protocol').value;
    const supported = await elm.connectEcu((text) => {
      if (live()) step('ecu', '', text);
    }, mode, recall('lastProtocol'));
    remember('lastProtocol', elm.protocolName);
    if (!live()) return;
    step('ecu', 'ok', `รองรับ ${supported.size} รายการ`);
    holdScreen(current);
    current.supported = supported;
    current.carTries = 0;
    noteDrive('car_connected');
    setSensors([...[...FAST, ...SLOW].filter((pid) => supported.has(pid)), 'volt']);
    const simulated = transport instanceof SimulatorTransport;
    showLink(simulated ? 'ข้อมูลจำลอง ไม่ใช่ค่าจากรถ' : `${transport.name} ต่อกับรถแล้ว`, simulated ? 'sim' : 'live');
    setReady(true);
    if (!$('tab-link').hidden) openTab('dash');
    await poll(current, supported, live);
  } catch (error) {
    if (!live()) return;
    log('err', error.message);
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

async function poll(current, supported, live) {
  const fast = FAST.filter((pid) => supported.has(pid));
  const slow = [...SLOW.filter((pid) => supported.has(pid)), 'volt'];
  let failures = 0;
  for (let round = 0; live(); round++) {
    if (current.scanning) await current.scanning;
    // ค่าที่เปลี่ยนเร็วอ่านทุกรอบ ที่เหลือสลับกันรอบละหนึ่งค่า
    for (const id of [...fast, slow[round % slow.length]]) {
      let value = null;
      try {
        value = id === 'volt' ? await current.elm.readVoltage() : await current.elm.readPid(id);
        if (id !== 'volt') failures = 0;
      } catch (error) {
        if (error.code === 'CLOSED') return;
        failures += error.code === 'TIMEOUT' ? 3 : 1; // เงียบสนิทแปลว่าน่าจะหลุด ไม่ต้องรอนาน
        if (failures >= 8) throw error;
      }
      if (!live()) return;
      show(id, value);
    }
  }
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
  $('report-body').replaceChildren(...describe(result).flatMap(({ title, rows }) => {
    const heading = document.createElement('h3');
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
    return [heading, list];
  }));
  $('report').hidden = false;
}

function finish(text) {
  session?.lock?.release();
  clearTimeout(session?.retryTimer);
  session = null;
  saveTrip();
  useTrip(false);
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
$('protocol').value = recall('protocol') ?? 'kwp';
$('protocol').addEventListener('change', () => remember('protocol', $('protocol').value));
copyButton('copy', () => logLines.join('\n'));
copyButton('copy-report', () => reportText);
copyButton('copy-drive', () => driveFile().text);
$('save-drive').addEventListener('click', async () => {
  const { name, text } = driveFile();
  const file = new File([text], name, { type: 'text/csv' });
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
});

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
window.addEventListener('pagehide', saveTrip);

document.addEventListener('click', unlockSound);
// เสียงถูกหยุดโดยไม่มีใครรู้อันตรายกว่าไม่มีเสียง จึงต้องบอกบนจอ
function paintMuted() {
  const wanted = document.querySelector('[name="sound"]:checked').value === 'on';
  $('muted').hidden = !session || !wanted || soundReady();
}
watchSound(paintMuted);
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
let alerts;
try { alerts = readAlerts(JSON.parse(recall('alerts'))); } catch { alerts = readAlerts(null); }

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
  remember('alerts', JSON.stringify(alerts));
  setAlerts(alerts);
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
pressTwice('alerts-reset', 'กดอีกครั้งเพื่อคืนค่า', () => changeAlerts(readAlerts(null)));

initView();
setAlerts(alerts);
paintAlerts();
choice('sound', (value) => {
  setSound(value === 'on');
  paintMuted();
});
$('faces').replaceChildren(...gallery());
const dials = [...document.querySelectorAll('[name="dial"]')];
const dialAt = () => dials.findIndex((input) => input.checked);
const stepDial = (by) => dials[(dialAt() + by + dials.length) % dials.length].click();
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

