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

/** เบราว์เซอร์ยอมให้มีเสียงหลังผู้ใช้แตะจอเท่านั้น จึงต้องเรียกจากการแตะ */
export function unlockSound() {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) return;
  if (!context) {
    context = new Audio();
    context.addEventListener('statechange', () => onState(soundReady()));
  }
  resumeSound();
}

let onState = () => {};
/** แจ้งเมื่อเสียงพร้อมหรือถูกระบบหยุดไป เช่น มีสายเข้าหรือสลับแอป */
export const watchSound = (callback) => { onState = callback; };
export const soundReady = () => context?.state === 'running';

/** ลองเปิดเสียงที่ถูกหยุดไปกลับมาเอง บางครั้งระบบจะยอมต่อเมื่อแตะจอ */
export function resumeSound() {
  if (context && !soundReady()) context.resume().catch(() => {});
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
