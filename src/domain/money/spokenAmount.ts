/**
 * R34: แปลงตัวเลขที่พูด (ภาษาไทย) เป็นสตางค์ · ฟังก์ชันล้วน ไม่แตะ DOM/ฐานข้อมูล
 *
 * ใช้ BigInt ล้วน ห้ามใช้เลขทศนิยมของคอมพิวเตอร์และ eval · อันไหนกำกวมให้เว้นว่าง ไม่เดา
 * ต้นแบบที่ตรวจตัวอย่างแล้วอยู่ที่ docs/proposals/R34-voice-amount-check.mjs (โค้ดนี้ต้องให้ผลตรงกันทุกข้อ)
 * ไม่เขียนข้อความที่พูดลง log หรือข้อความ error ที่ใด (R34.7)
 */

import { satang, type Satang } from './satang';

/** เพดานเดียวกับสลิป (SLIP_MAX_SATANG): ฿10,000,000 */
const MAX_SATANG = 10_000_000n * 100n;

export type SpokenAmount =
  | { kind: 'ok'; satang: Satang }
  /** กำกวม (เช่น ร้อยห้า = 105 หรือ 150) */
  | { kind: 'ambiguous' }
  /** อ่านไม่ได้ (เรียงหลักผิด ซ้อนทับ ศูนย์ ฯลฯ) */
  | { kind: 'invalid' }
  /** เกินเพดาน */
  | { kind: 'range' }
  /** ไม่มีวลีตัวเลขในประโยค */
  | { kind: 'none' }
  /** มีวลีตัวเลขมากกว่าหนึ่งชุด */
  | { kind: 'multiple' };

const MULT = new Map<string, bigint>([
  ['สิบ', 10n],
  ['ร้อย', 100n],
  ['พัน', 1000n],
  ['หมื่น', 10_000n],
  ['แสน', 100_000n],
  ['ล้าน', 1_000_000n],
]);
const DIGIT = new Map<string, bigint>([
  ['ศูนย์', 0n],
  ['หนึ่ง', 1n],
  ['สอง', 2n],
  ['สาม', 3n],
  ['สี่', 4n],
  ['ห้า', 5n],
  ['หก', 6n],
  ['เจ็ด', 7n],
  ['แปด', 8n],
  ['เก้า', 9n],
]);
const WORDS = [
  'กับอีก', 'ศูนย์', 'หนึ่ง', 'สตางค์', 'สตางค', 'เอ็ด', 'นึง', 'สอง', 'สาม', 'ห้า', 'เจ็ด', 'แปด', 'เก้า', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน', 'บาท', 'ครึ่ง', 'จุด', 'กับ', 'อีก', 'ยี่', 'สี่', 'หก',
].sort((a, b) => b.length - a.length);
const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
const toArabic = (s: string) => s.replace(/[๐-๙]/g, (c) => String(THAI_DIGITS.indexOf(c)));
// ทศนิยมไม่เกิน 2 ตำแหน่ง · จุลภาคต้องถูกตำแหน่ง (เหมือน R32.3)
const NUM_RE = /^฿?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/;

interface Tok {
  t: string;
  /** เฉพาะ NUM: ค่าเป็นสตางค์ */
  v?: bigint;
}

function numSatang(intPart: string, fracPart: string | undefined): bigint {
  const baht = BigInt(intPart.replace(/,/g, ''));
  const frac = BigInt((fracPart ?? '').padEnd(2, '0') || '0');
  return baht * 100n + frac;
}

/** แยกคำหนึ่งคำ (ไม่มีช่องว่าง) เป็นโทเคน · ไม่ใช่ตัวเลข/หน่วยล้วน = null */
function scan(word: string): Tok[] | null {
  const out: Tok[] = [];
  let rest = toArabic(word);
  while (rest.length > 0) {
    const n = NUM_RE.exec(rest);
    if (n) {
      out.push({ t: 'NUM', v: numSatang(n[1] ?? '0', n[2]) });
      rest = rest.slice(n[0].length);
      continue;
    }
    if (rest.startsWith('฿')) {
      rest = rest.slice(1);
      continue;
    }
    const w = WORDS.find((x) => rest.startsWith(x));
    if (!w) return null;
    out.push({ t: w === 'สตางค' ? 'สตางค์' : w });
    rest = rest.slice(w.length);
  }
  return out;
}

const isJoiner = (x: Tok) => x.t === 'กับ' || x.t === 'อีก' || x.t === 'กับอีก';
const isNumeric = (x: Tok) => x.t === 'NUM' || x.t === 'ครึ่ง' || DIGIT.has(x.t) || MULT.has(x.t) || x.t === 'เอ็ด' || x.t === 'นึง' || x.t === 'ยี่';

type Err = 'ambiguous' | 'invalid';
/** v = ค่าเป็นสตางค์ · low = หลักต่ำสุดที่ใช้ (สตางค์) */
type Val = { ok: true; v: bigint; low: bigint } | { ok: false; err: Err };
const AMBIG: Val = { ok: false, err: 'ambiguous' };
const INVALID: Val = { ok: false, err: 'invalid' };
const val = (v: bigint, low: bigint): Val => ({ ok: true, v, low });
const multOf = (tok: Tok | undefined): bigint | undefined => (tok ? MULT.get(tok.t) : undefined);

/** ตัวคูณนำหน้าที่ไม่มีจำนวนกำกับนับเป็น 1 · ตัวเลขต้องเรียงจากหลักใหญ่ไปเล็ก */
function parseGroups(tk: Tok[], startLast: bigint | null): Val {
  let total = 0n;
  let last = startLast;
  let low = 0n;
  let i = 0;
  const first = tk[0];
  const second = tk[1];
  if (tk.length === 2 && first && multOf(first) !== undefined && second?.t === 'นึง') {
    const m = multOf(first) ?? 0n;
    return first.t === 'สิบ' ? AMBIG : val(m * 100n, m * 100n);
  }
  while (i < tk.length) {
    const x = tk[i];
    if (!x) return INVALID;
    const digit = DIGIT.get(x.t);
    const bareMult = MULT.get(x.t);
    let count: bigint;
    let isY = false;
    if (digit !== undefined && x.t !== 'ศูนย์') count = digit * 100n;
    else if (x.t === 'ยี่') {
      count = 200n;
      isY = true;
    } else if (x.t === 'NUM') count = x.v ?? 0n;
    else if (bareMult !== undefined) count = 100n;
    else return INVALID; // ศูนย์ เอ็ด นึง ที่ตำแหน่งนี้ ไม่รับ
    const bare = bareMult !== undefined;
    const next = bare ? x : tk[i + 1];
    const m = multOf(next);
    if (next && m !== undefined) {
      if (bare && i !== 0) return INVALID; // ตัวคูณซ้อนกันโดยไม่มีจำนวน (เช่น ห้าร้อยพัน)
      if (last !== null && m >= last) return INVALID; // ต้องเรียงจากใหญ่ไปเล็ก
      total += count * m;
      last = m;
      low = m * 100n;
      i += bare ? 1 : 2;
      continue;
    }
    if (isY) return INVALID; // ยี่ ต้องตามด้วย สิบ
    // ตัวเลขโดดๆ ต้องเป็นโทเคนสุดท้าย
    if (i !== tk.length - 1 || x.t === 'NUM') {
      if (x.t === 'NUM' && last === null && tk.length === 1) return val(x.v ?? 0n, 1n);
      return x.t === 'NUM' ? AMBIG : INVALID;
    }
    if (last === null) return val(count, 100n); // หลักหน่วยล้วน
    if (last === 10n) {
      total += count; // สิบห้า ยี่สิบห้า
      low = 100n;
      break;
    }
    if (last === 100n) return AMBIG; // ร้อยห้า = 105 หรือ 150
    if (x.t === 'หนึ่ง') return AMBIG; // พันหนึ่ง = 1,001 หรือ 1,100
    total += (count * last) / 10n; // พันห้า = 1,500 · สองหมื่นสาม = 23,000
    low = last * 10n;
    break;
  }
  return val(total, low);
}

/** จำนวนเต็มบาทที่พูด (ไม่มี บาท/สตางค์/จุด) */
function parseWhole(tk: Tok[]): Val {
  const only = tk[0];
  if (tk.length === 0) return INVALID;
  if (tk.length === 1 && only?.t === 'ศูนย์') return val(0n, 100n);
  if (tk.length === 1 && only?.t === 'NUM') return val(only.v ?? 0n, 1n);
  // ตัวเลขอารบิกปนคำ ยอมเฉพาะ "ตัวเลข + หน่วย"
  if (tk.some((x) => x.t === 'NUM') && !tk.every((x, i) => x.t !== 'NUM' || multOf(tk[i + 1]) !== undefined)) return AMBIG;
  const mi = tk.findIndex((x) => x.t === 'ล้าน');
  if (mi >= 0) {
    if (tk.slice(mi + 1).some((x) => x.t === 'ล้าน')) return INVALID;
    const left = mi === 0 ? val(100n, 100n) : parseWithSuffix(tk.slice(0, mi));
    if (!left.ok || left.v < 100n || left.v > 99_900n) return left.ok ? INVALID : left; // 1-999 ล้าน
    const rest = tk.slice(mi + 1);
    const base = left.v * 1_000_000n;
    if (rest.length === 0) return val(base, 100_000_000n);
    const r = parseGroups(rest, 1_000_000n);
    if (!r.ok) return r;
    return val(base + r.v, r.low);
  }
  return parseGroups(tk, null);
}

/** เอ็ด (หลักหน่วย 1 ต่อท้ายสิบ/ร้อย/พัน...) และ ครึ่ง (ต่อท้ายตัวคูณตั้งแต่ร้อย) */
function parseWithSuffix(tk: Tok[]): Val {
  const lastTok = tk[tk.length - 1];
  if (lastTok?.t === 'เอ็ด') {
    const body = tk.slice(0, -1);
    if (body.length === 0 || multOf(body[body.length - 1]) === undefined) return INVALID;
    const r = parseGroups(body, null);
    if (!r.ok) return r;
    return val(r.v + 100n, 100n);
  }
  if (lastTok?.t === 'ครึ่ง') {
    const body = tk.slice(0, -1);
    const m = multOf(body[body.length - 1]);
    if (m === undefined || m < 100n) return AMBIG;
    const r = parseWhole(body);
    if (!r.ok) return r;
    return val(r.v + (m * 100n) / 2n, r.low / 2n);
  }
  return parseWhole(tk);
}

/** รวมส่วนที่เชื่อมด้วย กับ / กับอีก / อีก: ส่วนถัดไปต้องน้อยกว่าหลักต่ำสุดของส่วนก่อน */
function parseExpr(tk: Tok[]): Val {
  const parts: Tok[][] = [[]];
  for (const x of tk) {
    const cur = parts[parts.length - 1] ?? [];
    if (isJoiner(x)) {
      if (cur.length === 0 && x.t !== 'อีก') return INVALID;
      if (cur.length > 0) parts.push([]);
    } else cur.push(x);
  }
  if (parts.some((p) => p.length === 0)) return INVALID;
  let total = 0n;
  let low: bigint | null = null;
  for (const p of parts) {
    const r = parseWithSuffix(p);
    if (!r.ok) return r;
    if (low !== null && r.v >= low) return INVALID; // ซ้อนทับกัน (สองร้อยกับสามร้อย)
    total += r.v;
    low = r.low;
  }
  return val(total, low ?? 1n);
}

/** หนึ่งวลีตัวเลข (ลำดับโทเคน) เป็นสตางค์ */
function parsePhrase(tk: Tok[]): SpokenAmount {
  const bi = tk.findIndex((x) => x.t === 'บาท');
  const si = tk.findIndex((x) => x.t === 'สตางค์');
  if (tk.filter((x) => x.t === 'บาท').length > 1 || tk.filter((x) => x.t === 'สตางค์').length > 1) return { kind: 'invalid' };
  if (si >= 0 && si !== tk.length - 1) return { kind: 'invalid' };
  if (bi >= 0 && tk.length === 1) return { kind: 'ambiguous' };
  const fail = (e: Err): SpokenAmount => ({ kind: e });
  let total = 0n;
  if (bi < 0 && si < 0) {
    const ji = tk.findIndex((x) => x.t === 'จุด');
    if (ji >= 0) {
      const intPart = tk.slice(0, ji);
      const dec = tk.slice(ji + 1);
      if (intPart.length === 0 || dec.length < 1 || dec.length > 2 || !dec.every((x) => DIGIT.has(x.t))) return { kind: 'invalid' };
      if (intPart.some((x) => x.t === 'NUM')) return { kind: 'ambiguous' };
      const r = parseExpr(intPart);
      if (!r.ok) return fail(r.err);
      const d0 = DIGIT.get(dec[0]?.t ?? '') ?? 0n;
      const d1 = DIGIT.get(dec[1]?.t ?? '') ?? 0n;
      total = r.v + (dec.length === 1 ? d0 * 10n : d0 * 10n + d1);
    } else {
      const r = parseExpr(tk);
      if (!r.ok) return fail(r.err);
      total = r.v;
    }
  } else if (bi < 0 && si >= 0) {
    // สตางค์ล้วน: เลขในช่องนี้นับเป็นสตางค์ ไม่ใช่บาท
    const r = parseExpr(tk.slice(0, si));
    if (!r.ok) return fail(r.err);
    total = r.v / 100n;
    if (r.v % 100n !== 0n || total < 1n || total > 99n) return { kind: 'invalid' };
  } else {
    // [ส่วนบาท] บาท [ส่วนหลังบาท]
    const before = tk.slice(0, bi);
    let after = tk.slice(bi + 1);
    let satangPart = 0n;
    if (before.length === 0) return { kind: 'invalid' }; // "บาทครึ่ง" ลอยๆ ไม่มีจำนวนบาทนำหน้า
    let baht: Val;
    if (before.length === 1 && before[0]?.t === 'ครึ่ง') baht = val(50n, 1n); // "ครึ่งบาท" = 0.50
    else baht = parseExpr(before);
    if (!baht.ok) return fail(baht.err);
    if (after.length > 0) {
      if (after.length === 1 && after[0]?.t === 'ครึ่ง') satangPart = 50n;
      else {
        const hasS = after[after.length - 1]?.t === 'สตางค์';
        if (hasS) after = after.slice(0, -1);
        const q = parseExpr(after);
        if (!q.ok) return fail(q.err);
        if (q.v % 100n !== 0n) return { kind: 'invalid' };
        satangPart = q.v / 100n;
        if (satangPart < 1n || satangPart > 99n) return { kind: hasS ? 'invalid' : 'ambiguous' }; // หลังบาทเกิน 99 กำกวม
      }
    }
    total = baht.v + satangPart;
  }
  if (total <= 0n) return { kind: 'invalid' };
  if (total > MAX_SATANG) return { kind: 'range' };
  return { kind: 'ok', satang: satang(Number(total)) };
}

export interface SpokenExtract {
  result: SpokenAmount;
  /** ลำดับคำ (แยกด้วยช่องว่าง) ของประโยค */
  words: string[];
  /** ตำแหน่งคำที่เป็นวลีตัวเลข (ทุกวลี) · ใช้ตัดออกหรือแทนที่ด้วยจำนวนเงิน */
  runs: number[][];
  /** วลีที่ใช้อ่านยอด (เมื่อมีวลีเดียว) */
  usedRun: number[] | null;
}

/** ทั้งประโยค: ต้องมีวลีตัวเลขวลีเดียวพอดี · วลี = คำติดกันที่เป็นตัวเลข/หน่วย/คำเชื่อมล้วน (คั่นด้วยช่องว่าง) */
export function extractSpokenAmount(utterance: string): SpokenExtract {
  const words = utterance.trim().split(/\s+/).filter(Boolean);
  const raw: { idx: number; tk: Tok[] }[][] = [];
  let cur: { idx: number; tk: Tok[] }[] | null = null;
  words.forEach((w, i) => {
    const tk = scan(w);
    if (tk !== null && tk.length > 0) {
      if (!cur) {
        cur = [];
        raw.push(cur);
      }
      cur.push({ idx: i, tk });
    } else cur = null;
  });
  const runs = raw
    .map((r) => {
      let a = 0;
      let b = r.length;
      // ตัดคำที่เป็นคำเชื่อมล้วนที่ติดขอบหัวท้ายออก (ไม่ใช่ส่วนของจำนวนเงิน)
      while (a < b && (r[a]?.tk ?? []).every(isJoiner)) a += 1;
      while (b > a && (r[b - 1]?.tk ?? []).every(isJoiner)) b -= 1;
      return r.slice(a, b);
    })
    .filter((r) => r.some((x) => x.tk.some(isNumeric)));
  const idxRuns = runs.map((r) => r.map((x) => x.idx));
  if (runs.length === 0) return { result: { kind: 'none' }, words, runs: idxRuns, usedRun: null };
  if (runs.length > 1) return { result: { kind: 'multiple' }, words, runs: idxRuns, usedRun: null };
  const only = runs[0] ?? [];
  const tokens = only.flatMap((x) => x.tk);
  return { result: parsePhrase(tokens), words, runs: idxRuns, usedRun: idxRuns[0] ?? null };
}

export function parseSpokenAmount(utterance: string): SpokenAmount {
  return extractSpokenAmount(utterance).result;
}
