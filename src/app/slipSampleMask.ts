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
const THAI_WORD_SET = new Set(THAI_WORDS);
const TITLE_START = /^(?:นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|miss|ms\.?)/i;
/** ป้ายผู้รับ/ผู้โอน: ทุกคำที่ตามหลังในบรรทัดเดียวกันถือเป็นชื่อ → ปิดหมด */
const PARTY_LABEL = /^(?:ไปยัง|ไปที่|ถึง|จาก|ผู้รับเงิน|ผู้รับ|ผู้โอน|to|from)$/i;
const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** ปีคงไว้เฉพาะเมื่อมาหลัง "ชื่อเดือนจริง" + ช่องว่าง (ไม่ใช่ตัวอักษรอะไรก็ได้ กันเลขบัญชีท้าย 4 หลักที่ขึ้นต้น 20/25 หลุด) */
const YEAR_AFTER_MONTH = new RegExp(`((?:^|[^A-Za-zก-๙.])(?:${MONTHS.map(esc).join('|')})\\s+)((?:25|20)\\d{2})(?![\\d])`, 'gi');

/** เลขปลอมตามตำแหน่ง (เลขตัวแรกของก้อนไม่เป็น 0 เพื่อคงรูปแบบ เช่น 1,234.50) */
function fakeDigit(i: number, first: boolean): string {
  const d = (i * 7 + 3) % 10;
  return String(first && d === 0 ? 1 : d);
}

function maskDigits(line: string): string {
  // เวลา hh:mm[:ss] → เวลาปลอมรูปแบบเดิม
  let out = line.replace(/\b\d{1,2}([:.])\d{2}(?:([:.])\d{2})?\b/g, (_m, s1: string, s2?: string) => `14${s1}23${s2 ? `${s2}05` : ''}`);
  const KEEP = '\u0001';
  out = out.replace(YEAR_AFTER_MONTH, (_m, a: string, y: string) => `${a}${[...y].map((d) => KEEP + d).join('')}`);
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
    if (/\p{Nd}/u.test(c)) {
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

/** ก้อนไทยทั้งก้อนต้องแตกเป็นคำศัพท์สลิปได้ครบ จึงคงไว้ · ไม่เช่นนั้นปิดทั้งก้อน (กันชื่อที่มีคำศัพท์ซ่อนอยู่) */
function composable(run: string): boolean {
  const ok: boolean[] = new Array(run.length + 1).fill(false);
  ok[0] = true;
  for (let i = 1; i <= run.length; i += 1) {
    for (const w of THAI_WORDS) {
      if (w.length <= i && ok[i - w.length] && run.slice(i - w.length, i) === w) {
        ok[i] = true;
        break;
      }
    }
  }
  return ok[run.length]!;
}

function blank(t: string): string {
  return [...t]
    .map((c) => {
      if (THAI_MARK.test(c)) return '';
      if (/[ก-๙]/.test(c)) return 'ก';
      if (/[A-Z]/.test(c)) return 'X';
      if (/[a-z]/.test(c)) return 'x';
      if (/\p{L}/u.test(c)) return '?'; // ตัวอักษรนอกไทย/อังกฤษ: ไม่รู้จัก = ปิด
      return c;
    })
    .join('');
}

function maskToken(t: string): string {
  return t.replace(/[ก-๙.]+|[A-Za-z]+|\p{L}+/gu, (r) => {
    if (/^[ก-๙.]+$/.test(r)) {
      if (!/[ก-๙]/.test(r)) return r; // จุดล้วน
      return THAI_WORD_SET.has(r) || composable(r) ? r : blank(r);
    }
    if (/^[A-Za-z]+$/.test(r)) return LATIN_WORDS.has(r.toLowerCase()) ? r : blank(r);
    return blank(r);
  });
}

function maskWords(line: string): string {
  let hideRest = false;
  return line
    .split(/(\s+)/)
    .map((t) => {
      if (/^\s+$/.test(t) || t === '') return t;
      if (hideRest) return blank(t);
      const bare = t.replace(/[:：]+$/, '');
      if (PARTY_LABEL.test(bare)) {
        hideRest = true;
        return maskToken(t);
      }
      // ป้ายผู้รับ/ผู้โอนที่ติดกับชื่อหรือโคลอน ("ผู้รับ:สมชาย", "ถึงสมชาย"): คงป้าย ปิดที่เหลือทั้งบรรทัด
      const glued = /^(ผู้รับเงิน|ผู้รับ|ผู้โอน|ไปยัง|ไปที่|ถึง|จาก|to|from)(.+)$/i.exec(t);
      if (glued && !THAI_WORD_SET.has(t) && !composable(t)) {
        hideRest = true;
        return glued[1] + blank(glued[2]!);
      }
      // คำนำหน้า (แยกคำหรือติดชื่อ): คงคำนำหน้า ปิดส่วนที่เหลือของคำและคำถัดไปทั้งบรรทัด
      const title = TITLE_START.exec(t.replace(/[^A-Za-zก-๙.]/g, ''));
      if (title) {
        hideRest = true;
        const at = t.toLowerCase().indexOf(title[0].toLowerCase());
        return at === 0 ? t.slice(0, title[0].length) + blank(t.slice(title[0].length)) : blank(t);
      }
      const m = maskToken(t);
      if (m !== t) hideRest = true; // เจอคำที่ไม่รู้จัก (น่าจะเป็นชื่อ) → ปิดทุกคำที่ตามมาในบรรทัด
      return m;
    })
    .join('');
}

/** ปิดบังข้อความ OCR หนึ่งรอบ (ทีละบรรทัด คงจำนวนบรรทัด) */
export function maskSlipText(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/(?![\n\t])\p{Cc}/gu, "")
    .split('\n')
    .map((line) => maskWords(maskDigits(line)))
    .join('\n');
}
