import { describe, expect, it } from 'vitest';
import { createEntry } from '../../src/domain/ledger/entry';
import type { Account, Entry } from '../../src/domain/ledger/types';
import { buildHomeBento, homeMonthBounds, shiftHomeMonth, tryBuildHomeBento } from '../../src/app/homeBento';

/** home v2 PR 2: ตัวเลขการ์ด Bento ของเดือนที่กำลังดู · ข้อมูลสมมติ · ใช้ฟังก์ชัน domain เดิมเท่านั้น (R4/R8/R16) */
const accounts: Account[] = [
  { id: 'cash', type: 'asset', name: 'เงินสด', currency: 'THB', sortOrder: 0 },
  { id: 'bank', type: 'asset', name: 'ธนาคาร', currency: 'THB', sortOrder: 1 },
  { id: 'usd', type: 'asset', name: 'USD', currency: 'USD' },
  { id: 'salary', type: 'income', name: 'เงินเดือน', currency: 'THB' },
  { id: 'side', type: 'income', name: 'งานเสริม', currency: 'THB' },
  { id: 'food', type: 'expense', name: 'อาหาร', currency: 'THB' },
  { id: 'travel', type: 'expense', name: 'เดินทาง', currency: 'THB' },
  { id: 'usd-exp', type: 'expense', name: 'ค่าใช้จ่าย USD', currency: 'USD' },
];

let seq = 0;
function e(date: string, lines: [string, number][], source: Entry['source'] = 'manual'): Entry {
  seq += 1;
  return createEntry(accounts, { id: `e${seq}`, date, memo: '', source, lines: lines.map(([accountId, amount]) => ({ accountId, amount })) });
}

const entries: Entry[] = [
  e('2026-11-25', [['cash', 1_000_000], ['salary', -1_000_000]]),
  e('2026-11-30', [['food', 50_000], ['cash', -50_000]]),
  e('2026-12-01', [['bank', 3_000_000], ['salary', -3_000_000]]),
  e('2026-12-02', [['bank', 500_001], ['side', -500_001]]),
  e('2026-12-03', [['food', 832_000], ['cash', -832_000]]),
  e('2026-12-04', [['travel', 120_050], ['cash', -120_050]]),
  e('2026-12-04', [['food', 10_000], ['cash', -10_000]]),
  e('2026-12-04', [['cash', 100_000], ['bank', -100_000]]), // โอน ไม่นับ (R4)
  e('2026-12-04', [['usd-exp', 999], ['usd', -999]]), // สกุลอื่น ไม่นับ (R3)
  e('2026-12-20', [['food', 70_000], ['cash', -70_000]]), // ลงวันล่วงหน้า ไม่นับเมื่อดูเดือนนี้วันที่ 4
];

describe('buildHomeBento', () => {
  it('เดือนปัจจุบัน: นับถึงวันนี้ · ยอดคงเหลือ = รายรับ − รายจ่าย · จำนวนรายการ · ไม่นับโอน/สกุลอื่น/วันล่วงหน้า', () => {
    const b = buildHomeBento(accounts, entries, {}, '2026-12', '2026-12-04');
    expect(b.month).toBe('2026-12');
    expect(b.asOf).toBe('2026-12-04');
    expect(b.isCurrentMonth).toBe(true);
    expect(b.income).toEqual({ total: 3_500_001, count: 2, returnExcess: 0 });
    expect(b.expense).toEqual({ total: 962_050, count: 3, refundExcess: 0 });
    expect(b.net).toBe(3_500_001 - 962_050);
    expect(b.budget).toBeNull();
  });
  it('หมวดที่ใช้มากสุด: ชื่อ ยอด และสัดส่วนของรายจ่าย (bps ปัดครึ่งออกจากศูนย์ R8)', () => {
    const b = buildHomeBento(accounts, entries, {}, '2026-12', '2026-12-04');
    // อาหาร 842,000 ÷ 962,050 = 8752.14… bps → 8,752
    expect(b.topCategory).toEqual({ name: 'อาหาร', amount: 842_000, shareOfExpenseBps: 8752 });
  });
  it('เดือนก่อน: นับทั้งเดือนถึงวันสิ้นเดือน (30 พ.ย.)', () => {
    const b = buildHomeBento(accounts, entries, {}, '2026-11', '2026-12-04');
    expect(b.asOf).toBe('2026-11-30');
    expect(b.isCurrentMonth).toBe(false);
    expect(b.income).toEqual({ total: 1_000_000, count: 1, returnExcess: 0 });
    expect(b.expense).toEqual({ total: 50_000, count: 1, refundExcess: 0 });
    expect(b.topCategory).toEqual({ name: 'อาหาร', amount: 50_000, shareOfExpenseBps: 10000 });
  });
  it('งบประมาณ: ใช้ไปเทียบเป้า เป็น bps · เกิน 90% = ใกล้เต็ม · เกินเป้าเป็นยอดเกิน', () => {
    const half = buildHomeBento(accounts, entries, { monthlyBudget: 1_924_100 }, '2026-12', '2026-12-04');
    expect(half.budget).toEqual({ limit: 1_924_100, used: 962_050, usedBps: 5000, barBps: 5000, over: 0, nearLimit: false });
    const near = buildHomeBento(accounts, entries, { monthlyBudget: 1_068_945 }, '2026-12', '2026-12-04');
    expect(near.budget?.usedBps).toBe(9000);
    expect(near.budget?.nearLimit).toBe(false); // เท่ากับ 90% ยังไม่เกิน
    const nearer = buildHomeBento(accounts, entries, { monthlyBudget: 1_068_000 }, '2026-12', '2026-12-04');
    expect(nearer.budget?.nearLimit).toBe(true);
    const over = buildHomeBento(accounts, entries, { monthlyBudget: 900_000 }, '2026-12', '2026-12-04');
    expect(over.budget).toMatchObject({ over: 62_050, nearLimit: true });
  });
  it('ขอบ: เป้างบ 0 = ไม่คำนวณร้อยละ (ไม่หารด้วย 0) · ใช้ไป 0 = 0%', () => {
    expect(buildHomeBento(accounts, entries, { monthlyBudget: 0 }, '2026-12', '2026-12-04').budget).toEqual({ limit: 0, used: 962_050, usedBps: null, barBps: 10000, over: 962_050, nearLimit: true });
    expect(buildHomeBento(accounts, [], { monthlyBudget: 100 }, '2026-12', '2026-12-04').budget).toEqual({ limit: 100, used: 0, usedBps: 0, barBps: 0, over: 0, nearLimit: false });
    // เป้า 0 แต่ยังไม่ใช้ = แถบว่าง (money-auditor L2)
    expect(buildHomeBento(accounts, [], { monthlyBudget: 0 }, '2026-12', '2026-12-04').budget).toMatchObject({ usedBps: null, barBps: 0, nearLimit: false });
    // ยอดใหญ่จนร้อยละเกินช่วงปลอดภัย: แจ้งเกินช่วง ไม่เพี้ยนเงียบ (money-auditor L1)
    const big = [e('2026-12-01', [['food', 900_000_000_000_001], ['cash', -900_000_000_000_001]])];
    expect(tryBuildHomeBento(accounts, big, { monthlyBudget: 1_000_000_000_000_000 }, '2026-12', '2026-12-04')).toEqual({ ok: false, reason: 'out-of-range' });
  });
  it('หมวดที่ใช้มากสุด: รายรับสูงจนหมวดต่ำกว่า 4% ก็ยังแสดงหมวด (money-auditor H1)', () => {
    const list = [e('2026-12-01', [['bank', 3_000_000], ['salary', -3_000_000]]), e('2026-12-02', [['food', 100_000], ['cash', -100_000]])];
    expect(buildHomeBento(accounts, list, {}, '2026-12', '2026-12-04').topCategory).toEqual({ name: 'อาหาร', amount: 100_000, shareOfExpenseBps: 10000 });
  });
  it('ขอบ: ไม่มีรายการ = ทุกยอด 0 ไม่มีหมวดเด่น', () => {
    const b = buildHomeBento(accounts, [], {}, '2026-12', '2026-12-04');
    expect(b.income).toEqual({ total: 0, count: 0, returnExcess: 0 });
    expect(b.expense).toEqual({ total: 0, count: 0, refundExcess: 0 });
    expect(b.net).toBe(0);
    expect(b.topCategory).toBeNull();
  });
  it('ขอบ: ยอดน้อยมาก 1 สตางค์', () => {
    const tiny = [e('2026-12-01', [['food', 1], ['cash', -1]])];
    const b = buildHomeBento(accounts, tiny, {}, '2026-12', '2026-12-04');
    expect(b.expense.total).toBe(1);
    expect(b.net).toBe(-1);
    expect(b.topCategory).toEqual({ name: 'อาหาร', amount: 1, shareOfExpenseBps: 10000 });
  });
  it('ขอบ: วันสิ้นเดือน 31 ธ.ค. ยังเป็นเดือน ธ.ค. · 1 ม.ค. เป็นเดือนใหม่', () => {
    const list = [e('2026-12-31', [['food', 100], ['cash', -100]]), e('2027-01-01', [['food', 7], ['cash', -7]])];
    expect(buildHomeBento(accounts, list, {}, '2026-12', '2026-12-31').expense.total).toBe(100);
    expect(buildHomeBento(accounts, list, {}, '2027-01', '2027-01-01').expense.total).toBe(7);
  });
  it('ยอดใหญ่เกินช่วงปลอดภัย: tryBuildHomeBento คืน out-of-range ไม่ throw', () => {
    const huge = [e('2026-12-01', [['food', Number.MAX_SAFE_INTEGER], ['cash', -Number.MAX_SAFE_INTEGER]]), e('2026-12-02', [['food', Number.MAX_SAFE_INTEGER], ['cash', -Number.MAX_SAFE_INTEGER]])];
    expect(tryBuildHomeBento(accounts, huge, {}, '2026-12', '2026-12-04')).toEqual({ ok: false, reason: 'out-of-range' });
  });
});

describe('คืนเงินมากกว่าจ่าย (เจ้าของสั่ง 4 ธ.ค. 2569 ข้อ K)', () => {
  it('รายจ่ายสุทธิติดลบ: การ์ดแสดง 0 (เหมือนการ์ดงบ/Sankey) และบอกยอดคืนเงินที่เกินแยก · คงเหลือยังเป็นรายรับ − รายจ่ายจริง (R4)', () => {
    const list = [
      e('2026-12-01', [['bank', 100_000], ['salary', -100_000]]),
      e('2026-12-02', [['cash', 50_000], ['food', -50_000]]), // คืนเงินค่าอาหาร ไม่มีรายจ่ายอื่น
    ];
    const b = buildHomeBento(accounts, list, {}, '2026-12', '2026-12-04');
    expect(b.expense).toEqual({ total: 0, count: 1, refundExcess: 50_000 });
    expect(b.net).toBe(150_000);
  });
  it('รายจ่ายเป็นบวก/ศูนย์: ไม่มียอดคืนเงินเกิน · ขอบ 1 สตางค์', () => {
    expect(buildHomeBento(accounts, [], {}, '2026-12', '2026-12-04').expense.refundExcess).toBe(0);
    const one = [e('2026-12-02', [['cash', 1], ['food', -1]])];
    expect(buildHomeBento(accounts, one, {}, '2026-12', '2026-12-04').expense).toEqual({ total: 0, count: 1, refundExcess: 1 });
  });
});

describe('คืนรายรับมากกว่ารับ (เจ้าของสั่ง 5 ธ.ค. 2569 ข้อ N)', () => {
  it('รายรับสุทธิติดลบ: การ์ดแสดง 0 และบอกยอดคืนรายรับที่เกินแยก · คงเหลือยังเป็นรายรับ − รายจ่ายจริง (R4)', () => {
    const list = [
      e('2026-12-02', [['salary', 80_000], ['bank', -80_000]]), // คืนเงินเดือนที่รับเกิน ไม่มีรายรับอื่น
      e('2026-12-03', [['food', 20_000], ['cash', -20_000]]),
    ];
    const b = buildHomeBento(accounts, list, {}, '2026-12', '2026-12-04');
    expect(b.income).toEqual({ total: 0, count: 1, returnExcess: 80_000 });
    expect(b.net).toBe(-100_000);
  });
  it('รายรับเป็นบวก/ศูนย์: ไม่มียอดคืนรายรับเกิน · ขอบ 1 สตางค์', () => {
    expect(buildHomeBento(accounts, [], {}, '2026-12', '2026-12-04').income.returnExcess).toBe(0);
    const one = [e('2026-12-02', [['salary', 1], ['bank', -1]])];
    expect(buildHomeBento(accounts, one, {}, '2026-12', '2026-12-04').income).toEqual({ total: 0, count: 1, returnExcess: 1 });
  });
  it('บรรทัดใต้ยอดคงเหลือ รายรับ − รายจ่าย + คืนเงิน − คืนรายรับ = คงเหลือ ทุกกรณี (รวมรายรับ/รายจ่ายติดลบพร้อมกัน · 0 · ±1 สตางค์ · ยอดใหญ่)', () => {
    // salary +x = คืนรายรับ (รายรับติดลบ) · salary −x = รับเงิน · food +x = จ่าย · food −x = ได้คืน
    const values = [0, 1, -1, 80_000, -80_000, 5_000, -5_000, 99_999_999_999, -99_999_999_999];
    for (const inc of values) {
      for (const exp of values) {
        const list = [];
        if (inc !== 0) list.push(e('2026-12-02', [['salary', -inc], ['bank', inc]]));
        if (exp !== 0) list.push(e('2026-12-03', [['food', exp], ['cash', -exp]]));
        const b = buildHomeBento(accounts, list, {}, '2026-12', '2026-12-04');
        expect(b.income.total - b.expense.total + b.expense.refundExcess - b.income.returnExcess, `inc=${inc} exp=${exp}`).toBe(b.net);
        expect(b.net).toBe(inc - exp);
      }
    }
  });
});

describe('วันสิ้นเดือนกุมภาพันธ์', () => {
  it('ดูเดือน ก.พ. ย้อนหลัง: นับถึง 28 (ปีปกติ) / 29 (ปีอธิกสุรทิน)', () => {
    expect(buildHomeBento(accounts, [], {}, '2027-02', '2027-03-10').asOf).toBe('2027-02-28');
    expect(buildHomeBento(accounts, [], {}, '2028-02', '2028-03-10').asOf).toBe('2028-02-29');
  });
});

describe('เลื่อนเดือน', () => {
  it('shiftHomeMonth ข้ามปีได้', () => {
    expect(shiftHomeMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftHomeMonth('2027-01', -1)).toBe('2026-12');
  });
  it('homeMonthBounds: ไปข้างหน้าไม่เกินเดือนนี้ · ย้อนได้ถึงเดือนของรายการแรก (ไม่มีรายการ = เดือนนี้)', () => {
    expect(homeMonthBounds(entries, '2026-12-04')).toEqual({ min: '2026-11', max: '2026-12' });
    expect(homeMonthBounds([], '2026-12-04')).toEqual({ min: '2026-12', max: '2026-12' });
    // รายการลงวันล่วงหน้าเดือนถัดไปไม่ขยายขอบบน
    expect(homeMonthBounds([...entries, e('2027-02-01', [['food', 1], ['cash', -1]])], '2026-12-04').max).toBe('2026-12');
  });
});
