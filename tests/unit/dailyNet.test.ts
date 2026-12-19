import { describe, expect, it } from 'vitest';
import { dailyNets } from '../../src/domain/ledger/dailyNet';
import { periodTotals } from '../../src/domain/ledger/balance';
import { createEntry } from '../../src/domain/ledger/entry';
import type { Account, Entry } from '../../src/domain/ledger/types';

/** ยอดสุทธิรายวัน R33.3 (ตัวอย่าง ค1–ค4 ใน docs/proposals/R33-ledger-space.md) · ข้อมูลสมมติ */
const accounts: Account[] = [
  { id: 'cash', type: 'asset', name: 'เงินสด', currency: 'THB' },
  { id: 'bank', type: 'asset', name: 'ธนาคาร', currency: 'THB' },
  { id: 'usd', type: 'asset', name: 'USD', currency: 'USD' },
  { id: 'salary', type: 'income', name: 'เงินเดือน', currency: 'THB' },
  { id: 'food', type: 'expense', name: 'อาหาร', currency: 'THB' },
  { id: 'usd-exp', type: 'expense', name: 'USD exp', currency: 'USD' },
];
let seq = 0;
const e = (date: string, lines: [string, number][]): Entry => {
  seq += 1;
  return createEntry(accounts, { id: `d${seq}`, date, memo: '', source: 'manual', lines: lines.map(([accountId, amount]) => ({ accountId, amount })) });
};

describe('dailyNets (R33.3)', () => {
  it('ค1: รายรับ 1,200.00 · จ่าย 350.50 + 49.50 · คืนเงิน 10.00 · โอน 500.00 → +810.00 (โอนไม่นับ)', () => {
    const day = [
      e('2026-11-20', [['cash', 120_000], ['salary', -120_000]]),
      e('2026-11-20', [['food', 35_050], ['cash', -35_050]]),
      e('2026-11-20', [['food', 4_950], ['cash', -4_950]]),
      e('2026-11-20', [['cash', 1_000], ['food', -1_000]]),
      e('2026-11-20', [['bank', 50_000], ['cash', -50_000]]),
    ];
    expect(dailyNets(accounts, day)).toEqual(new Map([['2026-11-20', 81_000]]));
  });
  it('ค2: วันที่มีแต่โอน = 0 ไม่ใช่ -0', () => {
    const net = dailyNets(accounts, [e('2026-11-21', [['bank', 100], ['cash', -100]])]).get('2026-11-21');
    expect(Object.is(net, 0)).toBe(true);
  });
  it('ค3: ใช้จ่ายอย่างเดียว −49.50 · ค4: จ่าย 5.00 คืน 8.00 = +3.00', () => {
    expect(dailyNets(accounts, [e('2026-11-22', [['food', 4_950], ['cash', -4_950]])]).get('2026-11-22')).toBe(-4_950);
    const refund = [e('2026-11-23', [['food', 500], ['cash', -500]]), e('2026-11-23', [['cash', 800], ['food', -800]])];
    expect(dailyNets(accounts, refund).get('2026-11-23')).toBe(300);
  });
  it('ไม่รวมสกุลอื่น (R3) · แยกตามวัน · รายการว่าง = ไม่มีวัน', () => {
    const list = [e('2026-11-24', [['usd-exp', 999], ['usd', -999]]), e('2026-11-25', [['food', 100], ['cash', -100]])];
    const m = dailyNets(accounts, list);
    expect(m.get('2026-11-24')).toBe(0);
    expect(m.get('2026-11-25')).toBe(-100);
    expect(dailyNets(accounts, []).size).toBe(0);
  });
  it('ผลรวมยอดรายวันทุกวัน = net ของ periodTotals ช่วงเดียวกัน (R33.3)', () => {
    const list = [
      e('2026-11-01', [['cash', 300_000], ['salary', -300_000]]),
      e('2026-11-02', [['food', 12_345], ['cash', -12_345]]),
      e('2026-11-02', [['cash', 99], ['food', -99]]),
      e('2026-11-30', [['food', 1], ['cash', -1]]),
    ];
    const sum = [...dailyNets(accounts, list).values()].reduce((a, b) => a + b, 0);
    expect(sum).toBe(periodTotals(accounts, list, { from: '2026-11-01', to: '2026-11-30' }).net);
  });
  it('ยอดใหญ่เกินช่วงปลอดภัย = RangeError', () => {
    const big = [e('2026-11-26', [['food', Number.MAX_SAFE_INTEGER], ['cash', -Number.MAX_SAFE_INTEGER]]), e('2026-11-26', [['food', 5], ['cash', -5]])];
    expect(() => dailyNets(accounts, big)).toThrow(RangeError);
    const bigIncome = [e('2026-11-26', [['cash', Number.MAX_SAFE_INTEGER], ['salary', -Number.MAX_SAFE_INTEGER]]), e('2026-11-26', [['cash', 5], ['salary', -5]])];
    expect(() => dailyNets(accounts, bigIncome)).toThrow(RangeError);
  });
});
