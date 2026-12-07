import { describe, expect, it } from 'vitest';
import { expenseChartView, formatBps2 } from '../../src/app/expenseChartView';
import { summarizeExpenseMonths, type MonthTotals } from '../../src/domain/ledger/expenseSixMonths';

/** R31.6–R31.7 ข้อความในกราฟรายจ่าย 6 เดือน (ข้อมูลสมมติ) · แสดงผลอย่างเดียว ตัวเลขทุกตัวมาจาก domain */
const row = (month: string, expense: number, income = 0): MonthTotals => ({ month, income, expense, net: income - expense });

describe('formatBps2: ร้อยละทศนิยม 2 ตำแหน่งจาก bps ตรงๆ (R31.6)', () => {
  it('บวก ลบ ศูนย์ และขอบ', () => {
    expect(formatBps2(2729)).toBe('+27.29%');
    expect(formatBps2(-20)).toBe('−0.20%');
    expect(formatBps2(-10000)).toBe('−100.00%');
    expect(formatBps2(0)).toBe('0.00%');
    expect(formatBps2(5)).toBe('+0.05%');
  });
});

describe('expenseChartView: ชื่อเดือน ป้าย และ tooltip (R31.3, R31.5, R31.7)', () => {
  const s = summarizeExpenseMonths(
    [row('2026-07', 0), row('2026-08', 980_050, 2_000_000), row('2026-09', 0), row('2026-10', 1_250_000), row('2026-11', 1_430_075), row('2026-12', 420_000, 1_000_000)],
    { firstMonth: '2026-08', currentMonth: '2026-12' },
  );
  const v = expenseChartView(s);

  it('ชื่อเดือนย่อ · เดือนที่ยังไม่จบต่อท้าย "(นี้)"', () => {
    expect(v.bars.map((b) => b.monthLabel)).toEqual(['ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค. (นี้)']);
  });

  it('เดือนที่นับ: รายรับ · รายจ่าย · เหลือ · สูง/ต่ำกว่าค่าเฉลี่ยเป็นบาทและร้อยละ', () => {
    const aug = v.bars[1]!;
    expect(aug.lines).toEqual(['รายรับ ฿20,000.00', 'รายจ่าย ฿9,800.50', 'เหลือ ฿10,199.50', 'สูงกว่าค่าเฉลี่ย ฿650.19 (+7.11%)']);
    expect(v.bars[2]!.lines.at(-1)).toBe('ต่ำกว่าค่าเฉลี่ย ฿9,150.31 (−100.00%)');
  });

  it('เดือนที่ยังไม่จบ: ตัวเลขถึงวันนี้ + "ยังไม่จบเดือน · ไม่นับในค่าเฉลี่ย" แทนการเทียบค่าเฉลี่ย', () => {
    expect(v.bars[5]!.lines).toEqual(['รายรับ ฿10,000.00', 'รายจ่าย ฿4,200.00', 'เหลือ ฿5,800.00', 'ยังไม่จบเดือน · ไม่นับในค่าเฉลี่ย']);
  });

  it('เดือนไม่มีข้อมูล: ข้อความแทนตัวเลข ไม่มีแท่ง', () => {
    expect(v.bars[0]!.lines).toEqual(['ไม่มีข้อมูล']);
    expect(v.bars[0]!.hasBar).toBe(false);
  });

  it('ป้ายใช้มากสุด/น้อยสุด · ค่าเฉลี่ยของเดือนที่นับ', () => {
    expect(v.bars.map((b) => b.label)).toEqual([null, null, 'ใช้น้อยสุด', null, 'ใช้มากสุด', null]);
    expect(v.averageText).toBe('ค่าเฉลี่ย 4 เดือนที่จบแล้ว ฿9,150.31');
  });

  it('ค่าเฉลี่ย ≤ 0: บอกส่วนต่างเป็นบาทอย่างเดียว · เท่ากับค่าเฉลี่ย', () => {
    const neg = expenseChartView(
      summarizeExpenseMonths([row('2026-10', -1), row('2026-11', -2)], { firstMonth: '2026-10', currentMonth: '2026-12' }),
    );
    expect(neg.bars[0]!.lines.at(-1)).toBe('สูงกว่าค่าเฉลี่ย ฿0.01');
    expect(neg.bars[1]!.lines.at(-1)).toBe('เท่ากับค่าเฉลี่ย');
  });

  it('ไม่มีเดือนที่นับ: ไม่แสดงค่าเฉลี่ย', () => {
    const none = expenseChartView(summarizeExpenseMonths([row('2026-12', 5)], { firstMonth: '2026-12', currentMonth: '2026-12' }));
    expect(none.averageText).toBeNull();
  });
});

describe('expenseChartView: ยอดบนแท่งเต็มจำนวน (ไม่ปัด/ไม่ตัด R8)', () => {
  it('ยอดหลายหลัก · 0 · ติดลบ (แสดง 0 ตาม R31.7)', () => {
    const v = expenseChartView(summarizeExpenseMonths([row('2026-10', 1_234_567), row('2026-11', 0), row('2026-12', -1)], { firstMonth: '2026-10', currentMonth: '2026-12' }));
    expect(v.bars.map((b) => b.amountText)).toEqual(['฿12,345.67', '฿0.00', '฿0.00']);
  });
});

describe('R31.7: เดือนที่คืนเงินมากกว่าจ่าย แสดงเหมือนการ์ดรายจ่าย (อนุมัติ 7 ธ.ค. 2569)', () => {
  // ตัวอย่างจากข้อเสนอ: ก.ย. 500,000 · ต.ค. −20,000 · พ.ย. 300,000 · รายรับ ต.ค. 3,000,000
  const data = summarizeExpenseMonths([row('2026-09', 500_000), row('2026-10', -20_000, 3_000_000), row('2026-11', 300_000), row('2026-12', -1)], { firstMonth: '2026-09', currentMonth: '2026-12' });
  const [, oct, nov, dec] = expenseChartView(data).bars;

  it('tooltip: รายจ่าย ฿0.00 + "คืนเงินมากกว่าจ่าย" · เหลือและการเทียบค่าเฉลี่ยยังคิดจากยอดติดลบ', () => {
    expect(oct!.lines).toEqual(['รายรับ ฿30,000.00', 'รายจ่าย ฿0.00', 'คืนเงินมากกว่าจ่าย ฿200.00', 'เหลือ ฿30,200.00', 'ต่ำกว่าค่าเฉลี่ย ฿2,800.00 (−107.69%)']);
    expect(oct!.amountText).toBe('฿0.00');
    expect(data.average).toBe(260_000);
    expect(oct!.label).toBe('ใช้น้อยสุด');
  });
  it('ขอบ 1 สตางค์ในเดือนที่ยังไม่จบ', () => {
    expect(dec!.lines).toEqual(['รายรับ ฿0.00', 'รายจ่าย ฿0.00', 'คืนเงินมากกว่าจ่าย ฿0.01', 'เหลือ ฿0.01', 'ยังไม่จบเดือน · ไม่นับในค่าเฉลี่ย']);
    expect(dec!.amountText).toBe('฿0.00');
  });
  it('รายจ่ายเป็นบวกหรือ 0: ไม่มีบรรทัดคืนเงิน', () => {
    expect(nov!.lines.some((l) => l.startsWith('คืนเงิน'))).toBe(false);
    const zero = expenseChartView(summarizeExpenseMonths([row('2026-11', 0)], { firstMonth: '2026-11', currentMonth: '2026-12' })).bars[0]!;
    expect(zero.lines.some((l) => l.startsWith('คืนเงิน'))).toBe(false);
  });
});
