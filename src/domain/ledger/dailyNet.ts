import { periodTotals } from './balance';
import type { Account, Entry } from './types';

/**
 * ยอดสุทธิรายวัน (R33.3): รายรับ − รายจ่าย ของรายการที่ส่งเข้ามา แยกตามวันที่ของรายการ · สกุล THB
 * ใช้ `periodTotals` ตัวเดียวกับการ์ดสรุป จึงนิยามรายรับ/รายจ่ายตรงกัน (ไม่นับโอน R4 · ไม่นับบัญชีผลลงทุน R17 · คืนเงินหักจากรายจ่าย)
 * ผลรวมของทุกวัน = net ของ periodTotals ช่วงเดียวกันเสมอ · วันที่มีแต่โอน = 0 (ไม่ใช่ -0) · ยอดเกินช่วงปลอดภัย = RangeError
 * ผู้เรียกส่ง "รายการที่แสดงตามตัวกรองปัจจุบัน" มา · ไม่ลงสมุด ไม่เก็บเป็นยอด (R16)
 */
export function dailyNets(accounts: readonly Account[], entries: readonly Entry[]): Map<string, number> {
  const byDate = new Map<string, Entry[]>();
  for (const entry of entries) {
    const list = byDate.get(entry.date);
    if (list) list.push(entry);
    else byDate.set(entry.date, [entry]);
  }
  const out = new Map<string, number>();
  for (const [date, list] of byDate) {
    const { net } = periodTotals(accounts, list, { from: date, to: date });
    out.set(date, net === 0 ? 0 : net); // กัน -0
  }
  return out;
}
