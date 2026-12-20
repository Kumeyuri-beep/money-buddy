import { describe, expect, it } from 'vitest';
import { isSingleSave, type SaveSignal } from '../../src/ui/useLedgerFx';
import type { Entry } from '../../src/domain/ledger/types';

/** R33.1 (ก): ฉลองเฉพาะการบันทึก/แก้ทีละรายการจากหน้าต่าง · ข้อมูลสมมติ */
const e = (id: string): Entry => ({ id }) as Entry;
const sig = (id: string, seq = 1, at = 1_000): SaveSignal => ({ id, seq, at });

describe('isSingleSave (R33.1 ก)', () => {
  const before = [e('a'), e('b')];
  it('บันทึกใหม่ 1 รายการจากหน้าต่าง = นับ', () => {
    expect(isSingleSave(before, [...before, e('c')], sig('c'), 0, 2_000)).toBe(true);
  });
  it('แก้รายการเดิม (ไม่มีรายการใหม่) จากหน้าต่าง = นับ', () => {
    expect(isSingleSave(before, [e('a'), e('b')], sig('a'), 0, 2_000)).toBe(true);
  });
  it('นำเข้า 1 รายการที่ไม่มีสัญญาณจากหน้าต่าง = ไม่นับ', () => {
    expect(isSingleSave(before, [...before, e('x')], null, 0, 2_000)).toBe(false);
  });
  it('มีสัญญาณแต่รายการใหม่ไม่ใช่รายการที่บันทึก (เช่นบิลประจำเข้ามาพร้อมกัน) = ไม่นับ', () => {
    expect(isSingleSave(before, [...before, e('c'), e('bill')], sig('c'), 0, 2_000)).toBe(false);
    expect(isSingleSave(before, [...before, e('bill')], sig('c'), 0, 2_000)).toBe(false);
  });
  it('ลบรายการ = ไม่นับ', () => {
    expect(isSingleSave(before, [e('a')], sig('a'), 0, 2_000)).toBe(false);
  });
  it('สัญญาณใช้แล้ว หรือเก่าเกิน 10 วินาที = ไม่นับ', () => {
    expect(isSingleSave(before, [...before, e('c')], sig('c', 3), 3, 2_000)).toBe(false);
    expect(isSingleSave(before, [...before, e('c')], sig('c', 1, 1_000), 0, 11_001)).toBe(false);
    expect(isSingleSave(before, [...before, e('c')], sig('c', 1, 1_000), 0, 11_000)).toBe(true);
  });
});
