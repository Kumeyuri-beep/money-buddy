// ตรวจตัวอย่างของ docs/proposals/R34-voice-amount.md ด้วย BigInt ล้วน (ข้อมูลสมมติทั้งหมด ไม่ใช้เลขทศนิยมของคอมพิวเตอร์)
// รัน: node docs/proposals/R34-voice-amount-check.mjs  · ผลต้องตรงกับตารางในข้อเสนอ (สคริปต์นี้คือต้นแบบของ src/domain/money/spokenAmount.ts)
//
// ผลลัพธ์ของ parseSpoken: { kind: 'ok', satang } | { kind: 'ambiguous' | 'invalid' | 'range' | 'none' | 'multiple' }
const MAX_SATANG = 10_000_000n * 100n; // เพดานเดียวกับสลิป (SLIP_MAX_SATANG)
const MULT = { สิบ: 10n, ร้อย: 100n, พัน: 1000n, หมื่น: 10_000n, แสน: 100_000n, ล้าน: 1_000_000n };
const DIGIT = { ศูนย์: 0n, หนึ่ง: 1n, สอง: 2n, สาม: 3n, สี่: 4n, ห้า: 5n, หก: 6n, เจ็ด: 7n, แปด: 8n, เก้า: 9n };
const WORDS = ['กับอีก', 'ศูนย์', 'หนึ่ง', 'สตางค์', 'สตางค', 'เอ็ด', 'นึง', 'สอง', 'สาม', 'ห้า', 'เจ็ด', 'แปด', 'เก้า', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน', 'บาท', 'ครึ่ง', 'จุด', 'กับ', 'อีก', 'ยี่', 'สี่', 'หก'].sort((a, b) => b.length - a.length);
const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
const toArabic = (s) => s.replace(/[๐-๙]/g, (c) => String(THAI_DIGITS.indexOf(c)));
const NUM_RE = /^฿?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/; // ทศนิยมไม่เกิน 2 ตำแหน่ง · จุลภาคต้องถูกตำแหน่ง

/** ตัวเลขอารบิกเป็นสตางค์ (BigInt) */
function numSatang(m) {
  const baht = BigInt(m[1].replace(/,/g, ''));
  const frac = BigInt((m[2] ?? '').padEnd(2, '0') || '0');
  return baht * 100n + frac;
}

/** แยกโทเคนหนึ่งตัว (ไม่มีช่องว่าง) เป็นลำดับคำศัพท์/ตัวเลข · ไม่ใช่ตัวเลขล้วน = null */
function scan(token) {
  const out = [];
  let rest = toArabic(token);
  while (rest.length > 0) {
    const n = NUM_RE.exec(rest);
    if (n) {
      out.push({ t: 'NUM', v: numSatang(n) });
      rest = rest.slice(n[0].length);
      continue;
    }
    if (rest[0] === '฿') { rest = rest.slice(1); continue; }
    const w = WORDS.find((x) => rest.startsWith(x));
    if (!w) return null;
    out.push({ t: w === 'สตางค' ? 'สตางค์' : w });
    rest = rest.slice(w.length);
  }
  return out;
}

const isNumeric = (x) => x.t === 'NUM' || x.t === 'ครึ่ง' || x.t in DIGIT || x.t in MULT || x.t === 'เอ็ด' || x.t === 'นึง' || x.t === 'ยี่';
const AMBIG = { kind: 'ambiguous' };
const INVALID = { kind: 'invalid' };

/** นิพจน์จำนวนเต็มบาทที่พูด (ไม่มี บาท/สตางค์/จุด) เป็นสตางค์ · คืน { v, low } (low = หลักต่ำสุดที่ใช้ เป็นสตางค์) */
function parseInt_(tk) {
  if (tk.length === 0) return INVALID;
  if (tk.length === 1 && tk[0].t === 'ศูนย์') return { v: 0n, low: 100n };
  if (tk.length === 1 && tk[0].t === 'NUM') return { v: tk[0].v, low: 1n };
  if (tk.some((x) => x.t === 'NUM') && !tk.every((x, i) => x.t !== 'NUM' || (tk[i + 1] && tk[i + 1].t in MULT))) return AMBIG; // ตัวเลขอารบิกปนคำ ยอมเฉพาะ "ตัวเลข + หน่วย"
  // ล้าน: แยกส่วนหน้า (จำนวนล้าน) กับส่วนหลัง
  const mi = tk.findIndex((x) => x.t === 'ล้าน');
  if (mi >= 0) {
    if (tk.slice(mi + 1).some((x) => x.t === 'ล้าน')) return INVALID;
    const left = mi === 0 ? { v: 100n, low: 100n } : withEd(tk.slice(0, mi));
    if (!('v' in left) || left.v < 100n || left.v > 99_900n) return INVALID; // 1-999 ล้าน
    const rest = tk.slice(mi + 1);
    const base = left.v * 1_000_000n;
    if (rest.length === 0) return { v: base, low: 100_000_000n };
    const r = loop(rest, 1_000_000n);
    if (!('v' in r)) return r;
    return { v: base + r.v, low: r.low };
  }
  return loop(tk, Infinity);
}

/** ตัวคูณนำหน้าที่ไม่มีจำนวนกำกับนับเป็น 1 · ตัวเลขต้องเรียงจากหลักใหญ่ไปเล็ก */
function loop(tk, startLast) {
  let total = 0n;
  let last = startLast === Infinity ? null : startLast; // ตัวคูณล่าสุด (BigInt) หรือ null
  let low = 0n;
  let i = 0;
  // ตัวคูณนำหน้าเดี่ยวๆ "ร้อยนึง" = 100
  if (tk.length === 2 && tk[0].t in MULT && tk[1].t === 'นึง') return tk[0].t === 'สิบ' ? AMBIG : { v: MULT[tk[0].t] * 100n, low: MULT[tk[0].t] * 100n };
  while (i < tk.length) {
    const x = tk[i];
    let count = null; // สตางค์
    let isY = false;
    if (x.t in DIGIT && x.t !== 'ศูนย์') count = DIGIT[x.t] * 100n;
    else if (x.t === 'ยี่') { count = 200n; isY = true; }
    else if (x.t === 'NUM') count = x.v;
    else if (x.t in MULT) count = 100n; // ตัวคูณไม่มีจำนวนกำกับ (นำหน้าเท่านั้น)
    else return INVALID; // ศูนย์ เอ็ด นึง ที่ตำแหน่งนี้ ไม่รับ
    const bare = x.t in MULT;
    const next = bare ? x : tk[i + 1];
    if (next && next.t in MULT) {
      const M = MULT[next.t];
      if (bare && i !== 0) return INVALID; // ตัวคูณซ้อนกันโดยไม่มีจำนวน (เช่น ห้าร้อยพัน) ไม่รับ
      if (last !== null && M >= last) return INVALID; // ต้องเรียงจากใหญ่ไปเล็ก
      total += count * M;
      last = M;
      low = M * 100n;
      i += bare ? 1 : 2;
      continue;
    }
    if (isY) return INVALID; // ยี่ ต้องตามด้วย สิบ
    // ตัวเลขโดดๆ ต้องเป็นโทเคนสุดท้าย
    if (i !== tk.length - 1 || x.t === 'NUM') {
      if (x.t === 'NUM' && last === null && tk.length === 1) return { v: x.v, low: 1n };
      return x.t === 'NUM' ? AMBIG : INVALID;
    }
    if (last === null) return { v: count, low: 100n }; // หลักหน่วยล้วน
    if (last === 10n) { total += count; low = 100n; break; } // สิบห้า ยี่สิบห้า
    if (last === 100n) return AMBIG; // ร้อยห้า = 105 หรือ 150
    if (x.t === 'หนึ่ง') return AMBIG; // พันหนึ่ง = 1,001 หรือ 1,100
    total += (count * last) / 10n; // พันห้า = 1,500 · สองหมื่นสาม = 23,000
    low = last * 10n;
    break;
  }
  return { v: total, low };
}

/** เอ็ด: หลักหน่วย 1 ต่อท้ายสิบ/ร้อย/พัน... */
function withEd(tk) {
  if (tk.length > 0 && tk[tk.length - 1].t === 'เอ็ด') {
    const body = tk.slice(0, -1);
    if (body.length === 0 || !(body[body.length - 1].t in MULT)) return INVALID;
    const r = loop(body, Infinity);
    if (!('v' in r)) return r;
    return { v: r.v + 100n, low: 100n };
  }
  // "ครึ่ง" ต่อท้ายตัวคูณ ≥ ร้อย = เพิ่มครึ่งหนึ่งของตัวคูณ (พันครึ่ง = 1,500)
  if (tk.length > 0 && tk[tk.length - 1].t === 'ครึ่ง') {
    const body = tk.slice(0, -1);
    const lm = body[body.length - 1];
    if (!lm || !(lm.t in MULT) || MULT[lm.t] < 100n) return AMBIG;
    const r = parseInt_(body);
    if (!('v' in r)) return r;
    return { v: r.v + (MULT[lm.t] * 100n) / 2n, low: r.low / 2n };
  }
  return parseInt_(tk);
}

/** รวมส่วนที่เชื่อมด้วย กับ / กับอีก / อีก: ส่วนถัดไปต้องน้อยกว่าหลักต่ำสุดของส่วนก่อน */
function parseExpr(tk) {
  const parts = [[]];
  for (const x of tk) {
    if (x.t === 'กับ' || x.t === 'อีก' || x.t === 'กับอีก') {
      if (parts[parts.length - 1].length === 0 && x.t !== 'อีก') return INVALID;
      if (parts[parts.length - 1].length > 0) parts.push([]);
    } else parts[parts.length - 1].push(x);
  }
  if (parts.some((p) => p.length === 0)) return INVALID;
  let total = 0n;
  let low = null;
  for (const p of parts) {
    const r = withEd(p);
    if (!('v' in r)) return r;
    if (low !== null && r.v >= low) return INVALID; // ซ้อนทับกัน (สองร้อยกับสามร้อย)
    total += r.v;
    low = r.low;
  }
  return { v: total, low };
}

/** หนึ่งวลีตัวเลข (ลำดับโทเคน) เป็นสตางค์ */
export function parsePhrase(tk) {
  const bi = tk.findIndex((x) => x.t === 'บาท');
  const si = tk.findIndex((x) => x.t === 'สตางค์');
  if (tk.filter((x) => x.t === 'บาท').length > 1 || tk.filter((x) => x.t === 'สตางค์').length > 1) return INVALID;
  if (si >= 0 && si !== tk.length - 1) return INVALID;
  if (bi >= 0 && tk.length === 1) return AMBIG;
  let total = 0n;
  if (bi < 0 && si < 0) {
    // อาจมี จุด (ทศนิยมพูด)
    const ji = tk.findIndex((x) => x.t === 'จุด');
    if (ji >= 0) {
      const intPart = tk.slice(0, ji);
      const dec = tk.slice(ji + 1);
      if (intPart.length === 0 || dec.length < 1 || dec.length > 2 || !dec.every((x) => x.t in DIGIT)) return INVALID;
      if (intPart.some((x) => x.t === 'NUM')) return AMBIG;
      const r = parseExpr(intPart);
      if (!('v' in r)) return r;
      const frac = dec.length === 1 ? DIGIT[dec[0].t] * 10n : DIGIT[dec[0].t] * 10n + DIGIT[dec[1].t];
      total = r.v + frac;
    } else {
      const r = parseExpr(tk);
      if (!('v' in r)) return r;
      total = r.v;
    }
  } else if (bi < 0 && si >= 0) {
    // สตางค์ล้วน
    const r = parseExpr(tk.slice(0, si));
    if (!('v' in r)) return r;
    total = r.v / 100n; // เลขในช่องนี้นับเป็นสตางค์ ไม่ใช่บาท
    if (r.v % 100n !== 0n || total < 1n || total > 99n) return INVALID;
  } else {
    // [ส่วนบาท] บาท [ส่วนหลังบาท]
    const before = tk.slice(0, bi);
    let after = tk.slice(bi + 1);
    let satangPart = 0n;
    if (before.length === 0) return INVALID; // "บาทครึ่ง" ลอยๆ ไม่มีจำนวนบาทนำหน้า
    let baht;
    if (before.length === 1 && before[0].t === 'ครึ่ง') baht = { v: 50n }; // "ครึ่งบาท" = 0.50 บาท
    else baht = parseExpr(before);
    if (!('v' in baht)) return baht;
    if (after.length > 0) {
      if (after.length === 1 && after[0].t === 'ครึ่ง') satangPart = 50n;
      else {
        const hasS = after[after.length - 1].t === 'สตางค์';
        if (hasS) after = after.slice(0, -1);
        const q = parseExpr(after);
        if (!('v' in q)) return q;
        if (q.v % 100n !== 0n) return INVALID;
        satangPart = q.v / 100n;
        if (satangPart < 1n || satangPart > 99n) return hasS ? INVALID : AMBIG; // หลังบาทเกิน 99 กำกวม
      }
    }
    total = baht.v + satangPart;
  }
  if (total <= 0n) return INVALID;
  if (total > MAX_SATANG) return { kind: 'range' };
  return { kind: 'ok', satang: total };
}

/** ทั้งประโยค: ต้องมีวลีตัวเลขวลีเดียวพอดี · วลี = โทเคนติดกันที่เป็นตัวเลข/หน่วย/คำเชื่อมล้วน (คั่นด้วยช่องว่าง) */
export function parseSpoken(utterance) {
  const raw = utterance.trim().split(/\s+/).filter(Boolean);
  const runs = [];
  let cur = null;
  for (const w of raw) {
    const tk = scan(w);
    const numeric = tk !== null && tk.length > 0;
    if (numeric) {
      if (!cur) { cur = []; runs.push(cur); }
      cur.push(...tk);
    } else cur = null;
  }
  const real = runs
    .map((r) => {
      // ตัดคำเชื่อม/ครึ่ง/จุด/บาทที่ติดขอบหัวท้ายที่ไม่มีตัวเลขรองรับ ออกจากการตัดสินว่าเป็นวลีตัวเลข
      while (r.length > 0 && (r[0].t === 'กับ' || r[0].t === 'กับอีก' || r[0].t === 'อีก')) r = r.slice(1);
      while (r.length > 0 && (r[r.length - 1].t === 'กับ' || r[r.length - 1].t === 'กับอีก' || r[r.length - 1].t === 'อีก')) r = r.slice(0, -1);
      return r;
    })
    .filter((r) => r.some(isNumeric));
  if (real.length === 0) return { kind: 'none' };
  if (real.length > 1) return { kind: 'multiple' };
  return parsePhrase(real[0]);
}

// ---------------- ตัวอย่าง ----------------
let failures = 0;
function expect(label, input, want) {
  const got = parseSpoken(input);
  const text = got.kind === 'ok' ? `ok ${got.satang}` : got.kind;
  const ok = text === want;
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label} | "${input}" → ${text}${ok ? '' : ` (ควรได้ ${want})`}`);
}

console.log('--- ก. ตัวอย่างที่เจ้าของระบุ ---');
expect('ก1', 'หกสิบห้า', 'ok 6500');
expect('ก2', 'สองร้อยห้าสิบบาทห้าสิบสตางค์', 'ok 25050');
expect('ก3', 'พันห้า', 'ok 150000');
expect('ก4', 'สองหมื่นสาม', 'ok 2300000');
expect('ก5', 'ร้อยนึง', 'ok 10000');
expect('ก6', 'ครึ่ง', 'ambiguous');
expect('ก7', 'หนึ่งพันกับอีกห้าสิบ', 'ok 105000');
expect('ก8', 'กาแฟ หกสิบห้า บาท', 'ok 6500');

console.log('--- ข. หลักพื้นฐาน ---');
expect('ข1', 'สิบ', 'ok 1000');
expect('ข2', 'สิบห้า', 'ok 1500');
expect('ข3', 'ยี่สิบ', 'ok 2000');
expect('ข4', 'ยี่สิบเอ็ด', 'ok 2100');
expect('ข5', 'สิบเอ็ด', 'ok 1100');
expect('ข6', 'ร้อยเอ็ด', 'ok 10100');
expect('ข7', 'ร้อยห้าสิบ', 'ok 15000');
expect('ข8', 'สองร้อยห้าสิบ', 'ok 25000');
expect('ข9', 'สองพันห้าร้อย', 'ok 250000');
expect('ข10', 'หนึ่งหมื่นสองพัน', 'ok 1200000');
expect('ข11', 'สามหมื่นห้า', 'ok 3500000');
expect('ข12', 'สองแสนห้า', 'ok 25000000');
expect('ข13', 'สองล้านห้าแสน', 'ok 250000000');
expect('ข14', 'สิบล้าน', 'ok 1000000000');
expect('ข15', 'พันนึง', 'ok 100000');
expect('ข16', 'พันครึ่ง', 'ok 150000');
expect('ข17', 'สองพันครึ่ง', 'ok 250000');
expect('ข18', 'ห้าสิบกับอีกห้า', 'ok 5500');

console.log('--- ค. บาท / สตางค์ / ครึ่ง / จุด ---');
expect('ค1', 'ห้าสิบสตางค์', 'ok 50');
expect('ค2', 'สองบาทห้าสิบสตางค์', 'ok 250');
expect('ค3', 'สองร้อยบาทห้าสิบ', 'ok 20050');
expect('ค4', 'สิบบาทครึ่ง', 'ok 1050');
expect('ค5', 'หนึ่งบาทครึ่ง', 'ok 150');
expect('ค6', 'หกสิบห้าจุดห้า', 'ok 6550');
expect('ค7', 'หกสิบห้าจุดห้าศูนย์', 'ok 6550');
expect('ค8', 'หนึ่งจุดศูนย์ห้า', 'ok 105');
expect('ค9', 'หนึ่งจุดห้าสองห้า', 'invalid');
expect('ค10', 'สองร้อยบาทร้อยห้าสิบ', 'ambiguous'); // หลังคำว่าบาทเกิน 99 โดยไม่มีคำว่าสตางค์ = กำกวม
expect('ค11', 'ครึ่งบาท', 'ok 50');

console.log('--- ง. กำกวม/ผิด → เว้นว่าง ---');
expect('ง1', 'สองร้อยห้า', 'ambiguous');
expect('ง2', 'ร้อยห้า', 'ambiguous');
expect('ง3', 'ร้อยหนึ่ง', 'ambiguous');
expect('ง4', 'พันหนึ่ง', 'ambiguous');
expect('ง5', 'สองร้อยนึง', 'invalid');
expect('ง6', 'ห้าร้อยสามพัน', 'invalid');
expect('ง7', 'สองร้อยกับสามร้อย', 'invalid');
expect('ง8', 'ศูนย์', 'invalid');
expect('ง9', 'ศูนย์บาท', 'invalid');
expect('ง10', 'เอ็ด', 'invalid');
expect('ง11', 'ยี่', 'invalid');
expect('ง12', 'บาทครึ่ง', 'invalid');
expect('ง13', 'สิบสองพัน', 'invalid');

console.log('--- จ. ตัวเลขอารบิก / ปนคำ ---');
expect('จ1', '65', 'ok 6500');
expect('จ2', 'กาแฟ 65 บาท', 'ok 6500');
expect('จ3', '1,500', 'ok 150000');
expect('จ4', '1500.50', 'ok 150050');
expect('จ5', '3 หมื่น', 'ok 3000000');
expect('จ6', '2.5 พัน', 'ok 250000');
expect('จ7', '2 พัน 5 ร้อย', 'ok 250000');
expect('จ8', '2 พัน 5', 'ambiguous');
expect('จ9', 'ห้าสิบ 5', 'ambiguous');
expect('จ10', '๖๕', 'ok 6500');
expect('จ11', '1,50', 'none'); // จุลภาคผิดตำแหน่ง ไม่ใช่ตัวเลข: ปล่อยให้ตัวอ่านข้อความเดิม (quickText) ปฏิเสธ

console.log('--- ฉ. ทั้งประโยค ---');
expect('ฉ1', 'กาแฟ หกสิบ ข้าว ห้าสิบ', 'multiple');
expect('ฉ2', 'กาแฟหกสิบห้า', 'none'); // ไม่มีช่องว่างคั่น = ไม่ใช่โทเคนตัวเลขล้วน
expect('ฉ3', 'สามย่าน หกสิบห้า', 'ok 6500'); // "สามย่าน" ไม่ใช่ตัวเลข
expect('ฉ4', 'กาแฟ', 'none');

console.log('--- ช. เพดาน ---');
expect('ช1', 'สิบล้านหนึ่งแสน', 'range');
expect('ช3', 'สิบเอ็ดล้าน', 'range'); // 11 ล้าน เกินเพดาน (ผลเว้นว่าง)
expect('ช2', 'ห้าสิบล้าน', 'range');

console.log(failures === 0 ? '\nTESTS_PASSED' : `\nFAILED ${failures}`);
process.exit(failures === 0 ? 0 : 1);
