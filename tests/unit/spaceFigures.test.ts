import { describe, expect, it } from 'vitest';
import { budgetUsage, categoryStars, crossedGoal, goalProgressBps, isSavingsReached, monthSpendRange } from '../../src/domain/ledger/spaceFigures';
import { createEntry } from '../../src/domain/ledger/entry';
import type { Account, Entry } from '../../src/domain/ledger/types';

/** R33.1, R33.2, R33.4 (ตัวอย่างใน docs/proposals/R33-ledger-space.md) · ข้อมูลสมมติ */
describe('isSavingsReached / crossedGoal (R33.1)', () => {
  it('เป้า 0 หรือไม่ตั้ง = ไม่ถึงเป้าเสมอ (ไม่ฉลอง)', () => {
    expect(isSavingsReached(1_000_000, 0)).toBe(false);
    expect(isSavingsReached(1_000_000, undefined)).toBe(false);
    expect(crossedGoal(0, 1_000_000, 0)).toBe(false);
  });
  it('net เท่าเป้าพอดี = ถึงเป้า · ขาด 1 สตางค์ = ยังไม่ถึง · net ติดลบ = ไม่ถึง', () => {
    expect(isSavingsReached(500_000, 500_000)).toBe(true);
    expect(isSavingsReached(499_999, 500_000)).toBe(false);
    expect(isSavingsReached(-100, 500_000)).toBe(false);
  });
  it('ข้ามเป้า = ก่อน < เป้า และหลัง ≥ เป้า เท่านั้น (อยู่ฝั่งเดิม ไม่ฉลอง)', () => {
    expect(crossedGoal(499_999, 500_000, 500_000)).toBe(true);
    expect(crossedGoal(500_000, 600_000, 500_000)).toBe(false); // ถึงอยู่แล้ว
    expect(crossedGoal(100, 200, 500_000)).toBe(false); // ยังไม่ถึง
    expect(crossedGoal(600_000, 100, 500_000)).toBe(false); // ถอยลง ไม่ฉลอง
  });
});

describe('goalProgressBps (R33.1)', () => {
  it('เป้า 0/ไม่ตั้ง = 0 · net ติดลบ/0 = 0 (ไม่มี -0)', () => {
    expect(goalProgressBps(100, 0)).toBe(0);
    expect(goalProgressBps(100, undefined)).toBe(0);
    expect(goalProgressBps(-100, 500)).toBe(0);
    expect(Object.is(goalProgressBps(-0, 500), 0)).toBe(true);
  });
  it('ปัดครึ่งออกจากศูนย์และจำกัดไม่เกิน 10000', () => {
    expect(goalProgressBps(1, 3)).toBe(3333);
    expect(goalProgressBps(2, 3)).toBe(6667);
    expect(goalProgressBps(500_000, 500_000)).toBe(10000);
    expect(goalProgressBps(900_000, 500_000)).toBe(10000);
  });
  it('ยอดใหญ่ใกล้ขีดจำกัดไม่ล้น (ไม่คูณด้วย number)', () => {
    const big = Number.MAX_SAFE_INTEGER;
    expect(goalProgressBps(big, big)).toBe(10000);
    expect(goalProgressBps(Math.floor(big / 2), big)).toBe(5000);
  });
});

describe('budgetUsage (R33.2)', () => {
  it('ใช้ไป -0 = 0 · งบ 1 สตางค์ · ใช้ไปใหญ่สุด ไม่ล้น', () => {
    expect(Object.is(budgetUsage(-0, 1000)!.spent, 0)).toBe(true);
    expect(budgetUsage(1, 1)).toMatchObject({ bps: 10000, over90: true, overBy: 0 });
    expect(budgetUsage(Number.MAX_SAFE_INTEGER, 1)!.overBy).toBe(Number.MAX_SAFE_INTEGER - 1);
  });
  it('งบ 0 หรือไม่ตั้ง = null (ไม่หาร)', () => {
    expect(budgetUsage(1_000, 0)).toBeNull();
    expect(budgetUsage(1_000, undefined)).toBeNull();
  });
  it('ใช้ไป 0 = 0 bps · ค่าติดลบนับเป็น 0', () => {
    expect(budgetUsage(0, 1_200_000)).toMatchObject({ bps: 0, over90: false, overBy: 0 });
    expect(budgetUsage(-500, 1_200_000)).toMatchObject({ spent: 0, bps: 0 });
  });
  it('ใช้ 10,800.01 จากงบ 12,000.00 = 9000 bps แต่เกิน 90% (เทียบจำนวนเต็ม)', () => {
    const u = budgetUsage(1_080_001, 1_200_000)!;
    expect(u.bps).toBe(9000);
    expect(u.over90).toBe(true);
  });
  it('ใช้ 10,800.00 จากงบ 12,000.00 = 90% พอดี ไม่เกิน', () => {
    expect(budgetUsage(1_080_000, 1_200_000)!.over90).toBe(false);
  });
  it('ปัดครึ่งออกจากศูนย์: 1 จาก 3 = 3333 bps · 2 จาก 3 = 6667 · 1 จาก 20000 = 1 (0.5 ปัดขึ้น)', () => {
    expect(budgetUsage(1, 3)!.bps).toBe(3333);
    expect(budgetUsage(2, 3)!.bps).toBe(6667);
    expect(budgetUsage(1, 20_000)!.bps).toBe(1);
  });
  it('ใช้เกินงบ: bps เกิน 10000 และบอกส่วนเกินเป็นสตางค์', () => {
    expect(budgetUsage(1_500_000, 1_200_000)).toMatchObject({ bps: 12500, overBy: 300_000, over90: true });
  });
  it('ยอดใหญ่ใกล้ขีดจำกัด ไม่ล้น (BigInt)', () => {
    const big = Number.MAX_SAFE_INTEGER;
    expect(budgetUsage(big, big)!.bps).toBe(10000);
  });
});

const accounts: Account[] = [
  { id: 'cash', type: 'asset', name: 'เงินสด', currency: 'THB' },
  { id: 'usd', type: 'asset', name: 'USD', currency: 'USD' },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i): Account => ({ id: `c${i}`, type: 'expense', name: `หมวด${String(i).padStart(2, '0')}`, currency: 'THB' })),
  { id: 'usd-exp', type: 'expense', name: 'USD exp', currency: 'USD' },
];
let seq = 0;
const e = (date: string, lines: [string, number][]): Entry => {
  seq += 1;
  return createEntry(accounts, { id: `s${seq}`, date, memo: '', source: 'manual', lines: lines.map(([accountId, amount]) => ({ accountId, amount })) });
};
const spend = (cat: string, amount: number, date = '2026-11-10'): Entry => e(date, [[cat, amount], ['cash', -amount]]);
const range = { from: '2026-11-01', to: '2026-11-30' };

describe('categoryStars (R33.4)', () => {
  it('ไม่มีรายจ่าย = ไม่มีดาว', () => {
    expect(categoryStars(accounts, [], range)).toEqual([]);
  });
  it('เรียงยอดมากไปน้อย · สัดส่วนปัดครั้งเดียวไม่บังคับรวม 100%', () => {
    const stars = categoryStars(accounts, [spend('c1', 1), spend('c2', 1), spend('c3', 1)], range);
    expect(stars.map((s) => s.shareBps)).toEqual([3333, 3333, 3333]); // รวม 9999 ได้
  });
  it('ยอดเท่ากัน = ชื่อแล้วรหัส · ไม่ขึ้นกับลำดับรายการ', () => {
    const a = categoryStars(accounts, [spend('c2', 100), spend('c1', 100)], range);
    const b = categoryStars(accounts, [spend('c1', 100), spend('c2', 100)], range);
    expect(a.map((s) => s.name)).toEqual(['หมวด01', 'หมวด02']);
    expect(b).toEqual(a);
  });
  it('เงินคืนหักเฉพาะหมวดของมัน · หมวดที่สุทธิ 0 หรือติดลบไม่มีดาวและไม่อยู่ในฐาน', () => {
    const list = [spend('c1', 300), spend('c2', 100), e('2026-11-11', [['cash', 150], ['c2', -150]]), spend('c3', 100), e('2026-11-12', [['cash', 100], ['c3', -100]])];
    const stars = categoryStars(accounts, list, range);
    expect(stars.map((s) => [s.name, s.amount, s.shareBps])).toEqual([['หมวด01', 300, 10000]]);
  });
  it('เกิน 8 หมวด: ดาว 7 ดวง + "อื่นๆ" รวมสตางค์ของที่เหลือแล้วปัดครั้งเดียว (ไม่บวก bps ที่ปัดแล้ว)', () => {
    const list = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => spend(`c${i}`, i === 1 ? 1000 : 1)); // c1 = 1000, ที่เหลือ 9 หมวด หมวดละ 1
    const stars = categoryStars(accounts, list, range);
    expect(stars).toHaveLength(8);
    const other = stars[7]!;
    expect(other.other).toBe(true);
    expect(other.name).toBe('อื่นๆ');
    expect(other.accountIds).toHaveLength(3); // 10 หมวด − ดาวเดี่ยว 7 = 3 หมวดที่ถูกรวม
    expect(other.amount).toBe(3);
    expect(other.shareBps).toBe(Math.round((3 * 10000) / 1009)); // 3×10000/1009 = 29.73 → 30
  });
  it('พอดี 8 หมวด = ดาวเดี่ยว 8 ดวงไม่มี "อื่นๆ" · 9 หมวด = 7 ดวง + อื่นๆ (รวม 2 หมวด)', () => {
    const eight = categoryStars(accounts, [1, 2, 3, 4, 5, 6, 7, 8].map((i) => spend(`c${i}`, 10 * i)), range);
    expect(eight).toHaveLength(8);
    expect(eight.some((s) => s.other)).toBe(false);
    const nine = categoryStars(accounts, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => spend(`c${i}`, 10 * i)), range);
    expect(nine).toHaveLength(8);
    expect(nine[7]).toMatchObject({ other: true, amount: 10 + 20, accountIds: ['c2', 'c1'] });
  });
  it('ไม่นับสกุลอื่นและนอกช่วง', () => {
    const list = [e('2026-11-10', [['usd-exp', 999], ['usd', -999]]), spend('c1', 5, '2026-10-31'), spend('c1', 7)];
    const stars = categoryStars(accounts, list, range);
    expect(stars.map((s) => s.amount)).toEqual([7]);
  });
  it('ยอดเกินช่วงปลอดภัย = RangeError', () => {
    expect(() => categoryStars(accounts, [spend('c1', Number.MAX_SAFE_INTEGER), spend('c1', 5)], range)).toThrow(RangeError);
  });
});

describe('monthSpendRange (R31.3)', () => {
  it('เดือนปัจจุบันนับถึงวันนี้ · เดือนอื่นทั้งเดือน (วันสิ้นเดือน)', () => {
    expect(monthSpendRange('2026-11', '2026-11-20')).toEqual({ from: '2026-11-01', to: '2026-11-20' });
    expect(monthSpendRange('2026-10', '2026-11-20')).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(monthSpendRange('2028-02', '2028-03-01')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthSpendRange('2026-02', '2026-03-01')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    // ข้ามเที่ยงคืนเวลาไทย: วันที่ 30 พ.ย. → 1 ธ.ค. เดือน พ.ย. กลายเป็นเดือนที่ผ่านมาแล้ว นับทั้งเดือน
    expect(monthSpendRange('2026-11', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthSpendRange('2026-11', '2026-12-01')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthSpendRange('2026-12', '2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-01' });
  });
});
