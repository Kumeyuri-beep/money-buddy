// ตรวจตัวอย่างของ docs/proposals/R35-slip-direction-batch.md (ชื่อทั้งหมดเป็นชื่อสมมติ ไม่ใช่คนจริง)
// รัน: node docs/proposals/R35-slip-direction-batch-check.mjs  · ผลต้องตรงกับตารางในข้อเสนอ (ต้นแบบของ src/app/slipDirection.ts)

const TITLES = ['เด็กชาย', 'เด็กหญิง', 'นางสาว', 'นาง', 'นาย', 'น.ส.', 'นส.', 'ด.ช.', 'ด.ญ.', 'คุณ', 'miss', 'mrs', 'mr', 'ms', 'dr'];

/** ตัดคำนำหน้า จุด และช่องว่างเกิน แล้วแยกเป็นคำ (ตัวพิมพ์เล็ก) */
export function nameWords(raw) {
  let s = raw.toLowerCase().replace(/\./g, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  for (let again = true; again; ) {
    again = false;
    for (const t of TITLES) {
      const tt = t.replace(/\./g, '');
      if (s === tt) return [];
      if (s.startsWith(tt + ' ')) { s = s.slice(tt.length + 1); again = true; break; }
      // "นายสมชาย" ติดกัน: ตัดเฉพาะคำนำหน้าภาษาไทยที่ยาว ≥ 3 ตัวอักษร
      if (/[ก-ฮ]/.test(tt) && tt.length >= 3 && s.startsWith(tt)) { s = s.slice(tt.length).trim(); again = true; break; }
    }
  }
  return s.split(' ').filter(Boolean);
}

/** ชื่อบนสลิป (อาจถูกตัดนามสกุลเหลือตัวอักษรแรก) ตรงกับ "ชื่อของฉัน" หนึ่งรายการไหม · คืน 'exact' | 'masked' | 'first-name' | null */
export function matchOne(slipName, myName) {
  const s = nameWords(slipName);
  const m = nameWords(myName);
  if (s.length === 0 || m.length === 0 || s[0] !== m[0]) return null;
  if (m.length === 1) return 'first-name'; // ผู้ใช้ตั้งใจตั้งแค่ชื่อแรก
  if (s.length < 2) return null; // ชื่อบนสลิปมีแต่ชื่อแรก ยืนยันนามสกุลไม่ได้
  let masked = false;
  for (let i = 1; i < m.length; i += 1) {
    if (i >= s.length) break; // สลิปมีคำน้อยกว่า (ชื่อกลาง) ตรวจเท่าที่มี
    if (s[i] === m[i]) continue;
    if (m[i].startsWith(s[i])) { masked = true; continue; } // ตัวอักษรแรก/ย่อ
    return null;
  }
  return masked ? 'masked' : 'exact';
}

/** ผลที่แรงที่สุดของทุกชื่อที่ผู้ใช้ตั้ง × ทุกรอบ OCR */
export function matchAny(slipNames, myNames) {
  const rank = { exact: 3, masked: 2, 'first-name': 1 };
  let best = null;
  for (const sn of slipNames) for (const mn of myNames) {
    const r = matchOne(sn, mn);
    if (r && (best === null || rank[r] > rank[best])) best = r;
  }
  return best;
}

/**
 * ทิศทางของสลิป
 * ไม่ได้ตั้งชื่อเลย = 'unset' (ทำเหมือนเดิม: ร่างรายจ่าย + คำแนะนำให้ตั้งชื่อ)
 * ผู้โอนและผู้รับอ่านได้ทั้งคู่ จึงตัดสิน: ตรงผู้รับอย่างเดียว = income · ตรงผู้โอนอย่างเดียว = expense
 * ตรงทั้งคู่ = both (เสนอย้ายเงิน ให้ผู้ใช้ยืนยัน) · ไม่ตรงทั้งคู่ หรืออ่านชื่อฝั่งใดไม่ได้ = ask (ผู้ใช้เลือก ไม่เดา)
 */
export function direction({ payers, recipients }, myNames) {
  if (myNames.length === 0) return 'unset';
  if (payers.length === 0 || recipients.length === 0) return 'ask';
  const p = matchAny(payers, myNames) !== null;
  const r = matchAny(recipients, myNames) !== null;
  if (p && r) return 'both';
  if (r) return 'income';
  if (p) return 'expense';
  return 'ask';
}

/** กุญแจตรวจสลิปซ้ำในชุดเดียวกัน (ยอดเป็นสตางค์) */
export function sameSlip(a, b) {
  if (a.ref && b.ref) return a.ref === b.ref;
  if (a.date !== b.date || a.satang !== b.satang) return false;
  if (nameWords(a.counterparty ?? '').join(' ') !== nameWords(b.counterparty ?? '').join(' ')) return false;
  if (a.time && b.time) return a.time === b.time; // เวลาต่างกัน = คนละรายการ (จ่ายร้านเดิมสองครั้งในวันเดียวได้)
  return true; // เวลาไม่ครบ = ถือว่าอาจซ้ำ เตือนให้ผู้ใช้ตัดสิน
}

let failures = 0;
function expect(label, actual, expected) {
  const ok = String(actual) === String(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}: ${actual}${ok ? '' : ` (ควรได้ ${expected})`}`);
}

console.log('--- ก. จับคู่ชื่อ (ชื่อของฉันที่ตั้ง: "สมชาย ใจดี") ---');
const me1 = 'สมชาย ใจดี';
expect('ก1 ตรงทั้งชื่อ', matchOne('นาย สมชาย ใจดี', me1), 'exact');
expect('ก2 ตัดนามสกุลเหลือตัวอักษรแรก', matchOne('นาย สมชาย ใ', me1), 'masked');
expect('ก3 ตัวอักษรแรกของนามสกุลไม่ตรง', matchOne('นาย สมชาย ศ', me1), 'null');
expect('ก4 ชื่อแรกตรงแต่คนละนามสกุล', matchOne('นาย สมชาย รักดี', me1), 'null');
expect('ก5 สลิปมีแต่ชื่อแรก (ผู้ใช้ตั้งชื่อเต็ม) ยืนยันไม่ได้', matchOne('นาย สมชาย', me1), 'null');
expect('ก6 คำนำหน้าติดกับชื่อ', matchOne('นายสมชาย ใจดี', me1), 'exact');
expect('ก7 ชื่อคนละคน', matchOne('นาย สมศักดิ์ ใจดี', me1), 'null');
expect('ก8 ผู้ใช้ตั้งแค่ชื่อแรก ("สมชาย") ตรงทุกนามสกุล (แรงน้อย)', matchOne('นาย สมชาย ศรีสุข', 'สมชาย'), 'first-name');
expect('ก9 ภาษาอังกฤษ ตัวพิมพ์/จุดต่างกัน', matchOne('MR. SOMCHAI J', 'Somchai Jaidee'), 'masked');
expect('ก10 ภาษาอังกฤษคนละภาษากับที่ตั้ง (ไม่แปลงภาษา)', matchOne('MR. SOMCHAI JAIDEE', me1), 'null');
expect('ก11 ตั้งหลายแบบ ตรงแบบใดแบบหนึ่งก็พอ', matchAny(['MR. SOMCHAI JAIDEE'], [me1, 'Somchai Jaidee']), 'exact');
expect('ก12 น.ส. + ตัดนามสกุล', matchOne('น.ส. สมหญิง ร', 'สมหญิง รักดี'), 'masked');
expect('ก13 ชื่อว่างหลังตัดคำนำหน้า', matchOne('นาย', me1), 'null');

console.log('--- ข. ทิศทาง (ชื่อของฉัน = "สมชาย ใจดี" และ "Somchai Jaidee") ---');
const mine = [me1, 'Somchai Jaidee'];
const D = (payers, recipients, names = mine) => direction({ payers, recipients }, names);
expect('ข1 ผู้โอน = ฉัน → รายจ่าย', D(['นาย สมชาย ใ'], ['ร้านกาแฟ ตัวอย่าง']), 'expense');
expect('ข2 ผู้รับ = ฉัน → รายรับ', D(['นาย สมศักดิ์ ม'], ['นาย สมชาย ใ']), 'income');
expect('ข3 ตรงทั้งสองฝั่ง → ย้ายเงินระหว่างบัญชีตัวเอง (ผู้ใช้ยืนยัน)', D(['MR. SOMCHAI J'], ['นาย สมชาย ใ']), 'both');
expect('ข4 ไม่ตรงทั้งคู่ → ผู้ใช้เลือก', D(['นาย สมศักดิ์ ม'], ['ร้านกาแฟ ตัวอย่าง']), 'ask');
expect('ข5 อ่านชื่อผู้โอนไม่ได้ → ผู้ใช้เลือก (ไม่เดา)', D([], ['นาย สมชาย ใ']), 'ask');
expect('ข6 อ่านชื่อผู้รับไม่ได้ → ผู้ใช้เลือก', D(['นาย สมชาย ใ'], []), 'ask');
expect('ข7 ยังไม่ได้ตั้งชื่อของฉัน → ทำเหมือนเดิม (ร่างรายจ่าย + แนะนำให้ตั้งชื่อ)', D(['นาย สมชาย ใ'], ['นาย สมศักดิ์ ม'], []), 'unset');
expect('ข8 สองรอบ OCR: รอบหนึ่งเพี้ยน อีกรอบตรง → ใช้รอบที่ตรง', D(['นาย สมซาย ใ', 'นาย สมชาย ใ'], ['ร้านกาแฟ ตัวอย่าง']), 'expense');
expect('ข9 ชื่อแรกตรงอย่างเดียวฝั่งผู้รับ (ผู้ใช้ตั้งชื่อเต็ม) → ผู้ใช้เลือก', D(['นาย สมศักดิ์ ม'], ['นาย สมชาย']), 'ask');

console.log('--- ค. สลิปซ้ำในชุดเดียวกัน ---');
const base = { date: '2026-12-01', satang: 12500, counterparty: 'ร้านกาแฟ ตัวอย่าง', time: '09:15' };
expect('ค1 เลขอ้างอิงเดียวกัน = ซ้ำ (แม้ยอดอ่านต่าง)', sameSlip({ ...base, ref: 'T0001' }, { ...base, satang: 99, ref: 'T0001' }), true);
expect('ค2 เลขอ้างอิงต่างกัน = ไม่ซ้ำ (แม้ยอด วัน ร้านเท่ากัน)', sameSlip({ ...base, ref: 'T0001' }, { ...base, ref: 'T0002' }), false);
expect('ค3 ไม่มีเลขอ้างอิง ยอด/วัน/ร้าน/เวลาเท่ากัน = ซ้ำ', sameSlip(base, { ...base }), true);
expect('ค4 ยอด/วัน/ร้านเท่ากัน แต่เวลาต่างกัน = ไม่ซ้ำ', sameSlip(base, { ...base, time: '18:40' }), false);
expect('ค5 ยอด/วัน/ร้านเท่ากัน เวลาอ่านไม่ได้ฝั่งหนึ่ง = อาจซ้ำ (เตือน)', sameSlip(base, { ...base, time: undefined }), true);
expect('ค6 ยอดต่างกัน = ไม่ซ้ำ', sameSlip(base, { ...base, satang: 12501 }), false);
expect('ค7 ร้านต่างกัน = ไม่ซ้ำ', sameSlip(base, { ...base, counterparty: 'ร้านข้าว อื่น' }), false);

console.log(failures === 0 ? '\nTESTS_PASSED' : `\nFAILED ${failures}`);
process.exit(failures === 0 ? 0 : 1);
