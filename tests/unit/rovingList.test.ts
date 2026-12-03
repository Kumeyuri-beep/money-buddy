import { describe, expect, it } from 'vitest';
import { nextRovingIndex } from '../../src/ui/invest/analysis/rovingList';

describe('nextRovingIndex (ลูกศรเลื่อนในรายการโดนัท)', () => {
  it('ลง/ขวา = ถัดไป · ขึ้น/ซ้าย = ก่อนหน้า · ไม่วนรอบ', () => {
    expect(nextRovingIndex('ArrowDown', 0, 3)).toBe(1);
    expect(nextRovingIndex('ArrowRight', 2, 3)).toBe(2);
    expect(nextRovingIndex('ArrowUp', 1, 3)).toBe(0);
    expect(nextRovingIndex('ArrowLeft', 0, 3)).toBe(0);
  });
  it('Home/End = แถวแรก/แถวสุดท้าย · ปุ่มอื่น = null (ไม่แย่งปุ่ม)', () => {
    expect(nextRovingIndex('Home', 2, 3)).toBe(0);
    expect(nextRovingIndex('End', 0, 3)).toBe(2);
    expect(nextRovingIndex('Tab', 0, 3)).toBeNull();
    expect(nextRovingIndex('Enter', 0, 3)).toBeNull();
  });
  it('รายการว่าง = null', () => {
    expect(nextRovingIndex('ArrowDown', 0, 0)).toBeNull();
  });
});
