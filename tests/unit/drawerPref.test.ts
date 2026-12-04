import { describe, expect, it } from 'vitest';
import { DRAWER_STORAGE_KEY, readDrawerCollapsed, storeDrawerCollapsed } from '../../src/app/drawerPref';

/** เมนู Drawer (home v2 · 4 ธ.ค. 2569): จำว่าย่อ/ขยายในเครื่อง · ไม่ใช่ข้อมูลการเงิน */
describe('จำสถานะย่อ/ขยายเมนู Drawer', () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };
  it('ค่าเริ่มต้น = ขยาย · ย่อแล้วจำ · ขยายกลับ = ลบคีย์', () => {
    const s = memory();
    expect(readDrawerCollapsed(s)).toBe(false);
    storeDrawerCollapsed(true, s);
    expect(s.m.get(DRAWER_STORAGE_KEY)).toBe('collapsed');
    expect(readDrawerCollapsed(s)).toBe(true);
    storeDrawerCollapsed(false, s);
    expect(s.m.has(DRAWER_STORAGE_KEY)).toBe(false);
  });
  it('ค่าแปลก = ขยาย · เก็บไม่ได้ไม่ throw', () => {
    const s = memory();
    s.m.set(DRAWER_STORAGE_KEY, 'yes');
    expect(readDrawerCollapsed(s)).toBe(false);
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    expect(readDrawerCollapsed(broken)).toBe(false);
    expect(() => storeDrawerCollapsed(true, broken)).not.toThrow();
  });
});
