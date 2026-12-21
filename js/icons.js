// สัญลักษณ์ของแต่ละค่า วาดรอบจุด 0,0 ในกรอบ 24x22
const from24 = (d) => `<path transform="translate(-12 -12)" d="${d}"/>`;
const ICONS = {
  '0D': from24('M4 18a9 9 0 1 1 16 0M12 14l4-5'), // มาตรวัด
  '0C': from24('M8 5h6M11 5v3M6 8h9l2 3h2v-1h2v8h-2v-2h-2l-2 3H9l-3-3H4M4 10v8M4 13h2V8'), // เครื่องยนต์
  '05': '<path d="M-2 -8v9a4 4 0 1 0 4 0v-9a2 2 0 0 0-4 0zM5 -6h4M5 -2h4M-10 8q2.5-2 5 0M5 8q2.5-2 5 0"/>',
  boost: '<path d="M9 -8h-9a8 8 0 1 0 8 8v-4h1zM0 -3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/>',
  volt: '<path d="M-9-4h18v11h-18zM-6-4v-3h3v3M3-4v-3h3v3M-6 1h4M2 1h4M4-1v4"/>',
  '0F': from24('M3 8h9a2.5 2.5 0 1 0-2.5-2.5M3 12h15a2.5 2.5 0 1 1-2.5 2.5M3 16h7a2.5 2.5 0 1 1-2.5 2.5'), // ลม
  '0B': from24('M12 3v6M9 6.500l3 3 3-3M12 21v-6M9 17.500l3-3 3 3M4 12h16'), // แรงดัน
  '04': from24('M3 20h18M6 20v-5M11 20v-9M16 20V5'), // ภาระ
  ...Object.fromEntries(['kmpl', 'avg', 'lph'].map((id) => [id, from24('M12 3c4 5 6 7.500 6 11a6 6 0 0 1-12 0c0-3.500 2-6 6-11zM9.500 14a2.500 2.500 0 0 0 2.500 2.500')])), // หยดน้ำมัน
  km: from24('M8 3L4 21M16 3l4 18M12 4v3M12 10.500v3M12 17v3'), // ถนน
  drive: from24('M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 11v3l2 2M9.500 3h5M12 3v4'), // จับเวลา
  clock: from24('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3.500 2'),
  s60: from24('M5 21V4h13l-3 4 3 4H5'), // ธง
  best: from24('M12 3l2.700 5.700 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.800z'), // ดาว
};

/** สัญลักษณ์สำหรับวางในข้อความ HTML */
export const icon = (id) => (ICONS[id] ? `<svg class="ico" viewBox="-12 -11 24 22" aria-hidden="true">${ICONS[id]}</svg>` : '');
/** สัญลักษณ์สำหรับวางในภาพ SVG ที่จุด x,y */
export const symbol = (id, x, y, size = 1, attrs = '') => `<g class="sym" transform="translate(${x} ${y}) scale(${size})" ${attrs}>${ICONS[id]}</g>`;
