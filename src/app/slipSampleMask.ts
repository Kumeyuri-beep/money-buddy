/**
 * ปิดบังข้อความที่ OCR อ่านจากสลิป ก่อนส่งให้ผู้พัฒนาใช้เป็นตัวอย่างทดสอบ (เครื่องมือเก็บตัวอย่าง · ฟังก์ชันล้วน)
 * หลักการ: ปลอดภัยไว้ก่อน · "ไม่รู้จัก = ปิด" · คงรูปแบบตัวอักษร (ความยาว เครื่องหมาย บรรทัด) เพื่อให้ทดสอบตัวอ่านสลิปได้
 *  - ตัวเลขทุกตัว → เลขปลอม (ตามตำแหน่ง ไม่เกี่ยวกับค่าจริง) · เครื่องหมาย , . : / - คงเดิม · ปีที่ต่อท้ายชื่อเดือนคงไว้
 *  - คำไทย/อังกฤษที่อยู่ในรายการคำศัพท์สลิป (ป้าย ชื่อธนาคาร เดือน) คงไว้ · นอกนั้น (ชื่อคน/ร้าน) → "ก" / "x"
 */

const THAI_WORDS = [
  'โอนเงิน', 'โอน', 'สำเร็จ', 'เสร็จสมบูรณ์', 'รายการ', 'จำนวนเงิน', 'จำนวน', 'ค่าธรรมเนียม', 'เลขที่อ้างอิง', 'เลขที่รายการ', 'เลขที่', 'อ้างอิง', 'หมายเลข',
  'รหัส', 'ผู้รับเงิน', 'ผู้รับ', 'ผู้โอน', 'ไปยัง', 'ไปที่', 'ถึง', 'จาก', 'ธนาคาร', 'สาขา', 'บัญชี', 'เลขบัญชี', 'วันที่', 'เวลา', 'บาท', 'สตางค์', 'กรุงไทย',
  'กรุงเทพ', 'กรุงศรีอยุธยา', 'กรุงศรี', 'ไทยพาณิชย์', 'กสิกรไทย', 'กสิกร', 'ทหารไทยธนชาต', 'ทหารไทย', 'ธนชาต', 'ออมสิน', 'พร้อมเพย์', 'ชำระเงิน', 'ชำระ', 'บันทึกช่วยจำ',
  'บันทึก', 'ตรวจสอบ', 'สแกน', 'แชร์', 'ดาวน์โหลด', 'ใบรับรอง', 'ข้อความ', 'คงเหลือ', 'ยอดรวม', 'ธ.', 'น.', 'พ.ศ.', 'ค.ศ.',
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
  'นางสาว', 'นาย', 'นาง', 'น.ส.', 'ด.ช.', 'ด.ญ.',
].sort((a, b) => b.length - a.length);

const LATIN_WORDS = new Set([
  'kbank', 'scb', 'ttb', 'bbl', 'ktb', 'bay', 'gsb', 'tmb', 'k', 'plus', 'krungthai', 'next', 'easy', 'make', 'krungsri', 'kma', 'touch', 'bangkok', 'bank', 'baht',
  'to', 'from', 'amount', 'fee', 'ref', 'no', 'transaction', 'transfer', 'date', 'time', 'successful', 'success', 'complete', 'completed', 'promptpay', 'account', 'memo',
  'note', 'mr', 'mrs', 'miss', 'ms', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec', 'am', 'pm', 'thb', 'id', 'number',
]);

const THAI_MARK = /[ัิ-ฺ็-๎]/;
const TITLE_RE = /^(?:นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|miss|ms\.?)$/i;

/** เลขปลอมตามตำแหน่ง (เลขตัวแรกของก้อนไม่เป็น 0 เพื่อคงรูปแบบ เช่น 1,234.50) */
function fakeDigit(i: number, first: boolean): string {
  const d = (i * 7 + 3) % 10;
  return String(first && d === 0 ? 1 : d);
}

function maskDigits(line: string): string {
  // เวลา hh:mm[:ss] → เวลาปลอมรูปแบบเดิม
  let out = line.replace(/\b\d{1,2}([:.])\d{2}(?:([:.])\d{2})?\b/g, (m, s1: string, s2?: string) => `14${s1}23${s2 ? `${s2}05` : ''}`.slice(0, m.length) || m);
  // ปีที่ตามหลังชื่อเดือน (ไทย/อังกฤษ) คงไว้
  const KEEP = '\u0001';
  out = out.replace(/([ก-๙A-Za-z.]\s?)((?:25|20)\d{2})(?!\d)/g, (_m, a: string, y: string) => `${a}${KEEP}${y.split('').join(KEEP)}`);
  let idx = 0;
  let inNumber = false;
  let res = '';
  const chars = [...out];
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i]!;
    if (c === KEEP) {
      res += chars[i + 1] ?? '';
      i += 1;
      continue;
    }
    if (/[0-9๐-๙]/.test(c)) {
      res += fakeDigit(idx, !inNumber);
      idx += 1;
      inNumber = true;
    } else {
      if (!/[,.:/\-]/.test(c)) inNumber = false;
      res += c;
    }
  }
  return res;
}

function maskThaiRun(run: string): string {
  const keep: boolean[] = new Array(run.length).fill(false);
  for (const w of THAI_WORDS) {
    let at = run.indexOf(w);
    while (at !== -1) {
      for (let k = at; k < at + w.length; k += 1) keep[k] = true;
      at = run.indexOf(w, at + w.length);
    }
  }
  let out = '';
  for (let i = 0; i < run.length; i += 1) {
    const c = run[i]!;
    if (keep[i]) out += c;
    else if (THAI_MARK.test(c)) continue;
    else out += 'ก';
  }
  return out;
}

function maskWords(line: string): string {
  // ชื่อที่ตามหลังคำนำหน้า: ปิดทุกคำที่เหลือในบรรทัด (กันชื่อที่บังเอิญตรงคำศัพท์)
  const tokens = line.split(/(\s+)/);
  let afterTitle = false;
  return tokens
    .map((t) => {
      if (/^\s+$/.test(t) || t === '') return t;
      if (afterTitle) return t.replace(/[ก-๙]+/g, (r) => 'ก'.repeat(r.replace(/[ัิ-ฺ็-๎]/g, '').length)).replace(/[A-Za-z]/g, (l) => (l === l.toUpperCase() ? 'X' : 'x'));
      const isTitle = TITLE_RE.test(t.replace(/[^A-Za-zก-๙.]/g, ''));
      const masked = t
        .replace(/[ก-๙.]+/g, (r) => (/[ก-๙]/.test(r) ? maskThaiRun(r) : r))
        .replace(/[A-Za-z]+/g, (w) => (LATIN_WORDS.has(w.toLowerCase()) ? w : [...w].map((l) => (l === l.toUpperCase() ? 'X' : 'x')).join('')));
      if (isTitle) afterTitle = true;
      return masked;
    })
    .join('');
}

/** ปิดบังข้อความ OCR หนึ่งรอบ (ทีละบรรทัด คงจำนวนบรรทัด) */
export function maskSlipText(text: string): string {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => maskWords(maskDigits(line)))
    .join('\n');
}
