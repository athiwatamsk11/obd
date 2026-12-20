// สรุปทริป: ระยะทางเป็นค่าประมาณจากความเร็ว ไม่ใช่เลขไมล์ของรถ
const MAX_GAP = 5000; // ค่าหายนานกว่านี้ไม่เดาว่ารถวิ่งเท่าไร
const EMPTY = { km: 0, movingMs: 0, maxSpeed: 0, maxTemp: 0, maxBoost: 0 };
const PEAKS = { '0D': 'maxSpeed', '05': 'maxTemp', boost: 'maxBoost' };

export function createTrip(saved) {
  const data = { ...EMPTY };
  for (const key of Object.keys(EMPTY)) {
    if (Number.isFinite(saved?.[key]) && saved[key] >= 0) data[key] = saved[key];
  }
  let last = null;
  return {
    data,
    /** กม./ชม. เฉลี่ยเฉพาะช่วงที่รถวิ่ง */
    get average() { return data.movingMs ? data.km / (data.movingMs / 3_600_000) : 0; },
    read(id, value, now) {
      if (value != null && PEAKS[id]) data[PEAKS[id]] = Math.max(data[PEAKS[id]], value);
      if (id !== '0D') return;
      if (value != null && last) {
        const ms = now - last.now;
        const speed = (value + last.value) / 2;
        if (speed > 0 && ms > 0 && ms <= MAX_GAP) {
          data.km += (speed * ms) / 3_600_000;
          data.movingMs += ms;
        }
      }
      last = value == null ? null : { value, now };
    },
  };
}
