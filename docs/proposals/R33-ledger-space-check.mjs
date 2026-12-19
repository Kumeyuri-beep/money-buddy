// ตรวจตัวอย่างคำนวณของ docs/proposals/R33-ledger-space.md ด้วย BigInt ล้วน (ข้อมูลสมมติทั้งหมด)
// รัน: node docs/proposals/R33-ledger-space-check.mjs  · ผลที่ได้ต้องตรงกับตารางในข้อเสนอ
const BPS = 10000n;

/** ปัดครึ่งออกจากศูนย์ (R8) ตัวหาร > 0 */
function roundHalfUp(n, d) {
  if (d <= 0n) throw new RangeError('ตัวหารต้องมากกว่า 0');
  const abs = n < 0n ? -n : n;
  const q = (2n * abs + d) / (2n * d);
  return n < 0n ? -q : q;
}
const ratioBps = (num, den) => roundHalfUp(num * BPS, den);
let failures = 0;
function expect(label, actual, expected) {
  const ok = String(actual) === String(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}: ${actual}${ok ? '' : ` (ควรได้ ${expected})`}`);
}

console.log('--- ก. ถึงเป้าออม (R33.1): net เดือน >= เป้า และเป้า > 0 ---');
const reached = (net, goal) => goal > 0n && net >= goal;
const goal = 500000n; // 5,000.00 บาท
expect('ก1 net 4,999.99 ยังไม่ถึง', reached(499999n, goal), false);
expect('ก2 net 5,000.00 พอดี = ถึง', reached(500000n, goal), true);
expect('ก3 ข้ามเส้น: ก่อน 4,999.99 หลัง +0.01 = 5,000.00', reached(499999n, goal) === false && reached(499999n + 1n, goal) === true, true);
expect('ก4 net ติดลบ ไม่ถึง', reached(-100n, goal), false);
expect('ก5 เป้า 0 ไม่ฉลอง แม้ net เป็นบวก', reached(100000n, 0n), false);
expect('ก6 ถึงอยู่แล้วแล้วเพิ่มรายรับอีก = ไม่ใช่การข้ามเส้น', reached(600000n, goal) && !(reached(600000n, goal) === true && reached(500000n, goal) === false), true);

console.log('--- ข. หลุมดำงบ (R33.2): ใช้ไป bps และเกณฑ์ 90% ด้วยจำนวนเต็ม ---');
const budget = 1200000n; // 12,000.00 บาท
const over90 = (used, b) => b > 0n && used * 10n > b * 9n;
const usedBps = (used, b) => ratioBps(used, b);
expect('ข1 ใช้ 10,800.00 = 9000 bps', usedBps(1080000n, budget), 9000);
expect('ข2 ใช้ 10,800.00 พอดี ยังไม่เกิน 90%', over90(1080000n, budget), false);
expect('ข3 ใช้ 10,800.01 โชว์ 9000 bps (90.00%) แต่เกิน 90% จริง', `${usedBps(1080001n, budget)}/${over90(1080001n, budget)}`, '9000/true');
expect('ข4 ใช้ 15,600.00 = 13000 bps (เกินงบ)', usedBps(1560000n, budget), 13000);
// รัศมีดาวเคราะห์น้อย: 68 − 42 × min(bps,10000)/10000 (หน้าตา ใช้ทศนิยมได้) ตรวจด้วย ×10000 เป็นจำนวนเต็มก่อน
const radiusX10000 = (bps) => 68n * BPS - 42n * (bps > BPS ? BPS : bps);
expect('ข5 รัศมีที่ 0% = 68', Number(radiusX10000(0n)) / 10000, 68);
expect('ข6 รัศมีที่ 90% = 30.2', Number(radiusX10000(9000n)) / 10000, 30.2);
expect('ข7 รัศมีที่ 130% ถูกจำกัดที่ 100% = 26', Number(radiusX10000(13000n)) / 10000, 26);
expect('ข8 งบ 0 = ไม่หาร (ไม่แสดงหลุมดำ)', over90(1n, 0n), false);

console.log('--- ค. ยอดสุทธิรายวัน (R33.3): รายรับ − รายจ่าย ของรายการที่แสดงในวันนั้น (THB, ไม่นับโอน) ---');
// วันตัวอย่าง: เงินเดือนเข้า 1,200.00 · จ่าย 350.50 · จ่าย 49.50 · คืนเงิน 10.00 (หักจากรายจ่าย) · โอน 500.00 (ไม่นับ)
const income = 120000n;
const expense = 35050n + 4950n - 1000n;
expect('ค1 net = 1,200.00 − 390.00 = +810.00', income - expense, 81000);
expect('ค2 วันที่มีแต่โอน net = 0 (ไม่ใช่ −0)', 0n - 0n, 0);
expect('ค3 วันที่ใช้จ่ายอย่างเดียว 49.50 = −49.50', 0n - 4950n, -4950);
expect('ค4 คืนเงินมากกว่าจ่าย (จ่าย 5.00 คืน 8.00) รายจ่ายสุทธิ −3.00 net = +3.00', 0n - (500n - 800n), 300);

console.log('--- ง. สัดส่วนหมวดในกลุ่มดาว (R33.4): ratioBps ของยอดสุทธิเฉพาะหมวดที่เป็นบวก ---');
const cats = [
  ['อาหาร', 1n],
  ['เดินทาง', 1n],
  ['ที่พัก', 1n],
];
const base3 = cats.reduce((s, [, a]) => s + a, 0n);
const shares3 = cats.map(([, a]) => ratioBps(a, base3));
expect('ง1 สามหมวดเท่ากัน หมวดละ 3333 bps', shares3.join(','), '3333,3333,3333');
expect('ง2 ผลรวมที่ปัดแล้ว 9999 (ไม่บังคับให้เป็น 10000)', shares3.reduce((s, x) => s + x, 0n), 9999);
expect('ง3 ครึ่งพอดีปัดออกจากศูนย์: 1 ใน 32 = 312.5 → 313', ratioBps(1n, 32n), 313);
// หมวดคืนเงินมากกว่าจ่าย (ยอดสุทธิ −500) ไม่เข้าฐาน
const withRefund = [['อาหาร', 3000n], ['ที่พัก', 7000n], ['กาแฟ', -500n]];
const baseR = withRefund.filter(([, a]) => a > 0n).reduce((s, [, a]) => s + a, 0n);
expect('ง4 ฐานไม่รวมหมวดติดลบ = 10000', baseR, 10000);
expect('ง5 อาหาร 3000/10000 = 3000 bps', ratioBps(3000n, baseR), 3000);
// รวมหมวดเล็กเป็น "อื่นๆ": คิดจากผลรวมสตางค์ แล้วปัดครั้งเดียว ไม่บวก bps ที่ปัดแล้ว
const small = [1n, 1n, 1n]; const baseS = 3n + 29n; // 3 หมวดเล็ก + หมวดใหญ่ 29 สตางค์ รวม 32
const merged = ratioBps(small.reduce((s, x) => s + x, 0n), baseS);
const sumOfRounded = small.reduce((s, x) => s + ratioBps(x, baseS), 0n);
expect('ง6 อื่นๆ (3 จาก 32) = 937.5 → 938 bps', merged, 938);
expect('ง7 ผลรวม bps ที่ปัดแยกทีละหมวดต่างกัน (3×313 = 939) จึงห้ามบวกของที่ปัดแล้ว', sumOfRounded, 939);

console.log(failures === 0 ? '\nTESTS_PASSED' : `\nFAILED ${failures}`);
process.exit(failures === 0 ? 0 : 1);
