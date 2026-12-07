import type { ExpenseSixMonths } from '../domain/ledger/expenseSixMonths';
import { formatBaht, satang } from '../domain/money/satang';

/**
 * ข้อความของกราฟรายจ่าย 6 เดือน (R31.3, R31.5–R31.7) · จัดรูปแบบอย่างเดียว ตัวเลขทุกตัวมาจาก domain/ledger/expenseSixMonths
 * ไม่แตะ React/DOM
 */
const MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'] as const;
const MINUS = '−';

/** bps → ร้อยละทศนิยม 2 ตำแหน่งจาก bps ตรงๆ (R31.6) เช่น 2729 → "+27.29%" · จัดรูปแบบสตริงจากจำนวนเต็ม ไม่ผ่านทศนิยม */
export function formatBps2(bps: number): string {
  const abs = Math.abs(bps);
  const text = `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
  return bps > 0 ? `+${text}` : bps < 0 ? `${MINUS}${text}` : text;
}

export interface ExpenseBarView {
  month: string;
  monthLabel: string;
  isUnfinished: boolean;
  hasBar: boolean;
  expense: number;
  /** ยอดรายจ่ายบนแท่ง (เต็มจำนวน ไม่ปัด/ไม่ตัด · ยอดติดลบแสดง 0 ตาม R31.7) */
  amountText: string;
  label: 'ใช้มากสุด' | 'ใช้น้อยสุด' | null;
  /** บรรทัดใน tooltip (R31.7) */
  lines: string[];
  heightRatio: number;
  opacity: number;
}

export interface ExpenseChartView {
  bars: ExpenseBarView[];
  /** null = ไม่มีเดือนที่นับ */
  averageText: string | null;
}

export function expenseChartView(data: ExpenseSixMonths): ExpenseChartView {
  const bars = data.months.map((m): ExpenseBarView => {
    const short = MONTHS_SHORT[Number(m.month.slice(5, 7)) - 1]!;
    const isUnfinished = m.state === 'unfinished';
    const shownExpense = Math.max(0, m.expense);
    let lines: string[];
    if (m.state === 'no-data') {
      lines = ['ไม่มีข้อมูล'];
    } else {
      // R31.7 คืนเงินมากกว่าจ่าย: แสดง 0 + บรรทัดคืนเงิน เหมือนการ์ดรายจ่าย (การคำนวณยังใช้ยอดติดลบ)
      lines = [`รายรับ ${formatBaht(satang(m.income))}`, `รายจ่าย ${formatBaht(satang(shownExpense))}`];
      if (m.expense < 0) lines.push(`คืนเงินมากกว่าจ่าย ${formatBaht(satang(-m.expense))}`);
      lines.push(`เหลือ ${formatBaht(satang(m.net))}`);
      if (isUnfinished) {
        lines.push('ยังไม่จบเดือน · ไม่นับในค่าเฉลี่ย');
      } else if (m.diffFromAverage !== null) {
        if (m.diffFromAverage === 0) lines.push('เท่ากับค่าเฉลี่ย');
        else {
          const word = m.diffFromAverage > 0 ? 'สูงกว่าค่าเฉลี่ย' : 'ต่ำกว่าค่าเฉลี่ย';
          const pct = m.diffBps === null ? '' : ` (${formatBps2(m.diffBps)})`;
          lines.push(`${word} ${formatBaht(satang(Math.abs(m.diffFromAverage)))}${pct}`);
        }
      }
    }
    return {
      month: m.month,
      monthLabel: isUnfinished ? `${short} (นี้)` : short,
      isUnfinished,
      hasBar: m.state !== 'no-data',
      expense: m.expense,
      amountText: formatBaht(satang(shownExpense)),
      label: m.label === 'max' ? 'ใช้มากสุด' : m.label === 'min' ? 'ใช้น้อยสุด' : null,
      lines,
      heightRatio: m.heightRatio,
      opacity: m.opacity,
    };
  });
  const averageText = data.average === null ? null : `ค่าเฉลี่ย ${data.countedMonths.toLocaleString('th-TH')} เดือนที่จบแล้ว ${formatBaht(satang(data.average))}`;
  return { bars, averageText };
}
