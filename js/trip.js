// สรุปทริป: ระยะทางเป็นค่าประมาณจากความเร็ว ไม่ใช่เลขไมล์ของรถ
const MAX_GAP = 5000; // ค่าหายนานกว่านี้ไม่เดาว่ารถวิ่งเท่าไร
const EMPTY = { km: 0, movingMs: 0, maxSpeed: 0, maxTemp: 0, maxBoost: 0, fuelL: 0, fuelKm: 0, idleMs: 0, idleL: 0 };
const PEAKS = { '0D': 'maxSpeed', '05': 'maxTemp', boost: 'maxBoost' };

export function createTrip(saved) {
  const data = { ...EMPTY };
  for (const key of Object.keys(EMPTY)) {
    if (Number.isFinite(saved?.[key]) && saved[key] >= 0) data[key] = saved[key];
  }
  let last = null;
  let burn = null; // { lph, now } อัตราใช้น้ำมันล่าสุด
  let rpm = null;
  return {
    data,
    /** กม./ชม. เฉลี่ยเฉพาะช่วงที่รถวิ่ง */
    get average() { return data.movingMs ? data.km / (data.movingMs / 3_600_000) : 0; },
    /** กม./ลิตร เฉลี่ยเฉพาะช่วงที่รู้ว่าใช้น้ำมันเท่าไร รอให้วิ่งพอก่อนตัวเลขจึงมีความหมาย */
    get economy() { return data.fuelL > 0 && data.fuelKm >= 0.3 ? data.fuelKm / data.fuelL : null; },
    /** ปรับน้ำมันที่สะสมไว้ตามที่เติมจริง */
    scaleFuel(ratio) {
      data.fuelL *= ratio;
      data.idleL *= ratio;
    },
    read(id, value, now) {
      if (id === '0C') rpm = value;
      if (id === 'lph') {
        if (value != null && burn && now > burn.now && now - burn.now <= MAX_GAP) {
          const litres = ((value + burn.lph) / 2) * ((now - burn.now) / 3_600_000);
          data.fuelL += litres;
          if (last?.value === 0) data.idleL += litres;
        }
        burn = value == null ? null : { lph: value, now };
      }
      if (value != null && PEAKS[id]) data[PEAKS[id]] = Math.max(data[PEAKS[id]], value);
      if (id !== '0D') return;
      if (value != null && last) {
        const ms = now - last.now;
        const speed = (value + last.value) / 2;
        if (value === 0 && last.value === 0 && rpm > 300 && ms > 0 && ms <= MAX_GAP) data.idleMs += ms;
        if (speed > 0 && ms > 0 && ms <= MAX_GAP) {
          if (burn && now - burn.now <= MAX_GAP) data.fuelKm += (speed * ms) / 3_600_000;
          data.km += (speed * ms) / 3_600_000;
          data.movingMs += ms;
        }
      }
      last = value == null ? null : { value, now };
    },
  };
}
