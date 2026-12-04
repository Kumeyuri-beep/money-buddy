import { roundHalfUpBig } from '../money/round';
import { periodTotals } from './balance';
import type { Account, Entry } from './types';

/**
 * กราฟรายจ่าย 6 เดือนล่าสุดในการ์ดคงเหลือของหน้าภาพรวม v2 (กฎ R31 · เจ้าของอนุมัติ 5 ธ.ค. 2569)
 * ค่าแสดงผล ไม่ลงสมุด (R16) · สตางค์จำนวนเต็ม ค่าเฉลี่ย/ส่วนต่าง/ร้อยละคิดด้วย BigInt ปัดครึ่งออกจากศูนย์ครั้งเดียว (R8)
 * ความสูง/ความทึบของแท่ง (R31.8) เป็นค่าหน้าตา ใช้ทศนิยมได้ ไม่ถูกนำไปคำนวณเงินต่อ
 */

/** ยอดของเดือนหนึ่งจาก periodTotals (R31.1) · expense = รายจ่ายสุทธิ ติดลบได้ */
export interface MonthTotals {
  month: string;
  income: number;
  expense: number;
  net: number;
}

/** no-data = ก่อนเดือนของรายการแรก (R31.4) · unfinished = เดือนปัจจุบันตามเวลาไทย (R31.3) · counted = เดือนที่นับ */
export type ExpenseMonthState = 'no-data' | 'unfinished' | 'counted';

export interface ExpenseMonth extends MonthTotals {
  state: ExpenseMonthState;
  /** รายจ่ายเดือนนั้น − ค่าเฉลี่ย (สตางค์) · เฉพาะเดือนที่นับและมีค่าเฉลี่ย */
  diffFromAverage: number | null;
  /** ส่วนต่างเทียบค่าเฉลี่ย เป็น bps · null เมื่อไม่ใช่เดือนที่นับ หรือค่าเฉลี่ย ≤ 0 (R31.6) */
  diffBps: number | null;
  /** ป้ายใช้มากสุด/น้อยสุด (R31.5) */
  label: 'max' | 'min' | null;
  /** 0–1 สัดส่วนความสูง (R31.8) · เดือนไม่มีข้อมูล = 0 */
  heightRatio: number;
  /** 0.35–1.0 (R31.8) · เดือนไม่มีข้อมูล = 0 (ไม่มีแท่ง) */
  opacity: number;
}

export interface ExpenseSixMonths {
  months: ExpenseMonth[];
  countedMonths: number;
  /** null = ไม่มีเดือนที่นับ (ไม่แสดงค่าเฉลี่ย) */
  average: number | null;
}

const OPACITY_MIN = 0.35;

function toSafe(value: bigint, what: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} เกินช่วงปลอดภัย`);
  return n;
}

/**
 * สรุปเดือนที่ให้มา (เรียงเก่า → ใหม่) ตาม R31.3–R31.8
 * firstMonth = เดือนของรายการแรกของผู้ใช้ ('YYYY-MM' · null = ยังไม่มีรายการ) · currentMonth = เดือนปัจจุบันตามเวลาไทย
 */
export function summarizeExpenseMonths(rows: readonly MonthTotals[], opts: { firstMonth: string | null; currentMonth: string }): ExpenseSixMonths {
  for (const r of rows) {
    if (!Number.isSafeInteger(r.expense) || !Number.isSafeInteger(r.income) || !Number.isSafeInteger(r.net)) {
      throw new RangeError('ยอดรายเดือนต้องเป็นจำนวนเต็มสตางค์ที่ปลอดภัย');
    }
  }
  // ยังไม่มีรายการเลย = ไม่มีข้อมูลทุกเดือน (แบบเดียวกับเดือนก่อนรายการแรก R31.4) · เดือนหลังเดือนปัจจุบันยังไม่เกิด = ไม่มีข้อมูล
  const stateOf = (month: string): ExpenseMonthState => {
    if (opts.firstMonth === null || month < opts.firstMonth || month > opts.currentMonth) return 'no-data';
    if (month === opts.currentMonth) return 'unfinished';
    return 'counted';
  };
  const states = rows.map((r) => stateOf(r.month));
  const counted = rows.filter((_, i) => states[i] === 'counted');

  // R31.6 ค่าเฉลี่ยของเดือนที่นับ ปัดครั้งเดียว
  let average: bigint | null = null;
  if (counted.length > 0) {
    const sum = counted.reduce((acc, r) => acc + BigInt(r.expense), 0n);
    average = roundHalfUpBig(sum, BigInt(counted.length));
  }

  // R31.5 ป้าย: ต้องมีเดือนที่นับ ≥ 2 และไม่เท่ากันทุกเดือน · ยอดเท่ากัน = เดือนใหม่กว่า (วนจากเก่าไปใหม่ใช้ >= / <=)
  let maxIdx = -1;
  let minIdx = -1;
  if (counted.length >= 2 && counted.some((r) => r.expense !== counted[0]!.expense)) {
    rows.forEach((r, i) => {
      if (states[i] !== 'counted') return;
      if (maxIdx < 0 || r.expense >= rows[maxIdx]!.expense) maxIdx = i;
      if (minIdx < 0 || r.expense <= rows[minIdx]!.expense) minIdx = i;
    });
  }

  // R31.8 หน้าตา: เทียบทุกแท่งที่แสดง (นับ + ยังไม่จบ)
  const shown = rows.filter((_, i) => states[i] !== 'no-data').map((r) => r.expense);
  const maxShown = shown.length ? Math.max(...shown) : 0;
  const minShown = shown.length ? Math.min(...shown) : 0;

  const months = rows.map((r, i): ExpenseMonth => {
    const state = states[i]!;
    let diffFromAverage: number | null = null;
    let diffBps: number | null = null;
    if (state === 'counted' && average !== null) {
      const diff = BigInt(r.expense) - average;
      diffFromAverage = toSafe(diff, 'ส่วนต่างจากค่าเฉลี่ย');
      if (average > 0n) diffBps = toSafe(roundHalfUpBig(diff * 10_000n, average), 'ร้อยละ');
    }
    const label = i === maxIdx ? 'max' : i === minIdx ? 'min' : null;
    const heightRatio = state === 'no-data' || maxShown <= 0 ? 0 : Math.max(0, r.expense) / maxShown;
    const opacity = state === 'no-data' ? 0 : maxShown === minShown ? 1 : OPACITY_MIN + (1 - OPACITY_MIN) * ((r.expense - minShown) / (maxShown - minShown));
    return { ...r, state, diffFromAverage, diffBps, label, heightRatio, opacity };
  });

  return { months, countedMonths: counted.length, average: average === null ? null : toSafe(average, 'ค่าเฉลี่ย') };
}

function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

function lastDay(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/**
 * 6 เดือนปฏิทินที่ลงท้ายด้วยเดือนที่กำลังดู (R31.2) · ยอดต่อเดือนจาก periodTotals สกุล THB ตัวเดียวกับการ์ด "รายจ่ายเดือนนี้" (R31.1)
 * today = 'YYYY-MM-DD' ตามเวลาไทย · เดือนที่ยังไม่จบนับยอดถึงวันนี้ (R31.3) · เดือนอื่นนับทั้งเดือน
 * ยอดเกินช่วงปลอดภัย = RangeError (มาจาก periodTotals)
 */
export function expenseSixMonths(accounts: readonly Account[], entries: readonly Entry[], viewMonth: string, today: string): ExpenseSixMonths {
  const currentMonth = today.slice(0, 7);
  let firstMonth: string | null = null;
  for (const entry of entries) {
    const m = entry.date.slice(0, 7);
    if (firstMonth === null || m < firstMonth) firstMonth = m;
  }
  const rows: MonthTotals[] = [];
  for (let k = 5; k >= 0; k -= 1) {
    const month = shiftMonth(viewMonth, -k);
    const to = month === currentMonth ? today : lastDay(month);
    const t = periodTotals(accounts, entries, { from: `${month}-01`, to }, 'THB');
    rows.push({ month, income: t.income, expense: t.expense, net: t.net });
  }
  return summarizeExpenseMonths(rows, { firstMonth, currentMonth });
}
