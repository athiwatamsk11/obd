// เสียงเตือน: ต้องเจอค่าผิดปกติสองครั้งติดกันและนานพอ แล้วเตือนซ้ำทุก 20 วินาทีจนกว่าจะปกติ
// กลับมาปกติแล้วเกินใหม่ถือเป็นเรื่องใหม่ ต้องเตือนทันที เว้นแค่กันเสียงรัวตอนค่าแกว่งรอบเกณฑ์
const REPEAT_MS = 20_000;
const AGAIN_MS = 4_000;

/** play คืน false = เสียงไม่ออก จะลองใหม่ในค่าถัดไป, holdMs = ต้องผิดปกติต่อเนื่องนานเท่าไร */
export function createAlarm(play, holdMs = 250) {
  let since = 0;
  let hits = 0;
  let played = -Infinity;
  let sounded = false; // รอบที่ผิดปกติครั้งนี้ดังไปแล้วหรือยัง
  return (bad, now) => {
    hits = bad ? hits + 1 : 0;
    if (hits === 1) since = now;
    if (!bad) sounded = false;
    if (hits < 2 || now - since < holdMs || now - played < (sounded ? REPEAT_MS : AGAIN_MS)) return;
    if (play() === false) return;
    played = now;
    sounded = true;
  };
}

let context = null;
let busyUntil = 0;
let clock = -1; // เวลาของระบบเสียงครั้งที่เช็กล่าสุด
let frozen = false; // บอกว่าเล่นอยู่แต่เวลาไม่เดิน = ไม่มีเสียงออกจริง
let failed = 0; // ปลุกไม่สำเร็จติดกันกี่ครั้ง
let onState = () => {};

function build() {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) return;
  context?.close?.()?.catch?.(() => {});
  context = new Audio();
  const own = context;
  own.addEventListener('statechange', () => { if (own === context) onState(soundReady()); });
  busyUntil = 0;
  clock = -1;
  frozen = false;
  failed = 0;
}

/** เบราว์เซอร์ยอมให้มีเสียงหลังผู้ใช้แตะจอเท่านั้น จึงต้องเรียกจากการแตะ */
export function unlockSound() {
  // ปลุกตัวเดิมหลายครั้งแล้วไม่ฟื้น สร้างใหม่ตอนแตะจอซึ่งเป็นจังหวะที่ระบบยอม
  if (!context || failed >= 3) build();
  resumeSound();
}

/** แจ้งเมื่อเสียงพร้อมหรือถูกระบบหยุดไป เช่น มีสายเข้าหรือสลับแอป */
export const watchSound = (callback) => { onState = callback; };
export const soundReady = () => context?.state === 'running' && !frozen;
/** ใช้ลงบันทึก ไว้ไล่หาสาเหตุเวลาเสียงไม่ดัง */
export const soundState = () => (!context ? 'ยังไม่เปิด' : frozen ? 'ค้าง' : context.state);

/** ลองเปิดเสียงที่ถูกหยุดไปกลับมาเอง บางครั้งระบบจะยอมต่อเมื่อแตะจอ */
export function resumeSound() {
  if (!context || soundReady()) return;
  const wake = () => context.resume().catch(() => {});
  if (frozen) context.suspend().then(wake, wake);
  else wake();
}

/** ปิดแล้วเปิดใหม่หนึ่งครั้ง เหมือนสลับแอปออกแล้วกลับมา ใช้หลังหน้าต่างเลือกบลูทูธซึ่งอาจทำให้เสียงเงียบทั้งที่ระบบบอกว่าพร้อม */
export function refreshSound() {
  if (!context) return;
  const wake = () => context.resume().catch(() => {});
  clock = -1;
  context.suspend().then(wake, wake);
}

/** เรียกทุกวินาทีระหว่างต่อรถ: เสียงหยุดหรือค้างเมื่อไรให้ปลุกเอง ไม่ต้องรอสลับแอป */
export function checkSound() {
  if (!context) return;
  const running = context.state === 'running';
  const now = context.currentTime;
  frozen = running && now === clock;
  clock = running ? now : -1;
  if (soundReady()) failed = 0;
  else {
    failed++;
    resumeSound();
  }
  onState(soundReady());
}

export function beep() {
  if (!soundReady()) {
    resumeSound();
    onState(false);
    return false;
  }
  if (context.currentTime < busyUntil) return true; // กำลังดังอยู่แล้ว
  busyUntil = context.currentTime + 1.5;
  for (let i = 0; i < 3; i++) {
    const start = context.currentTime + 0.05 + i * 0.3;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.type = 'square';
    tone.frequency.value = 1000;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.5, start + 0.01);
    volume.gain.setValueAtTime(0.5, start + 0.18);
    volume.gain.linearRampToValueAtTime(0, start + 0.2);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.22);
  }
  return true;
}
