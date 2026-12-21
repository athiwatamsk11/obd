// ให้เข็มและแถบเคลื่อนที่ลื่น: ค่าจากรถมาเป็นช่วง ๆ ที่นี่เติมทุกเฟรมของจอ
// เร่งและผ่อนความเร็วเหมือนมีน้ำหนัก ไม่กระตุกตอนได้ค่าใหม่ และไม่เลยค่าจริงแล้วเด้งกลับ
const states = new WeakMap(); // el -> { at, to, speed, gap, since, paint }
const moving = new Set();
let last = 0;
const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/** หนึ่งก้าวของการเคลื่อนที่แบบผ่อนเข้าหาเป้า time = เวลาที่ใช้ตามทัน (วินาที) */
export function ease(state, time, dt) {
  const w = 2 / time, x = w * dt;
  const fade = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const off = state.at - state.to;
  const push = (state.speed + w * off) * dt;
  state.speed = (state.speed - w * push) * fade;
  state.at = state.to + (off + push) * fade;
}

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  for (const [el, s] of [...moving].map((el) => [el, states.get(el)])) {
    ease(s, Math.min(0.3, Math.max(0.1, s.gap)), dt);
    if (Math.abs(s.to - s.at) < 0.0003 && Math.abs(s.speed) < 0.002) {
      s.at = s.to;
      s.speed = 0;
      moving.delete(el);
    }
    if (el.isConnected) s.paint(s.at);
    else moving.delete(el);
  }
  if (moving.size) requestAnimationFrame(frame);
}

/** เลื่อน el ไปที่สัดส่วน to (0-1) paint รับสัดส่วนของแต่ละเฟรม ครั้งแรกไปถึงทันที */
export function glide(el, to, paint) {
  const now = performance.now();
  const s = states.get(el);
  if (!s || still?.matches || !el.isConnected) {
    states.set(el, { at: to, to, speed: 0, gap: 0.2, since: now, paint });
    moving.delete(el);
    paint(to);
    return;
  }
  s.gap += (Math.min(0.5, (now - s.since) / 1000) - s.gap) * 0.25;
  Object.assign(s, { to, since: now, paint });
  if (s.at === to && !s.speed) return;
  if (!moving.size) {
    last = now;
    requestAnimationFrame(frame);
  }
  moving.add(el);
}

/** ช่องที่เรียงกัน: ช่องที่ปลายค่อย ๆ สว่าง ไม่ติดดับเป็นจังหวะ filled = จำนวนช่องที่เต็ม */
export function fillCells(cells, filled) {
  cells.forEach((cell, i) => {
    const lit = Math.round(Math.min(1, Math.max(0, filled - i)) * 100);
    if (cell.lit === lit) return;
    cell.lit = lit;
    cell.classList.toggle('on', lit > 0);
    cell.style.setProperty('--lit', `${lit}%`);
  });
}
