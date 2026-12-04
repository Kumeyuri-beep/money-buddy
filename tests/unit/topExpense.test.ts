import { describe, expect, it } from 'vitest';
import { createEntry } from '../../src/domain/ledger/entry';
import { flowEntryCounts, topExpenseAccount } from '../../src/domain/ledger/topExpense';
import type { Account, Entry } from '../../src/domain/ledger/types';

/** หมวดรายจ่ายที่ใช้มากสุด + จำนวนรายการรายรับ/รายจ่าย (home v2 · หลัง money-auditor H1/M2/M3) · ข้อมูลสมมติ */
const accounts: Account[] = [
  { id: 'cash', type: 'asset', name: 'เงินสด', currency: 'THB' },
  { id: 'usd', type: 'asset', name: 'USD', currency: 'USD' },
  { id: 'salary', type: 'income', name: 'เงินเดือน', currency: 'THB' },
  { id: 'food', type: 'expense', name: 'อาหาร', currency: 'THB' },
  { id: 'travel', type: 'expense', name: 'เดินทาง', currency: 'THB' },
  { id: 'shop', type: 'expense', name: 'ช้อปปิ้ง', currency: 'THB' },
  { id: 'other', type: 'expense', name: 'อื่นๆ', currency: 'THB' },
  { id: 'sso', type: 'expense', name: 'ประกันสังคม', currency: 'THB' },
  { id: 'usd-exp', type: 'expense', name: 'USD exp', currency: 'USD' },
];
let seq = 0;
const e = (date: string, lines: [string, number][]): Entry => {
  seq += 1;
  return createEntry(accounts, { id: `t${seq}`, date, memo: '', source: 'manual', lines: lines.map(([accountId, amount]) => ({ accountId, amount })) });
};
const range = { from: '2026-12-01', to: '2026-12-31' };

describe('topExpenseAccount', () => {
  it('รายรับสูงมาก หมวดเล็กกว่า 4% ของรายรับก็ยังเป็นหมวดมากสุดได้ (ไม่ใช้เกณฑ์ของ Sankey)', () => {
    const list = [e('2026-12-01', [['cash', 3_000_000], ['salary', -3_000_000]]), e('2026-12-02', [['food', 100_000], ['cash', -100_000]])];
    expect(topExpenseAccount(accounts, list, range)).toEqual({ name: 'อาหาร', amount: 100_000, shareBps: 10000 });
  });
  it('บัญชีชื่อ "อื่นๆ" ใหญ่สุด = ได้ "อื่นๆ" (ไม่ข้ามไปอันดับสอง)', () => {
    const list = [e('2026-12-02', [['other', 500_000], ['cash', -500_000]]), e('2026-12-02', [['food', 300_000], ['cash', -300_000]])];
    expect(topExpenseAccount(accounts, list, range)).toEqual({ name: 'อื่นๆ', amount: 500_000, shareBps: 6250 });
  });
  it('เงินคืนของหมวดหนึ่งไม่ไปหักหมวดอื่น · ฐานร้อยละ = ผลรวมหมวดที่ยอดสุทธิเป็นบวก', () => {
    const list = [
      e('2026-12-02', [['food', 100_000], ['cash', -100_000]]),
      e('2026-12-02', [['travel', 80_000], ['cash', -80_000]]),
      e('2026-12-03', [['cash', 50_000], ['shop', -50_000]]), // คืนของ ช้อปปิ้งสุทธิ −500
    ];
    // อาหาร 100,000 ÷ (100,000 + 80,000) = 5555.5… → 5556
    expect(topExpenseAccount(accounts, list, range)).toEqual({ name: 'อาหาร', amount: 100_000, shareBps: 5556 });
  });
  it('เท่ากัน: เลือกตามชื่อ (ผลคงที่) · ไม่นับสกุลอื่น/นอกช่วง · ไม่มีรายจ่ายบวก = null', () => {
    const tie = [e('2026-12-02', [['travel', 100], ['cash', -100]]), e('2026-12-02', [['food', 100], ['cash', -100]])];
    expect(topExpenseAccount(accounts, tie, range)?.name).toBe('เดินทาง'.localeCompare('อาหาร', 'th') < 0 ? 'เดินทาง' : 'อาหาร');
    expect(topExpenseAccount(accounts, [e('2026-12-02', [['usd-exp', 999], ['usd', -999]]), e('2026-11-30', [['food', 5], ['cash', -5]])], range)).toBeNull();
    expect(topExpenseAccount(accounts, [e('2026-12-03', [['cash', 10], ['shop', -10]])], range)).toBeNull();
    expect(topExpenseAccount(accounts, [], range)).toBeNull();
  });
  it('ชื่อซ้ำ ยอดเท่ากัน: เลือกตามรหัสบัญชี ไม่ขึ้นกับลำดับรายการ', () => {
    const accs: Account[] = [...accounts, { id: 'food2', type: 'expense', name: 'อาหาร', currency: 'THB' }];
    const mk = (id: string, acc: string): Entry => createEntry(accs, { id, date: '2026-12-02', memo: '', source: 'manual', lines: [{ accountId: acc, amount: 100 }, { accountId: 'cash', amount: -100 }] });
    const a = topExpenseAccount(accs, [mk('x1', 'food2'), mk('x2', 'food')], range);
    const b = topExpenseAccount(accs, [mk('x2', 'food'), mk('x1', 'food2')], range);
    expect(a).toEqual(b);
    expect(a?.shareBps).toBe(5000);
  });
  it('ขอบ: 1 สตางค์ · วันสิ้นเดือน', () => {
    expect(topExpenseAccount(accounts, [e('2026-12-31', [['food', 1], ['cash', -1]])], range)).toEqual({ name: 'อาหาร', amount: 1, shareBps: 10000 });
  });
});

describe('flowEntryCounts', () => {
  it('รายการผสม (เงินเดือนหักประกันสังคม) นับทั้งรายรับและรายจ่าย · โอน/สกุลอื่น/นอกช่วงไม่นับ', () => {
    const list = [
      e('2026-12-01', [['cash', 2_925_000], ['sso', 75_000], ['salary', -3_000_000]]),
      e('2026-12-02', [['food', 100], ['cash', -100]]),
      e('2026-12-02', [['usd-exp', 1], ['usd', -1]]),
      e('2026-11-30', [['food', 100], ['cash', -100]]),
    ];
    expect(flowEntryCounts(accounts, list, range)).toEqual({ income: 1, expense: 2 });
    expect(flowEntryCounts(accounts, [], range)).toEqual({ income: 0, expense: 0 });
  });
});
