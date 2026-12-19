import { roundHalfUpBig } from '../money/round';
import { safeAdd } from '../money/safe';
import { isInvestResultAccount } from './accountKind';
import { indexAccounts } from './entry';
import type { Account, Currency, Entry } from './types';

/**
 * ตัวเลขแสดงผลของหน้ารายรับ-รายจ่ายธีมอวกาศ (R33) · คำนวณสด ไม่ลงสมุด ไม่เก็บเป็นยอด (R16)
 * สตางค์จำนวนเต็ม · เทียบ/ปัดด้วย BigInt กันล้นช่วงปลอดภัย · THB อย่างเดียว (R3) · ไม่นับบัญชีผลลงทุน (R17)
 */
const BPS = 10_000n;

/** R33.1 ถึงเป้า: เป้า > 0 และ net ≥ เป้า (เป้าไม่ตั้ง/0 = ไม่มีเป้า) */
export function isSavingsReached(net: number, goal: number | undefined): boolean {
  return goal !== undefined && goal > 0 && net >= goal;
}

/** R33.1 ข้ามเป้าจากการบันทึก/แก้ครั้งหนึ่ง: ก่อน < เป้า และหลัง ≥ เป้า */
export function crossedGoal(netBefore: number, netAfter: number, goal: number | undefined): boolean {
  return !isSavingsReached(netBefore, goal) && isSavingsReached(netAfter, goal);
}

/** ความคืบหน้าเป้าออม bps (0–10000) = net ÷ เป้า ปัดครึ่งออกจากศูนย์ (R8) · net ติดลบนับเป็น 0 · เป้าไม่ตั้ง/0 = 0 · ใช้ BigInt กันล้น */
export function goalProgressBps(net: number, goal: number | undefined): number {
  if (goal === undefined || goal <= 0 || net <= 0) return 0;
  const bps = Number(roundHalfUpBig(BigInt(net) * BPS, BigInt(goal)));
  return bps > 10_000 ? 10_000 : bps;
}

export interface BudgetUsage {
  /** ใช้ไป (สตางค์ ค่าติดลบนับเป็น 0) */
  spent: number;
  budget: number;
  /** สัดส่วนใช้ไป bps ปัดครึ่งออกจากศูนย์ (R8) เกิน 10000 ได้ */
  bps: number;
  /** เกิน 90% เทียบจำนวนเต็ม ใช้ไป × 10 > งบ × 9 (ไม่ใช้ bps ที่ปัดแล้ว) */
  over90: boolean;
  /** ส่วนที่เกินงบ (สตางค์ 0 ถ้าไม่เกิน) */
  overBy: number;
}

/** R33.2 งบเป็น 0 หรือไม่ตั้ง = null (ไม่หาร ไม่แสดงหลุมดำ) */
export function budgetUsage(spentRaw: number, budget: number | undefined): BudgetUsage | null {
  if (budget === undefined || budget <= 0) return null;
  const spent = spentRaw <= 0 ? 0 : spentRaw; // รวม -0 → 0
  const s = BigInt(spent);
  const b = BigInt(budget);
  return {
    spent,
    budget,
    bps: Number(roundHalfUpBig(s * BPS, b)),
    over90: s * 10n > b * 9n,
    overBy: spent > budget ? spent - budget : 0,
  };
}

/** ช่วงวันที่ของ "ใช้ไป" (R31.3): เดือนปัจจุบันนับถึงวันนี้ · เดือนอื่นทั้งเดือน (month = 'YYYY-MM' · today = 'YYYY-MM-DD' เวลาไทย) */
export function monthSpendRange(month: string, today: string): { from: string; to: string } {
  const from = `${month}-01`;
  if (today.slice(0, 7) === month) return { from, to: today };
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from, to: `${month}-${String(last).padStart(2, '0')}` };
}

export interface CategoryStar {
  /** รหัสบัญชี หรือ 'other' สำหรับดาว "อื่นๆ" */
  key: string;
  name: string;
  /** ยอดสุทธิ (สตางค์) ของหมวด หรือผลรวมของหมวดที่รวม */
  amount: number;
  shareBps: number;
  /** บัญชีที่ดาวนี้แทน (ดาวเดี่ยว = 1 · "อื่นๆ" = ทุกหมวดที่ถูกรวม ใช้กรองตอนกดดาว) */
  accountIds: string[];
  other: boolean;
}

/**
 * R33.4 ดาวหมวด: ยอดหมวด = ยอดสุทธิของบัญชีรายจ่าย (เงินคืนหักเฉพาะหมวดของมัน) · ฐาน = ผลรวมของหมวดที่สุทธิเป็นบวก
 * เรียงยอดมากไปน้อย เท่ากัน = ชื่อภาษาไทยแล้วรหัสบัญชี · ไม่เกิน maxStars ดวงรวม "อื่นๆ" (เกิน → ดาวเดี่ยว maxStars−1 + "อื่นๆ")
 * "อื่นๆ" คิดสัดส่วนจากผลรวมสตางค์แล้วปัดครั้งเดียว · ผลรวมสัดส่วนไม่บังคับ 100%
 */
export function categoryStars(
  accounts: readonly Account[],
  entries: readonly Entry[],
  range: { from: string; to: string },
  maxStars = 8,
  currency: Currency = 'THB',
): CategoryStar[] {
  const byId = indexAccounts(accounts);
  const sums = new Map<string, number>();
  for (const entry of entries) {
    if (entry.date < range.from || entry.date > range.to) continue;
    for (const line of entry.lines) {
      const account = byId.get(line.accountId);
      if (!account || account.type !== 'expense' || account.currency !== currency || isInvestResultAccount(account)) continue;
      sums.set(account.id, safeAdd(sums.get(account.id) ?? 0, line.amount));
    }
  }
  const cats = [...sums]
    .filter(([, amount]) => amount > 0)
    .map(([id, amount]) => ({ id, amount, name: byId.get(id)?.name ?? '' }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'th') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let base = 0;
  for (const c of cats) base = safeAdd(base, c.amount);
  if (cats.length === 0) return [];
  const share = (amount: number) => Number(roundHalfUpBig(BigInt(amount) * BPS, BigInt(base)));
  const single = (c: (typeof cats)[number]): CategoryStar => ({ key: c.id, name: c.name, amount: c.amount, shareBps: share(c.amount), accountIds: [c.id], other: false });
  if (cats.length <= maxStars) return cats.map(single);
  const head = cats.slice(0, maxStars - 1);
  const rest = cats.slice(maxStars - 1);
  let otherAmount = 0;
  for (const c of rest) otherAmount = safeAdd(otherAmount, c.amount);
  return [...head.map(single), { key: 'other', name: 'อื่นๆ', amount: otherAmount, shareBps: share(otherAmount), accountIds: rest.map((c) => c.id), other: true }];
}
