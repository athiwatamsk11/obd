// จับเวลาออกตัวจากความเร็วที่รถส่งมา รถส่งมาราวสองครั้งต่อวินาที เวลาจึงคลาดได้ราวครึ่งวินาที
const MAX_GAP = 3000; // ค่าหายนานกว่านี้ไม่เดาเวลาต่อ
const GIVE_UP = 60_000;

export function createSprint(targets = [60, 100]) {
  const goal = targets.at(-1);
  // wait = ต้องจอดนิ่งก่อน, ready = พร้อมออกตัว, run = กำลังจับ, done = ถึงเป้าแล้ว
  const state = { phase: 'wait', elapsed: 0, times: {}, best: null, runs: [] };
  let last = null;
  let started = 0;
  return {
    state,
    read(speed, now) {
      if (speed == null || (last && now - last.now > MAX_GAP)) {
        if (state.phase !== 'done') state.phase = 'wait';
        last = null;
      }
      if (speed == null) return state;
      if (speed === 0) state.phase = 'ready';
      else if (state.phase === 'ready') {
        // รถเริ่มขยับระหว่างค่าศูนย์ครั้งสุดท้ายกับค่านี้ จึงใช้กึ่งกลาง
        started = (last.now + now) / 2;
        Object.assign(state, { phase: 'run', times: {} });
      }
      if (state.phase === 'run') {
        state.elapsed = now - started;
        for (const target of targets) {
          if (state.times[target] !== undefined || speed < target) continue;
          const share = (target - last.speed) / (speed - last.speed);
          state.times[target] = Math.max(0, last.now + share * (now - last.now) - started);
        }
        if (state.times[goal] !== undefined) {
          state.phase = 'done';
          state.elapsed = state.times[goal];
          state.runs = [state.elapsed, ...state.runs].slice(0, 3); // ล่าสุดอยู่หน้า
          state.best = Math.min(state.best ?? Infinity, state.elapsed);
        } else if (state.elapsed > GIVE_UP) state.phase = 'wait';
      }
      last = { speed, now };
      return state;
    },
  };
}
