// เสียงเตือน: ต้องเจอค่าผิดปกติสองครั้งติดกัน แล้วเตือนซ้ำทุก 20 วินาทีจนกว่าจะปกติ
const REPEAT_MS = 20_000;

export function createAlarm(play) {
  let hits = 0;
  let played = -Infinity;
  return (bad, now) => {
    hits = bad ? hits + 1 : 0;
    if (hits < 2 || now - played < REPEAT_MS) return;
    played = now;
    play();
  };
}

let context = null;
let busyUntil = 0;

/** เบราว์เซอร์ยอมให้มีเสียงหลังผู้ใช้แตะจอเท่านั้น จึงต้องเรียกจากการแตะ */
export function unlockSound() {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) return;
  context ??= new Audio();
  if (context.state !== 'running') context.resume().catch(() => {});
}

export function beep() {
  if (context?.state !== 'running') return false;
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
