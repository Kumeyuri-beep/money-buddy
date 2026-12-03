/**
 * ราคาหุ้นสหรัฐและอัตรา USD/THB อัตโนมัติ (R30 · เฟส B ขั้น B1 ส่วนคำนวณล้วน)
 * ฟังก์ชันล้วน ไม่แตะ DOM/เครือข่าย/ฐานข้อมูล · จำนวนเต็ม/BigInt ล้วน ไม่ผ่าน float
 * - ราคา/อัตราอัตโนมัติเป็นข้อมูลอ้างอิงเท่านั้น ไม่ลงสมุด ไม่เปลี่ยนรายการ (R30 หัวข้อ)
 * - ผู้ใช้นอกรายชื่อ R30.8 (allowed = false) ได้ผลเท่าก่อนมี R30 ทุกสตางค์
 */

import { roundHalfUpBig } from '../money/round';
import { latestFxRate } from './fxRate';
import type { AssetPrice, FxRateRecord, TradeRecord } from './types';
import { valueInSatang } from './units';

/** แถวของตาราง market_prices (แผน 2.2) · splitFactorMicro = null เมื่อแหล่งไม่มีข้อมูล split */
export interface MarketPrice {
  /** ชื่อมาตรฐานตาม normalizeSymbol */
  symbol: string;
  /** YYYY-MM-DD วันตลาดสหรัฐ (เวลานิวยอร์ก · R30.1) */
  date: string;
  closeMicro: number;
  splitFactorMicro: number | null;
}

/** แถวของตาราง market_fx_rates (USD/THB · R30.2) */
export interface MarketFxRate {
  /** YYYY-MM-DD วันทำการไทย */
  date: string;
  rateMicro: number;
}

export type ValueSource = 'auto' | 'entered';

/** การกด "ไม่ใช่การแตกหุ้น" ของผู้ใช้ (R30.10 · ตาราง split_flag_dismissals) */
export interface SplitDismissal {
  symbol: string;
  splitDate: string;
  refCloseMicro: number;
  flaggedCloseMicro: number;
}

export interface SplitFlag {
  /** split = จากข้อมูล split ของแหล่ง · suspected = ธงสงสัยจากราคาเปลี่ยนแรง */
  kind: 'split' | 'suspected';
  symbol: string;
  /** วันแตก */
  date: string;
  /** bps ของการเปลี่ยนแปลง (เฉพาะธงสงสัย) */
  bps: number | null;
  /** ราคาอ้างอิงก่อนหน้า (เฉพาะธงสงสัย) */
  refCloseMicro: number | null;
  flaggedCloseMicro: number;
}

const MICRO_DIGITS = 6;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const STRICT_DECIMAL = /^(\d+)(?:\.(\d+))?$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SYMBOL_PATTERN = /^[A-Z][A-Z0-9-]{0,9}$/;
const NO_SPLIT = 1_000_000;
/** เกณฑ์ธงสงสัย R30.10: ≤ −2,500 bps หรือ ≥ +5,000 bps */
const SUSPECT_DROP_BPS = -2_500;
const SUSPECT_RISE_BPS = 5_000;
const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'] as const;

/**
 * R30.4: ข้อความทศนิยมของผู้ให้บริการ → micro (× 10^6) จำนวนเต็มบวก ≤ 2^53−1
 * รับเฉพาะ "ตัวเลข[.ตัวเลข]" (ไม่รับเครื่องหมาย จุลภาค เลขยกกำลัง ช่องว่าง) · เกิน 6 ตำแหน่งปัดครึ่งขึ้นครั้งเดียว (R8)
 * ใช้ไม่ได้ (≤ 0 หลังปัด, ว่าง, ไม่ใช่ตัวเลข, เกินช่วง) = null = ไม่บันทึก
 */
export function parseMarketMicro(text: string): number | null {
  const m = STRICT_DECIMAL.exec(text);
  if (!m) return null;
  const frac = m[2] ?? '';
  let value = BigInt(m[1] as string) * 10n ** BigInt(MICRO_DIGITS) + BigInt(frac.slice(0, MICRO_DIGITS).padEnd(MICRO_DIGITS, '0'));
  if (frac.length > MICRO_DIGITS && frac.charCodeAt(MICRO_DIGITS) - 48 >= 5) value += 1n;
  if (value <= 0n || value > MAX_SAFE) return null;
  return Number(value);
}

/** R30.4: วันที่ต้องเป็นวันจริงรูปแบบ YYYY-MM-DD และไม่อยู่ในอนาคตเมื่อเทียบ today (ผู้เรียกส่ง today ตามเขตเวลาของแหล่ง) */
export function isAcceptableMarketDate(date: string, today: string): boolean {
  const m = ISO_DATE.exec(date);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] as number;
  return d <= days && date <= today;
}

/** ชื่อหุ้นมาตรฐาน (แผน 2.4 ข้อ 4): trim, ตัวใหญ่, "." เป็น "-" แล้วต้องตรง ^[A-Z][A-Z0-9-]{0,9}$ · ไม่ผ่าน = null (ใช้แค่ราคาที่กรอกเอง) */
export function normalizeSymbol(ticker: string | undefined): string | null {
  if (ticker === undefined) return null;
  const s = ticker.trim().toUpperCase().replace(/\./g, '-');
  return SYMBOL_PATTERN.test(s) ? s : null;
}

export interface ResolvePriceInput {
  assetId: string;
  /** ชื่อมาตรฐานของสินทรัพย์ (null = ไม่มี ticker ที่ใช้ได้ → ใช้แค่ราคากรอกเอง) */
  symbol: string | null;
  entered: readonly AssetPrice[];
  auto: readonly MarketPrice[];
  asOf: string;
  /** ผู้ใช้อยู่ในรายชื่อ R30.8 */
  allowed: boolean;
  /** ธง R30.10 ของสินทรัพย์นี้ (ถ้ามี) */
  flag?: SplitFlag | null;
}

type Candidate = { date: string; value: number; source: ValueSource };

/** แถวที่วันที่ล่าสุดตามเงื่อนไข · วันเดียวกันค่าที่ผู้ใช้กรอกชนะ (R30.6) */
function pickLatest(entered: Candidate | null, auto: Candidate | null): Candidate | null {
  if (entered === null) return auto;
  if (auto === null) return entered;
  return auto.date > entered.date ? auto : entered;
}

function latestAutoPrice(auto: readonly MarketPrice[], symbol: string | null, isIn: (date: string) => boolean): Candidate | null {
  if (symbol === null) return null;
  let best: MarketPrice | null = null;
  for (const r of auto) if (r.symbol === symbol && isIn(r.date) && (best === null || r.date > best.date)) best = r;
  return best ? { date: best.date, value: best.closeMicro, source: 'auto' } : null;
}

/** assetId = null: รายการราคาถูกกรองเป็นของสินทรัพย์นี้มาแล้ว */
function latestEnteredPrice(entered: readonly AssetPrice[], assetId: string | null, isIn: (date: string) => boolean): Candidate | null {
  let best: AssetPrice | null = null;
  for (const p of entered) if ((assetId === null || p.assetId === assetId) && isIn(p.date) && (best === null || p.date > best.date)) best = p;
  return best ? { date: best.date, value: best.priceMicro, source: 'entered' } : null;
}

function mergedPrice(input: { assetId: string | null; symbol: string | null; entered: readonly AssetPrice[]; auto: readonly MarketPrice[]; allowed: boolean }, isIn: (date: string) => boolean): Candidate | null {
  const auto = input.allowed ? latestAutoPrice(input.auto, input.symbol, isIn) : null;
  const chosen = pickLatest(latestEnteredPrice(input.entered, input.assetId, isIn), auto);
  // ค่าที่เลือกใช้ไม่ได้ = ไม่มีราคา ห้ามย้อนไปใช้แถวเก่ากว่า (R30.6 · R20.7)
  return chosen !== null && Number.isSafeInteger(chosen.value) && chosen.value > 0 ? chosen : null;
}

/**
 * R30.6: ราคาล่าสุด ณ asOf จากราคาที่ผู้ใช้กรอก + ราคาอัตโนมัติของ ticker เดียวกัน
 * ธง R30.10 ที่วันแตก ≤ asOf = ไม่มีราคา (ไม่ย้อนใช้ราคาก่อนวันแตก ไม่ใช้ต้นทุนแทน)
 */
export function resolvePrice(input: ResolvePriceInput): { date: string; priceMicro: number; source: ValueSource } | null {
  if (input.flag && input.flag.date <= input.asOf) return null;
  const c = mergedPrice(input, (d) => d <= input.asOf);
  return c ? { date: c.date, priceMicro: c.value, source: c.source } : null;
}

/**
 * R30.6: อัตราล่าสุด ณ asOf จากอัตราที่ผู้ใช้กรอก (กติกาเดิมของ latestFxRate) + อัตราอัตโนมัติ
 * วันเดียวกันค่าที่ผู้ใช้กรอกชนะ · ค่าที่เลือกใช้ไม่ได้ = null ไม่ย้อน
 */
export function resolveFxRate(input: { entered: readonly FxRateRecord[]; auto: readonly MarketFxRate[]; asOf: string; allowed: boolean }): { date: string; rateMicro: number; source: ValueSource } | null {
  const e = latestFxRate(input.entered, input.asOf);
  let a: MarketFxRate | null = null;
  if (input.allowed) for (const r of input.auto) if (r.date <= input.asOf && (a === null || r.date > a.date)) a = r;
  const chosen = pickLatest(e ? { date: e.date, value: e.rateMicro, source: 'entered' } : null, a ? { date: a.date, value: a.rateMicro, source: 'auto' } : null);
  return chosen !== null && Number.isSafeInteger(chosen.value) && chosen.value > 0 ? { date: chosen.date, rateMicro: chosen.value, source: chosen.source } : null;
}

/** R30.7: roundHalfUp((closeD − closePrev) × 10,000 / closePrev) bps · ค่าใดใช้ไม่ได้ = null */
export function dailyChangeBps(closeMicro: number, prevCloseMicro: number): number | null {
  if (!(closeMicro > 0) || !(prevCloseMicro > 0) || !Number.isSafeInteger(closeMicro) || !Number.isSafeInteger(prevCloseMicro)) return null;
  const bps = roundHalfUpBig((BigInt(closeMicro) - BigInt(prevCloseMicro)) * 10_000n, BigInt(prevCloseMicro));
  // ผลเกินช่วงจำนวนเต็มปลอดภัย (ราคาเปลี่ยนเป็นล้านเท่า) = ใช้ไม่ได้ ไม่แปลงเป็น number ที่คลาดเคลื่อน
  return bps > MAX_SAFE || bps < -MAX_SAFE ? null : Number(bps);
}

export interface DailyMove {
  date: string;
  prevDate: string;
  closeMicro: number;
  prevCloseMicro: number;
  bps: number;
}

/**
 * R30.7: การเปลี่ยนแปลงของวันตลาดล่าสุด ≤ asOf เทียบแถวก่อนหน้าของ symbol เดียวกัน (ราคาอัตโนมัติ)
 * ไม่มี 2 แถว / แถวใดใช้ไม่ได้ / มีธง R30.10 ที่วันแตก ≤ วันล่าสุด / ผู้ใช้นอกรายชื่อ R30.8 = null (ไม่แสดง)
 */
export function latestDailyMove(auto: readonly MarketPrice[], symbol: string, asOf: string, allowed: boolean, flag?: SplitFlag | null): DailyMove | null {
  if (!allowed) return null;
  let last: MarketPrice | null = null;
  let prev: MarketPrice | null = null;
  for (const r of auto) {
    if (r.symbol !== symbol || r.date > asOf) continue;
    if (last === null || r.date > last.date) {
      prev = last;
      last = r;
    } else if (r.date !== last.date && (prev === null || r.date > prev.date)) prev = r;
  }
  if (last === null || prev === null) return null;
  if (flag && flag.date <= last.date) return null;
  const bps = dailyChangeBps(last.closeMicro, prev.closeMicro);
  if (bps === null) return null;
  return { date: last.date, prevDate: prev.date, closeMicro: last.closeMicro, prevCloseMicro: prev.closeMicro, bps };
}

/** R30.7: มูลค่า(closeD) − มูลค่า(closePrev) ในหน่วยย่อยของสกุลหุ้น (เซนต์) · ปัดต่อมูลค่าแล้วลบ ไม่ปัดผลต่าง · units = หน่วยที่ถือ ณ สิ้นวัน D */
export function moveValueChange(units: bigint, closeMicro: number, prevCloseMicro: number): number {
  return valueInSatang(units, closeMicro) - valueInSatang(units, prevCloseMicro);
}

export interface SplitFlagInput {
  symbol: string;
  /** หน่วยที่ถืออยู่ตอนนี้ (10^8) */
  units: bigint;
  /** รายการทั้งหมดของสินทรัพย์นี้ (ทุกชนิด นับเป็น "รายการ") */
  trades: readonly TradeRecord[];
  /** ราคาที่ผู้ใช้กรอกของสินทรัพย์นี้ (กรองมาแล้ว) */
  entered: readonly AssetPrice[];
  auto: readonly MarketPrice[];
  /** วันนี้ (เวลาไทย) */
  today: string;
  allowed: boolean;
  dismissals: readonly SplitDismissal[];
}

/** ราคาอ้างอิงก่อนวัน D (R30.10): ราคาล่าสุดที่ใช้ได้ก่อน D ตาม R30.6 หรือราคาต่อหน่วยของรายการซื้อ/ขายล่าสุดก่อน D เลือกวันที่ล่าสุด วันเดียวกันใช้ราคารายการ */
function referenceBefore(input: SplitFlagInput, day: string): number | null {
  // allowed = true เพราะ detectSplitFlag คืน null ก่อนถึงตรงนี้ถ้าผู้ใช้อยู่นอกรายชื่อ
  const latest = mergedPrice({ assetId: null, symbol: input.symbol, entered: input.entered, auto: input.auto, allowed: true }, (d) => d < day);
  let tradeRef: { date: string; value: number } | null = null;
  for (const t of input.trades) {
    if ((t.kind !== 'buy' && t.kind !== 'sell') || t.date >= day || t.priceMicro === undefined || !(t.priceMicro > 0)) continue;
    if (tradeRef === null || t.date > tradeRef.date) tradeRef = { date: t.date, value: t.priceMicro };
  }
  if (tradeRef !== null && (latest === null || tradeRef.date >= latest.date)) return tradeRef.value;
  return latest ? latest.value : null;
}

/**
 * R30.10: หาธงแตกหุ้น/ธงสงสัยของหุ้นหนึ่งตัว · คืนธงที่วันแตกเร็วที่สุดที่ยังไม่ถูกยกเลิก หรือ null
 * ติดเมื่อ: ถือหน่วย > 0 · ผู้ใช้อยู่ในรายชื่อ · วันแตก > วันที่รายการล่าสุด และ ≤ วันนี้
 * ระบบไม่ปรับหน่วย ต้นทุน หรือราคาเอง
 */
export function detectSplitFlag(input: SplitFlagInput): SplitFlag | null {
  if (!input.allowed || input.units <= 0n) return null;
  let lastTrade = '';
  for (const t of input.trades) if (t.date > lastTrade) lastTrade = t.date;
  const rows = input.auto.filter((r) => r.symbol === input.symbol && r.date > lastTrade && r.date <= input.today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const row of rows) {
    if (row.splitFactorMicro !== null) {
      if (row.splitFactorMicro !== NO_SPLIT) return { kind: 'split', symbol: input.symbol, date: row.date, bps: null, refCloseMicro: null, flaggedCloseMicro: row.closeMicro };
      continue;
    }
    const ref = referenceBefore(input, row.date);
    if (ref === null) continue;
    const bps = dailyChangeBps(row.closeMicro, ref);
    if (bps === null || (bps > SUSPECT_DROP_BPS && bps < SUSPECT_RISE_BPS)) continue;
    const dismissed = input.dismissals.some((d) => d.symbol === input.symbol && d.splitDate === row.date && d.refCloseMicro === ref && d.flaggedCloseMicro === row.closeMicro);
    if (dismissed) continue;
    return { kind: 'suspected', symbol: input.symbol, date: row.date, bps, refCloseMicro: ref, flaggedCloseMicro: row.closeMicro };
  }
  return null;
}

/** "2026-06-10" → "10 มิ.ย. 2569" */
function thaiDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

/** bps → "+x.xx%" / "−x.xx%" ทศนิยม 2 ตำแหน่งเสมอ (จำนวนเต็มล้วน) */
function signedPercent(bps: number): string {
  const abs = Math.abs(bps);
  const sign = bps < 0 ? '−' : '+';
  return `${sign}${(abs - (abs % 100)) / 100}.${String(abs % 100).padStart(2, '0')}%`;
}

/** ข้อความธง R30.10 (ระบุชื่อหุ้นเสมอ) */
export function splitFlagMessage(flag: SplitFlag): string {
  if (flag.kind === 'split') return `${flag.symbol}: อาจมีการแตกหุ้นวันที่ ${thaiDate(flag.date)} — บันทึก Corporate action`;
  return `${flag.symbol}: ราคาเปลี่ยน ${signedPercent(flag.bps ?? 0)} ในวันเดียว (${thaiDate(flag.date)}) อาจมีการแตกหุ้น — บันทึก Corporate action หรือยืนยันว่าไม่ใช่`;
}
