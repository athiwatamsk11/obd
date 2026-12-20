import { BleTransport, isSupported } from './ble.js';
import { Elm327 } from './elm327.js';
import { describe, runScan, toText, verdict } from './scan.js';
import { SimulatorTransport } from './simulator.js';
import { clearValues, drawCharts, initView, resetHistory, setSensors, show } from './view.js';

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
  setSensors([]);
  clearValues();
  $('report').hidden = true;
  showButtons(true);
  message('');
  ['ble', 'elm', 'ecu'].forEach((name) => step(name, '', 'รอ'));
  let stage = 'ble';
  try {
    if (transport.connect) {
      step('ble', '', 'กำลังต่อ');
      await transport.connect();
    }
    if (session !== current) return transport.disconnect();
    step('ble', 'ok', 'ต่อแล้ว');
    showLink(`${transport.name} กำลังต่อกับรถ`);

    stage = 'elm';
    step('elm', '', 'กำลังถาม');
    const elm = new Elm327(transport, log);
    current.elm = elm;
    const onClose = transport.onClose;
    transport.onClose = () => {
      onClose();
      if (session !== current) return;
      step('ble', 'bad', 'หลุด');
      finish('การเชื่อมต่อหลุด กดเชื่อมต่ออีกครั้งได้');
    };
    step('elm', 'ok', (await elm.initAdapter()) || 'ตอบแล้ว');
    setSensors(['volt']);
    show('volt', await elm.readVoltage());
  } catch (error) {
    log('err', error.message);
    if (session !== current) return;
    step(stage, 'bad', 'ไม่ผ่าน');
    finish(`${error.message} ดูรายละเอียดได้ที่บันทึกการสื่อสารในแท็บเชื่อมต่อ`);
    await transport.disconnect();
    return;
  }
  await connectCar(current);
}

async function connectCar(current) {
  $('retry').hidden = true;
  message('');
  step('ecu', '', 'กำลังหาโปรโตคอล');
  showLink(`${current.transport.name} กำลังต่อกับรถ`);
  try {
    const supported = await current.elm.connectEcu((text) => {
      if (session === current) step('ecu', '', text);
    }, $('protocol').value, recall('lastProtocol'));
    remember('lastProtocol', current.elm.protocolName);
    if (session !== current) return;
    step('ecu', 'ok', `รองรับ ${supported.size} รายการ`);
    navigator.wakeLock?.request('screen').then((lock) => {
      if (session === current) current.lock = lock;
      else lock.release();
    }).catch(() => {});
    current.supported = supported;
    setSensors([...[...FAST, ...SLOW].filter((pid) => supported.has(pid)), 'volt']);
    const simulated = current.transport instanceof SimulatorTransport;
    showLink(simulated ? 'ข้อมูลจำลอง ไม่ใช่ค่าจากรถ' : `${current.transport.name} ต่อกับรถแล้ว`, simulated ? 'sim' : 'live');
    setReady(true);
    if (!$('tab-link').hidden) openTab('dash');
    await poll(current, supported);
  } catch (error) {
    if (session !== current) return;
    log('err', error.message);
    step('ecu', 'bad', error.message);
    setReady(false);
    clearValues();
    showLink(`${current.transport.name} รถไม่ตอบ`);
    openTab('link');
    const volts = await current.elm.readVoltage().catch(() => null);
    if (session !== current) return;
    show('volt', volts);
    message(`อะแดปเตอร์ใช้ได้ แต่รถไม่ตอบ${volts ? ` (แรงดันแบต ${volts.toFixed(1)} V)` : ''} ให้สตาร์ตเครื่อง เสียบอะแดปเตอร์ให้แน่น แล้วลองอีกครั้ง`);
    $('retry').hidden = false;
  }
}

async function poll(current, supported) {
  const fast = FAST.filter((pid) => supported.has(pid));
  const slow = [...SLOW.filter((pid) => supported.has(pid)), 'volt'];
  let failures = 0;
  for (let round = 0; session === current; round++) {
    if (current.scanning) await current.scanning;
    // ค่าที่เปลี่ยนเร็วอ่านทุกรอบ ที่เหลือสลับกันรอบละหนึ่งค่า
    for (const id of [...fast, slow[round % slow.length]]) {
      let value = null;
      try {
        value = id === 'volt' ? await current.elm.readVoltage() : await current.elm.readPid(id);
        if (id !== 'volt') failures = 0;
      } catch (error) {
        if (error.code === 'CLOSED') return;
        if (++failures >= 8) throw error;
      }
      if (session !== current) return;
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
  session = null;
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
$('retry').addEventListener('click', () => connectCar(session));
$('disconnect').addEventListener('click', () => {
  const { transport } = session;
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

initView();
choice('dial', (value) => { document.documentElement.dataset.dial = value; });
choice('theme', (value) => {
  document.documentElement.dataset.theme = value;
  document.querySelector('[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
});
['ble', 'elm', 'ecu'].forEach((name) => step(name, '', 'รอ'));
checkBrowser();

