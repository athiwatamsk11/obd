// บันทึกการขับวินาทีละแถว เก็บเป็นท่อนละ 5 นาทีในเครื่อง ไม่ส่งออกไปไหนเอง
const COLUMNS = { '0C': 'rpm', '0D': 'speed_kmh', '05': 'coolant_c', '0B': 'map_kpa', boost: 'boost_bar', '0F': 'intake_c', volt: 'battery_v' };
const IDS = Object.keys(COLUMNS);
// ค่าที่เพิ่มทีหลัง ต่อท้ายช่องเหตุการณ์ บันทึกเก่าจะได้ไม่เลื่อนช่อง
const EXTRA = { '10': 'maf_gs', lph: 'fuel_lph', kmpl: 'km_per_l' };
const EXTRA_IDS = Object.keys(EXTRA);
const DIGITS = { boost: 2, volt: 1 };
const ROWS = 300;
const MAX_CHUNKS = 120; // ราว 10 ชั่วโมง เกินนี้ทิ้งของเก่าสุด
const SAVE_EVERY = 10; // วินาที

const pad = (n) => String(n).padStart(2, '0');
function localTime(seconds) {
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** store = localStorage หรือ null ถ้าเบราว์เซอร์ไม่ให้เก็บ */
export function createRecorder(store) {
  let from = 0; // เลขท่อนแรกที่ยังเก็บอยู่
  let chunks = [[]];
  let row = null;
  let dirty = false;
  let savedAt = 0;

  function dropOldest() {
    chunks.shift();
    try { store?.removeItem(`drive-${from}`); } catch { /* ลบไม่ได้ก็ข้าม */ }
    from++;
  }

  function push() {
    if (!row) return;
    const { second, values, events } = row;
    row = null;
    if (!events.length && !Object.keys(values).length) return; // ไม่มีค่าอะไรในวินาทีนี้
    if (chunks.at(-1).length >= ROWS) {
      save();
      chunks.push([]);
      if (chunks.length > MAX_CHUNKS) dropOldest();
    }
    // บันทึกกลางวินาทีแล้วมีค่าตามมา ให้รวมเป็นแถวเดิม
    const old = chunks.at(-1).at(-1)?.startsWith(`${second},`) ? chunks.at(-1).pop().split(',') : null;
    const cells = IDS.map((id, i) => (id in values ? values[id].toFixed(DIGITS[id] ?? 0) : old?.[i + 1] ?? ''));
    if (old?.[IDS.length + 1]) events.unshift(old[IDS.length + 1]);
    const extra = EXTRA_IDS.map((id, i) => (id in values ? values[id].toFixed(2) : old?.[IDS.length + 2 + i] ?? ''));
    chunks.at(-1).push([second, ...cells, events.join(' '), ...(extra.some(Boolean) ? extra : [])].join(','));
    dirty = true;
  }

  function at(now) {
    const second = Math.floor(now / 1000);
    if (row && row.second !== second) {
      push();
      if (Math.abs(second - savedAt) >= SAVE_EVERY) {
        savedAt = second;
        save();
      }
    }
    row ??= { second, values: {}, events: [] };
    return row;
  }

  function save() {
    if (!store || !dirty) return;
    for (;;) {
      try {
        store.setItem(`drive-${from + chunks.length - 1}`, chunks.at(-1).join('\n'));
        store.setItem('drive', JSON.stringify({ from, to: from + chunks.length - 1 }));
        dirty = false;
        return;
      } catch {
        if (chunks.length < 2) return; // ที่เก็บเต็มหรือใช้ไม่ได้ ยังมีในหน่วยความจำ
        dropOldest();
      }
    }
  }

  const recorder = {
    add(id, value, now) {
      if (value != null && (id in COLUMNS || id in EXTRA)) at(now).values[id] = value;
    },
    note(event, now) { at(now).events.push(event); },
    save() {
      push();
      save();
    },
    /** อ่านของที่เก็บไว้ เผื่ออีกหน้าหนึ่งเพิ่งบันทึกไป */
    load() {
      recorder.save();
      if (!store || dirty) return;
      try {
        const meta = JSON.parse(store.getItem('drive'));
        const valid = Number.isInteger(meta?.from) && meta.to >= meta.from && meta.to - meta.from < MAX_CHUNKS;
        from = valid ? meta.from : 0;
        chunks = [];
        for (let n = from; valid && n <= meta.to; n++) {
          chunks.push((store.getItem(`drive-${n}`) ?? '').split('\n').filter((line) => /^\d+,/.test(line)));
        }
        if (!chunks.length) chunks = [[]];
      } catch { /* ข้อมูลเสียหรืออ่านไม่ได้ ใช้ที่มีอยู่ต่อ */ }
    },
    clear() {
      row = null;
      dirty = false;
      try {
        chunks.forEach((_, i) => store?.removeItem(`drive-${from + i}`));
        store?.removeItem('drive');
      } catch { /* ไม่มีอะไรให้ลบ */ }
      from = 0;
      chunks = [[]];
    },
    summary() {
      const full = chunks.filter((rows) => rows.length);
      const second = (line) => Number(line?.split(',')[0]);
      return full.length ? {
        seconds: full.reduce((sum, rows) => sum + rows.length, 0),
        first: second(full[0][0]),
        last: second(full.at(-1).at(-1)),
      } : { seconds: 0 };
    },
    toCsv() {
      push();
      const lines = chunks.flat().map((line) => {
        const cut = line.indexOf(',');
        return localTime(Number(line.slice(0, cut))) + line.slice(cut);
      });
      return `${['time', ...Object.values(COLUMNS), 'event', ...Object.values(EXTRA)].join(',')}\n${lines.join('\n')}\n`;
    },
  };
  recorder.load();
  return recorder;
}
