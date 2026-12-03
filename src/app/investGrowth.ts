/**
 * หน้า Analytics · Growth (แบบร่าง docs/design/invest-v2/13-analytics-growth) · ฟังก์ชันล้วน ไม่แตะ DOM/ฐานข้อมูล
 * ไม่มีสูตรเงินใหม่: ผลตอบแทนรายเดือนจาก computeMonthlyReturns (R25.4 · บาท) · Holdings performance "all" = กำไรที่ยังไม่ขายรายหุ้น
 *   unrealizedBps ของ buildHoldingsView (R24.6 · ตามสกุลที่แสดง) · ส่วนนี้แค่เลือกช่วงเดือนและเรียงลำดับ
 * มูลค่าพอร์ตรายวัน ตัวเทียบ (S&P 500) และช่วงสั้นของ Holdings performance ต้องใช้ราคารายวัน (เฟส B) จึงไม่อยู่ที่นี่
 */
import { buildHoldingsView } from '../domain/invest/holdingsView';
import { computeMonthlyReturns, type MonthReturn } from '../domain/invest/metrics';
import type { InvestmentData } from '../domain/invest/types';

/** all · 12m · ปี ค.ศ. 4 หลัก (จาก growthRangesOf) */
export type GrowthRange = 'all' | '12m' | `${number}`;
export type GrowthMonth = { month: string } & ({ kind: 'ok'; bps: number } | { kind: 'na'; reason: 'missing' | 'zero-base' } | { kind: 'none' });
export interface GrowthHolding {
  assetId: string;
  ticker: string;
  name: string;
  /** กำไรที่ยังไม่ขาย % (R24.6) · null = ไม่มีราคา/เรต */
  bps: number | null;
}
export interface GrowthView {
  /** ผลตอบแทนรายเดือนทุกเดือนที่มีหุ้น (R25.4) */
  months: MonthReturn[];
  years: Record<string, number | null>;
  /** คำนวณผลตอบแทนรายเดือนไม่ได้ทั้งชุด (เช่น มีรายการขายเกินที่ถือ) · ห้ามแสดงเป็น "ยังไม่มีข้อมูล" */
  returnsFailed: boolean;
  holdings: GrowthHolding[];
}

const pad = (n: number): string => String(n).padStart(2, '0');
const keyOf = (y: number, m: number): string => `${String(y)}-${pad(m)}`;
function nextKey(key: string): string {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7));
  return m === 12 ? keyOf(y + 1, 1) : keyOf(y, m + 1);
}
function shiftKey(key: string, back: number): string {
  const idx = Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1 - back;
  return keyOf(Math.floor(idx / 12), (idx % 12) + 1);
}

/** ปุ่มช่วงเวลา: all · 12m · ปีที่มีข้อมูล (ใหม่ก่อน) · ไม่มีข้อมูล = ไม่มีปุ่ม */
export function growthRangesOf(months: readonly MonthReturn[]): GrowthRange[] {
  if (months.length === 0) return [];
  const years = [...new Set(months.map((m) => m.month.slice(0, 4) as `${number}`))].sort().reverse();
  return ['all', '12m', ...years];
}

/** เดือนในช่วงที่เลือก (ทุกเดือนปฏิทินในช่วง · เดือนที่ไม่มีหุ้น = none ไม่ใช่ 0) */
export function monthsInRange(months: readonly MonthReturn[], range: GrowthRange, today: string): GrowthMonth[] {
  if (months.length === 0) return [];
  const thisMonth = today.slice(0, 7);
  const sorted = [...months].sort((a, b) => (a.month < b.month ? -1 : 1));
  let from: string;
  let to = thisMonth;
  if (range === 'all') from = sorted[0]!.month;
  else if (range === '12m') from = shiftKey(thisMonth, 11);
  else {
    if (!/^\d{4}$/.test(range)) return [];
    from = `${range}-01`;
    const dec = `${range}-12`;
    if (dec < to) to = dec;
  }
  const byKey = new Map(sorted.map((m) => [m.month, m]));
  const out: GrowthMonth[] = [];
  for (let k = from; k <= to; k = nextKey(k)) {
    const m = byKey.get(k);
    out.push(m === undefined ? { month: k, kind: 'none' } : m.bps === null ? { month: k, kind: 'na', reason: m.na ?? 'missing' } : { month: k, kind: 'ok', bps: m.bps });
  }
  return out;
}

export function buildGrowthView(data: InvestmentData, today: string, currency: 'THB' | 'USD'): GrowthView {
  let mr: { months: MonthReturn[]; years: Record<string, number | null> } = { months: [], years: {} };
  let returnsFailed = false;
  try {
    mr = computeMonthlyReturns(data, today);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    returnsFailed = true; // รายการที่เล่นซ้ำไม่ได้ (ขายเกินที่ถือ) หรือตัวเลขเกินช่วง: การ์ดผลตอบแทนบอกเหตุผล ส่วน Holdings ยังแสดงได้
  }
  const hv = buildHoldingsView(data, today, currency);
  const holdings = hv.rows
    // แถวที่คำนวณผิดพลาด (missing = error) มี units 0 ต้องแสดงเป็น "—" ไม่ใช่หายไป
    .filter((r) => r.units > 0n || r.missing === 'error')
    .map((r) => ({ assetId: r.assetId, ticker: r.ticker, name: r.name, bps: r.unrealizedBps }))
    .sort((a, b) => (a.bps === null ? 1 : 0) - (b.bps === null ? 1 : 0) || (b.bps ?? 0) - (a.bps ?? 0) || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0));
  return { months: mr.months, years: mr.years, returnsFailed, holdings };
}
