import { describe, expect, it } from 'vitest';
import { createEntry } from '../../src/domain/ledger/entry';
import type { Account, Entry } from '../../src/domain/ledger/types';
import { expenseSixMonths, summarizeExpenseMonths, type MonthTotals } from '../../src/domain/ledger/expenseSixMonths';

/**
 * R31 กราฟรายจ่าย 6 เดือน (เจ้าของอนุมัติ 5 ธ.ค. 2569) · ตัวอย่าง ก–จ จาก docs/proposals/R31-expense-6-months.md (ข้อมูลสมมติ)
 * สตางค์จำนวนเต็ม · ค่าเฉลี่ย/ร้อยละปัดครึ่งออกจากศูนย์ครั้งเดียว (R8)
 */
const row = (month: string, expense: number, income = 0): MonthTotals => ({ month, income, expense, net: income - expense });
const byMonth = (r: ReturnType<typeof summarizeExpenseMonths>) => Object.fromEntries(r.months.map((m) => [m.month, m]));

describe('summarizeExpenseMonths: ตัวอย่างในข้อเสนอ', () => {
  it('ก: ดู ธ.ค. (ยังไม่จบ) · นับ ก.ค.–พ.ย. 5 เดือน เฉลี่ย 982,025 · ธ.ค. ไม่นับไม่ได้ป้าย', () => {
    const r = summarizeExpenseMonths(
      [row('2026-07', 1_250_000), row('2026-08', 980_050), row('2026-09', 0), row('2026-10', 1_250_000), row('2026-11', 1_430_075), row('2026-12', 420_000)],
      { firstMonth: '2026-01', currentMonth: '2026-12' },
    );
    expect(r.countedMonths).toBe(5);
    expect(r.average).toBe(982_025);
    const m = byMonth(r);
    expect([m['2026-07']!.diffFromAverage, m['2026-07']!.diffBps]).toEqual([267_975, 2729]);
    expect([m['2026-08']!.diffFromAverage, m['2026-08']!.diffBps]).toEqual([-1_975, -20]);
    expect([m['2026-07']!.label, m['2026-08']!.label]).toEqual([null, null]);
    expect([m['2026-09']!.diffFromAverage, m['2026-09']!.diffBps, m['2026-09']!.label]).toEqual([-982_025, -10000, 'min']);
    expect([m['2026-10']!.diffFromAverage, m['2026-10']!.diffBps, m['2026-10']!.label]).toEqual([267_975, 2729, null]);
    expect([m['2026-11']!.diffFromAverage, m['2026-11']!.diffBps, m['2026-11']!.label]).toEqual([448_050, 4563, 'max']);
    expect(m['2026-12']).toMatchObject({ state: 'unfinished', label: null, diffFromAverage: null, diffBps: null, expense: 420_000 });
  });

  it('ก2: กดไปดู พ.ย. (จบแล้ว) · มิ.ย.–พ.ย. นับครบ 6 เดือน เฉลี่ย 1,001,688 (ปัดครึ่งขึ้น) · พ.ย. ได้ป้าย', () => {
    const r = summarizeExpenseMonths(
      [row('2026-06', 1_100_000), row('2026-07', 1_250_000), row('2026-08', 980_050), row('2026-09', 0), row('2026-10', 1_250_000), row('2026-11', 1_430_075)],
      { firstMonth: '2026-01', currentMonth: '2026-12' },
    );
    expect(r.countedMonths).toBe(6);
    expect(r.average).toBe(1_001_688);
    const m = byMonth(r);
    expect([m['2026-06']!.diffFromAverage, m['2026-06']!.diffBps]).toEqual([98_312, 981]);
    expect([m['2026-07']!.diffFromAverage, m['2026-07']!.diffBps]).toEqual([248_312, 2479]);
    expect([m['2026-08']!.diffFromAverage, m['2026-08']!.diffBps]).toEqual([-21_638, -216]);
    expect([m['2026-09']!.diffFromAverage, m['2026-09']!.diffBps, m['2026-09']!.label]).toEqual([-1_001_688, -10000, 'min']);
    expect([m['2026-10']!.diffFromAverage, m['2026-10']!.diffBps]).toEqual([248_312, 2479]);
    expect([m['2026-11']!.diffFromAverage, m['2026-11']!.diffBps, m['2026-11']!.label, m['2026-11']!.state]).toEqual([428_387, 4277, 'max', 'counted']);
  });

  it('ข: เริ่มใช้ ก.ย. · ก.ค./ส.ค. ไม่มีข้อมูล · มากสุดเท่ากัน → ป้ายเดือนใหม่กว่า (ต.ค.) · ธ.ค. ยอดเท่า พ.ย. แต่ไม่ได้ป้าย', () => {
    const r = summarizeExpenseMonths(
      [row('2026-07', 0), row('2026-08', 0), row('2026-09', 700_000), row('2026-10', 700_000), row('2026-11', 650_001), row('2026-12', 650_001)],
      { firstMonth: '2026-09', currentMonth: '2026-12' },
    );
    const m = byMonth(r);
    expect(m['2026-07']).toMatchObject({ state: 'no-data', label: null, diffFromAverage: null });
    expect(m['2026-08']!.state).toBe('no-data');
    expect(r.countedMonths).toBe(3);
    expect(r.average).toBe(683_334);
    expect([m['2026-09']!.diffFromAverage, m['2026-09']!.diffBps, m['2026-09']!.label]).toEqual([16_666, 244, null]);
    expect([m['2026-10']!.diffFromAverage, m['2026-10']!.diffBps, m['2026-10']!.label]).toEqual([16_666, 244, 'max']);
    expect([m['2026-11']!.diffFromAverage, m['2026-11']!.diffBps, m['2026-11']!.label]).toEqual([-33_333, -488, 'min']);
    expect(m['2026-12']).toMatchObject({ state: 'unfinished', label: null, diffFromAverage: null });
  });

  it('ค: นับเดือนเดียว → ค่าเฉลี่ย = ยอดนั้น ส่วนต่าง 0 · ไม่มีป้าย (< 2 เดือน)', () => {
    const r = summarizeExpenseMonths(
      [row('2026-07', 0), row('2026-08', 0), row('2026-09', 0), row('2026-10', 0), row('2026-11', 523_450), row('2026-12', 9)],
      { firstMonth: '2026-11', currentMonth: '2026-12' },
    );
    expect(r.countedMonths).toBe(1);
    expect(r.average).toBe(523_450);
    expect(byMonth(r)['2026-11']).toMatchObject({ diffFromAverage: 0, diffBps: 0, label: null });
    expect(r.months.every((x) => x.label === null)).toBe(true);
  });

  it('ง: ผู้ใช้ใหม่ มีแค่เดือนนี้ → ไม่มีเดือนที่นับ ไม่แสดงค่าเฉลี่ย ไม่มีป้าย แต่ยังมีแท่งเดือนนี้', () => {
    const r = summarizeExpenseMonths(
      [row('2026-07', 0), row('2026-08', 0), row('2026-09', 0), row('2026-10', 0), row('2026-11', 0), row('2026-12', 12_345)],
      { firstMonth: '2026-12', currentMonth: '2026-12' },
    );
    expect(r.countedMonths).toBe(0);
    expect(r.average).toBeNull();
    const dec = byMonth(r)['2026-12']!;
    expect(dec).toMatchObject({ state: 'unfinished', label: null, heightRatio: 1 });
    expect(r.months.filter((x) => x.state === 'no-data')).toHaveLength(5);
  });

  it('จ: ติดลบ ต.ค. −1 พ.ย. −2 → เฉลี่ย −2 (ปัดออกจากศูนย์) · ไม่มีร้อยละ (ค่าเฉลี่ย ≤ 0) · มากสุด ต.ค. น้อยสุด พ.ย.', () => {
    const r = summarizeExpenseMonths(
      [row('2026-06', 0), row('2026-07', 0), row('2026-08', 0), row('2026-09', 0), row('2026-10', -1), row('2026-11', -2)],
      { firstMonth: '2026-10', currentMonth: '2026-12' },
    );
    expect(r.average).toBe(-2);
    const m = byMonth(r);
    expect([m['2026-10']!.diffFromAverage, m['2026-10']!.diffBps, m['2026-10']!.label]).toEqual([1, null, 'max']);
    expect([m['2026-11']!.diffFromAverage, m['2026-11']!.diffBps, m['2026-11']!.label]).toEqual([0, null, 'min']);
    // ความสูง max(0, รายจ่าย) ÷ ค่ามากสุด ≤ 0 = 0 ทุกแท่ง
    expect(r.months.every((x) => x.heightRatio === 0)).toBe(true);
  });

  it('ขอบการปัด: 1+2 → 2 · 2,050,003÷3 → 683,334 · 2,050,004÷3 → 683,335', () => {
    const avg = (vals: number[]) =>
      summarizeExpenseMonths(
        vals.map((v, i) => row(`2026-0${i + 1}`, v)),
        { firstMonth: '2026-01', currentMonth: '2026-12' },
      ).average;
    expect(avg([1, 2])).toBe(2);
    expect(avg([700_000, 700_000, 650_003])).toBe(683_334);
    expect(avg([700_000, 700_000, 650_004])).toBe(683_335);
  });
});

describe('summarizeExpenseMonths: กรณีขอบ', () => {
  it('ยอด 0 ทุกเดือนที่นับ = ไม่มีป้าย (ทุกเดือนเท่ากัน) · ค่าเฉลี่ย 0 ไม่มีร้อยละ · แท่งสูง 0', () => {
    const r = summarizeExpenseMonths(
      ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((m) => row(m, 0)),
      { firstMonth: '2026-01', currentMonth: '2026-12' },
    );
    expect(r.average).toBe(0);
    expect(r.months.every((x) => x.label === null && x.diffBps === null && x.heightRatio === 0)).toBe(true);
  });

  it('ความสูงเทียบทุกแท่งที่แสดง (รวมเดือนที่ยังไม่จบ) · ความทึบ 0.35 → 1.0 · เดือนไม่มีข้อมูลไม่มีแท่ง', () => {
    const r = summarizeExpenseMonths(
      [row('2026-07', 0), row('2026-08', 100), row('2026-09', 200), row('2026-10', 300), row('2026-11', 0), row('2026-12', 400)],
      { firstMonth: '2026-08', currentMonth: '2026-12' },
    );
    const m = byMonth(r);
    expect(m['2026-07']).toMatchObject({ state: 'no-data', heightRatio: 0, opacity: 0 });
    expect(m['2026-12']!.heightRatio).toBe(1);
    expect(m['2026-10']!.heightRatio).toBe(0.75);
    expect(m['2026-11']!.opacity).toBe(0.35);
    expect(m['2026-12']!.opacity).toBe(1);
    expect(m['2026-08']!.opacity).toBeCloseTo(0.35 + 0.65 * 0.25, 10);
  });

  it('ยอดเท่ากันน้อยสุด → ป้ายเดือนใหม่กว่า', () => {
    const r = summarizeExpenseMonths(
      [row('2026-06', 5), row('2026-07', 1), row('2026-08', 1), row('2026-09', 3), row('2026-10', 3), row('2026-11', 2)],
      { firstMonth: '2026-01', currentMonth: '2026-12' },
    );
    const m = byMonth(r);
    expect(m['2026-08']!.label).toBe('min');
    expect(m['2026-07']!.label).toBeNull();
    expect(m['2026-06']!.label).toBe('max');
  });

  it('ส่วนต่างจากค่าเฉลี่ยเกินช่วงปลอดภัย = RangeError (MAX, MAX, −MAX → ส่วนต่างของเดือน −MAX ≈ −1.33×MAX)', () => {
    const big = Number.MAX_SAFE_INTEGER;
    expect(() =>
      summarizeExpenseMonths([row('2026-09', big, 0), row('2026-10', big, 0), row('2026-11', -big, 0)].map((x) => ({ ...x, net: 0 })), { firstMonth: '2026-01', currentMonth: '2026-12' }),
    ).toThrow(RangeError);
  });

  it('เดือนหลังเดือนปัจจุบัน (ยังไม่เกิด) = ไม่มีข้อมูล ไม่ถูกนับ', () => {
    const r = summarizeExpenseMonths([row('2026-11', 100), row('2026-12', 50), row('2027-01', 999)], { firstMonth: '2026-01', currentMonth: '2026-12' });
    expect(r.months.map((x) => x.state)).toEqual(['counted', 'unfinished', 'no-data']);
    expect(r.countedMonths).toBe(1);
  });

  it('ผลรวม BigInt ของยอดสูงสุดไม่ล้น · ยอดไม่ใช่จำนวนเต็ม = RangeError', () => {
    const big = Number.MAX_SAFE_INTEGER;
    expect(() =>
      summarizeExpenseMonths([row('2026-10', big, 0), row('2026-11', big, 0)].map((x) => ({ ...x, net: 0 })), { firstMonth: '2026-01', currentMonth: '2026-12' }),
    ).not.toThrow(); // ผลรวม BigInt ไม่ล้น ค่าเฉลี่ยยังอยู่ในช่วง
    expect(() => summarizeExpenseMonths([row('2026-11', 1.5)], { firstMonth: '2026-01', currentMonth: '2026-12' })).toThrow(RangeError);
  });
});

/* ---------- ต่อกับสมุดบัญชีจริง (periodTotals) ---------- */
const accounts: Account[] = [
  { id: 'cash', type: 'asset', name: 'เงินสด', currency: 'THB' },
  { id: 'bank', type: 'asset', name: 'ธนาคาร', currency: 'THB' },
  { id: 'usd', type: 'asset', name: 'USD', currency: 'USD' },
  { id: 'salary', type: 'income', name: 'เงินเดือน', currency: 'THB' },
  { id: 'food', type: 'expense', name: 'อาหาร', currency: 'THB' },
  { id: 'usd-exp', type: 'expense', name: 'ค่าใช้จ่าย USD', currency: 'USD' },
];
let seq = 0;
function e(date: string, lines: [string, number][]): Entry {
  seq += 1;
  return createEntry(accounts, { id: `x${seq}`, date, memo: '', source: 'manual', lines: lines.map(([accountId, amount]) => ({ accountId, amount })) });
}

describe('expenseSixMonths: จากรายการในสมุด', () => {
  const entries: Entry[] = [
    e('2026-08-15', [['cash', 1_000_000], ['salary', -1_000_000]]), // รายการแรก (ส.ค.)
    e('2026-09-30', [['food', 30_000], ['cash', -30_000]]), // วันสิ้นเดือน ก.ย.
    e('2026-10-01', [['food', 10_000], ['cash', -10_000]]), // วันแรก ต.ค.
    e('2026-10-05', [['bank', 50_000], ['cash', -50_000]]), // โอน ไม่นับ (R4)
    e('2026-10-06', [['usd-exp', 999], ['usd', -999]]), // สกุลอื่น ไม่นับ (R3)
    e('2026-12-31', [['food', 7_000], ['cash', -7_000]]),
    e('2027-01-01', [['food', 5_000], ['cash', -5_000]]), // ข้ามปี
    e('2027-01-20', [['food', 9_999], ['cash', -9_999]]), // ล่วงหน้าเกินวันนี้ (ถ้าวันนี้ 1 ม.ค.)
  ];

  it('ดูเดือนปัจจุบัน ม.ค. 2570 (วันนี้ 1 ม.ค.): ช่วง ส.ค.–ม.ค. ข้ามปี · ม.ค. ยังไม่จบ นับยอดถึงวันนี้ · ก.ค. ไม่อยู่ในช่วง', () => {
    const r = expenseSixMonths(accounts, entries, '2027-01', '2027-01-01');
    expect(r.months.map((m) => m.month)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
    const m = byMonth(r);
    expect(m['2026-08']).toMatchObject({ state: 'counted', expense: 0, income: 1_000_000 });
    expect(m['2026-09']!.expense).toBe(30_000);
    expect(m['2026-10']!.expense).toBe(10_000);
    expect(m['2026-11']).toMatchObject({ state: 'counted', expense: 0 });
    expect(m['2026-12']).toMatchObject({ state: 'counted', expense: 7_000 });
    expect(m['2027-01']).toMatchObject({ state: 'unfinished', expense: 5_000, label: null });
    expect(r.countedMonths).toBe(5);
    expect(r.average).toBe(9_400); // (0 + 30,000 + 10,000 + 0 + 7,000) ÷ 5
  });

  it('วันสิ้นเดือน 31 ธ.ค. (วันนี้): ธ.ค. ยังไม่จบ · ข้ามไป 1 ม.ค. ธ.ค. กลายเป็นเดือนที่นับทันที', () => {
    const dec31 = expenseSixMonths(accounts, entries, '2026-12', '2026-12-31');
    expect(byMonth(dec31)['2026-12']!.state).toBe('unfinished');
    expect(dec31.months[0]!.month).toBe('2026-07');
    expect(byMonth(dec31)['2026-07']!.state).toBe('no-data'); // ก่อนเดือนของรายการแรก
    const jan1 = expenseSixMonths(accounts, entries, '2027-01', '2027-01-01');
    expect(byMonth(jan1)['2026-12']!.state).toBe('counted');
  });

  it('กดไปดูเดือนก่อน (พ.ย.): เดือนที่ดูจบแล้ว นับปกติ ไม่มีเดือนที่ยังไม่จบ', () => {
    const r = expenseSixMonths(accounts, entries, '2026-11', '2027-01-01');
    expect(r.months.map((m) => m.state)).toEqual(['no-data', 'no-data', 'counted', 'counted', 'counted', 'counted']);
    expect(r.months.at(-1)!.month).toBe('2026-11');
  });

  it('ไม่มีรายการเลย = ทุกเดือนไม่มีข้อมูล (รวมเดือนปัจจุบัน) · เหมือนกรณีมีแต่รายการลงวันล่วงหน้า', () => {
    const none = expenseSixMonths(accounts, [], '2026-12', '2026-12-04');
    expect(none.months.every((m) => m.state === 'no-data')).toBe(true);
    expect(none.average).toBeNull();
    const futureOnly = expenseSixMonths(accounts, [e('2027-01-05', [['food', 100], ['cash', -100]])], '2026-12', '2026-12-04');
    expect(futureOnly.months.every((m) => m.state === 'no-data')).toBe(true);
  });

  it('รายการแรกเป็นโอนหรือสกุล USD อย่างเดียว = เดือนนั้นมีข้อมูล (นับเป็น 0) ไม่ใช่ไม่มีข้อมูล (R31.4 รายการใดก็ได้)', () => {
    const transfer = expenseSixMonths(accounts, [e('2026-10-03', [['bank', 100], ['cash', -100]])], '2026-12', '2026-12-04');
    expect(byMonth(transfer)['2026-10']).toMatchObject({ state: 'counted', expense: 0 });
    expect(byMonth(transfer)['2026-09']!.state).toBe('no-data');
    const usd = expenseSixMonths(accounts, [e('2026-11-03', [['usd-exp', 500], ['usd', -500]])], '2026-12', '2026-12-04');
    expect(byMonth(usd)['2026-11']).toMatchObject({ state: 'counted', expense: 0 });
  });

  it('ยอดในเดือนเดียวรวมกันเกินช่วงปลอดภัย = RangeError (จาก periodTotals)', () => {
    const big = Number.MAX_SAFE_INTEGER;
    const list = [e('2026-11-01', [['food', big], ['cash', -big]]), e('2026-11-02', [['food', big], ['cash', -big]])];
    expect(() => expenseSixMonths(accounts, list, '2026-12', '2026-12-04')).toThrow(RangeError);
  });
});
