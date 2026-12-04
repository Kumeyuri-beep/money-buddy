import { periodTotals } from '../domain/ledger/balance';
import { ratioBps } from '../domain/ledger/overview';
import { flowEntryCounts, topExpenseAccount } from '../domain/ledger/topExpense';
import type { Account, Entry } from '../domain/ledger/types';
import type { FinanceSettings } from '../domain/bills/settings';
import { buildOutgoingSplit } from './billsOverview';

/**
 * การ์ด Bento ของหน้าภาพรวม v2 บนคอม (home v2 PR 2 · docs/design/home-v2/README.md)
 * ไม่มีสูตรเงินของตัวเอง: รายรับ/รายจ่ายจาก periodTotals (R4) · งบจาก buildOutgoingSplit · หมวดเด่นและจำนวนรายการจาก domain/ledger/topExpense · ร้อยละจาก ratioBps (R8)
 * สตางค์จำนวนเต็มเสมอ (R1) · เฉพาะ THB (R3) · ไม่แตะ DOM/ฐานข้อมูล
 */
export interface HomeBento {
  /** 'YYYY-MM' ที่กำลังดู */
  month: string;
  /** วันที่นับถึง: วันนี้ (เดือนปัจจุบัน) หรือวันสิ้นเดือน (เดือนก่อน) */
  asOf: string;
  isCurrentMonth: boolean;
  /** total ไม่ติดลบ · returnExcess = คืนรายรับมากกว่ารับในเดือน (รายรับสุทธิติดลบ) ไม่เช่นนั้น 0 (เจ้าของสั่ง 5 ธ.ค. 2569 ข้อ N) */
  income: { total: number; count: number; returnExcess: number };
  /** total ไม่ติดลบ (เหมือนการ์ดงบ/Sankey) · refundExcess = คืนเงินมากกว่าจ่ายในเดือน (รายจ่ายสุทธิติดลบ) ไม่เช่นนั้น 0 */
  expense: { total: number; count: number; refundExcess: number };
  /** ยอดคงเหลือของเดือน = รายรับ − รายจ่าย (ติดลบได้) */
  net: number;
  /** null = ยังไม่ตั้งเป้างบ · usedBps null = เป้างบ 0 (หารไม่ได้) · nearLimit = ใช้เกิน 90% ของเป้า */
  /** barBps = ความยาวแถบ 0–10000 (ค่าหน้าตา: เป้า 0 + ใช้ไปแล้ว = เต็ม · ยังไม่ใช้ = 0) */
  budget: null | { limit: number; used: number; usedBps: number | null; barBps: number; over: number; nearLimit: boolean };
  /** หมวดรายจ่ายที่ใช้มากสุดของเดือน (สัดส่วนเทียบรายจ่ายรวม) · ไม่มีรายจ่าย = null */
  topCategory: null | { name: string; amount: number; shareOfExpenseBps: number };
}

const LAST_DAY = (month: string): string => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(days).padStart(2, '0')}`;
};

/** เลื่อนเดือน 'YYYY-MM' ไปข้างหน้า/ถอยหลัง n เดือน */
export function shiftHomeMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** ขอบของปุ่มเดือนก่อน/ถัดไป: ย้อนได้ถึงเดือนของรายการแรกที่ไม่เกินวันนี้ · ไปข้างหน้าไม่เกินเดือนนี้ */
export function homeMonthBounds(entries: readonly Entry[], today: string): { min: string; max: string } {
  const max = today.slice(0, 7);
  let min = max;
  for (const entry of entries) {
    if (entry.date <= today && entry.date.slice(0, 7) < min) min = entry.date.slice(0, 7);
  }
  return { min, max };
}

export function buildHomeBento(accounts: readonly Account[], entries: readonly Entry[], settings: FinanceSettings, month: string, today: string): HomeBento {
  const isCurrentMonth = month === today.slice(0, 7);
  const asOf = isCurrentMonth ? today : LAST_DAY(month);
  const range = { from: `${month}-01`, to: asOf };
  const totals = periodTotals(accounts, entries, range, 'THB');

  // จำนวนรายการนับเฉพาะรายการที่มีบรรทัดรายรับ/รายจ่ายสกุล THB (ตรงกับยอดที่แสดง R3) · รายการผสมนับทั้งสองฝั่ง
  const counts = flowEntryCounts(accounts, entries, range, 'THB');

  const split = buildOutgoingSplit(accounts, entries, settings, asOf);
  const budget =
    split.budget === null
      ? null
      : (() => {
          const usedBps = split.budget.limit > 0 ? ratioBps(split.total, split.budget.limit) : null;
          return {
            limit: split.budget.limit,
            used: split.total,
            usedBps,
            barBps: Math.min(10000, usedBps ?? (split.total > 0 ? 10000 : 0)),
            over: split.budget.over,
            // เกิน 90% เทียบด้วย BigInt (ใช้ไป × 10 > เป้า × 9) ไม่ผ่านร้อยละที่ปัดแล้ว และไม่ล้นช่วงปลอดภัย
            nearLimit: BigInt(split.total) * 10n > BigInt(split.budget.limit) * 9n,
          };
        })();

  const top = topExpenseAccount(accounts, entries, range, 'THB');
  const topCategory = top === null ? null : { name: top.name, amount: top.amount, shareOfExpenseBps: top.shareBps };

  return {
    month,
    asOf,
    isCurrentMonth,
    // รายรับสุทธิติดลบ (คืนรายรับมากกว่ารับ) แสดงเป็น 0 และบอกส่วนเกินแยก แบบเดียวกับรายจ่าย (ข้อ N)
    income: { total: Math.max(0, totals.income), count: counts.income, returnExcess: Math.max(0, -totals.income) },
    // รายจ่ายสุทธิติดลบ (คืนเงินมากกว่าจ่าย) แสดงเป็น 0 และบอกส่วนเกินแยก (เจ้าของสั่ง 4 ธ.ค. 2569 ข้อ K) · net ยังเป็นรายรับ − รายจ่ายจริง (R4)
    expense: { total: Math.max(0, totals.expense), count: counts.expense, refundExcess: Math.max(0, -totals.expense) },
    net: totals.net,
    budget,
    topCategory,
  };
}

export type HomeBentoResult = { ok: true; bento: HomeBento } | { ok: false; reason: 'out-of-range' };

/** ดักเฉพาะ RangeError (ยอดเกินช่วงปลอดภัย R1) · error ชนิดอื่นโยนต่อให้ ErrorBoundary */
export function tryBuildHomeBento(accounts: readonly Account[], entries: readonly Entry[], settings: FinanceSettings, month: string, today: string): HomeBentoResult {
  try {
    return { ok: true, bento: buildHomeBento(accounts, entries, settings, month, today) };
  } catch (e) {
    if (e instanceof RangeError) return { ok: false, reason: 'out-of-range' };
    throw e;
  }
}
