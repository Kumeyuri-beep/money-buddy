import { safeAdd } from '../money/safe';
import { isInvestResultAccount } from './accountKind';
import { indexAccounts } from './entry';
import { ratioBps } from './overview';
import type { Account, Currency, Entry } from './types';

interface DateRange {
  from: string;
  to: string;
}

/**
 * หมวดรายจ่ายที่ใช้มากสุดในช่วงวันที่ (home v2 "หมวดที่ใช้มากสุด")
 * ยอดของแต่ละหมวด = ยอดสุทธิของบัญชีนั้นเอง (เงินคืนหักเฉพาะหมวดของมัน) · ไม่ใช้เกณฑ์รวม "อื่นๆ" ของ Sankey
 * ร้อยละเทียบผลรวมของหมวดที่ยอดสุทธิเป็นบวก (ไม่เกิน 100%) ปัดด้วย ratioBps (R8) · สกุลเดียว (R3) · ไม่นับบัญชีผลลงทุน (R17)
 * เท่ากัน = เลือกตามลำดับชื่อภาษาไทย แล้วตามรหัสบัญชี (ผลคงที่ ไม่ขึ้นกับลำดับรายการ) · ไม่มีหมวดที่เป็นบวก = null
 */
export function topExpenseAccount(
  accounts: readonly Account[],
  entries: readonly Entry[],
  range: DateRange,
  currency: Currency = 'THB',
): { name: string; amount: number; shareBps: number } | null {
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
  let base = 0;
  let top: { id: string; name: string; amount: number } | null = null;
  for (const [id, amount] of sums) {
    if (amount <= 0) continue;
    base = safeAdd(base, amount);
    const name = byId.get(id)?.name ?? '';
    const order = top === null ? -1 : name.localeCompare(top.name, 'th') || (id < top.id ? -1 : id > top.id ? 1 : 0);
    if (top === null || amount > top.amount || (amount === top.amount && order < 0)) top = { id, name, amount };
  }
  return top === null ? null : { name: top.name, amount: top.amount, shareBps: ratioBps(top.amount, base) };
}

/** จำนวนรายการที่มีบรรทัดรายรับ / รายจ่าย (สกุลเดียว) ในช่วงวันที่ · รายการเดียวมีทั้งสองแบบ = นับทั้งสองฝั่ง */
export function flowEntryCounts(accounts: readonly Account[], entries: readonly Entry[], range: DateRange, currency: Currency = 'THB'): { income: number; expense: number } {
  const byId = indexAccounts(accounts);
  let income = 0;
  let expense = 0;
  for (const entry of entries) {
    if (entry.date < range.from || entry.date > range.to) continue;
    let hasIncome = false;
    let hasExpense = false;
    for (const line of entry.lines) {
      const account = byId.get(line.accountId);
      if (!account || account.currency !== currency || isInvestResultAccount(account)) continue;
      if (account.type === 'income') hasIncome = true;
      else if (account.type === 'expense') hasExpense = true;
    }
    if (hasIncome) income += 1;
    if (hasExpense) expense += 1;
  }
  return { income, expense };
}
