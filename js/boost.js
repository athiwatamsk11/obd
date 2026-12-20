// บูสต์ = แรงดันท่อร่วมไอดี - ความดันอากาศ
const STANDARD = 101; // ใช้จนกว่าจะวัดความดันอากาศจริงได้ตอนเครื่องดับ

/** จำความดันอากาศจากค่าท่อไอดีตอนเครื่องดับ แล้วคิดบูสต์เป็น bar */
export function createBoost(saved) {
  let air = saved >= 70 && saved <= 106 ? saved : STANDARD;
  let waiting = null; // รอค่าถัดไปยืนยันว่าเครื่องยังดับ กันจังหวะสตาร์ตที่รอบเครื่องยังเป็นค่าเก่า
  return {
    get air() { return air; },
    read(kpa, rpm) {
      if (kpa == null) return null;
      if (rpm !== 0) waiting = null;
      else {
        if (waiting !== null) air = waiting;
        waiting = kpa >= 70 && kpa <= 106 ? kpa : null;
      }
      return Math.max(0, (kpa - air) / 100);
    },
  };
}
