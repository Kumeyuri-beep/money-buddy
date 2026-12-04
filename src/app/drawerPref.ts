/**
 * เมนู Drawer บนคอม (home v2 · เจ้าของอนุมัติ 4 ธ.ค. 2569): จำสถานะย่อ/ขยายไว้ในเครื่อง (localStorage mb.drawer)
 * เป็นค่าหน้าตาเท่านั้น ไม่ใช่ข้อมูลการเงิน จึงไม่เก็บในบัญชี
 */
export const DRAWER_STORAGE_KEY = 'mb.drawer';

export function readDrawerCollapsed(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    return (storage ?? window.localStorage).getItem(DRAWER_STORAGE_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

export function storeDrawerCollapsed(collapsed: boolean, storage?: Pick<Storage, 'setItem' | 'removeItem'>): void {
  try {
    const s = storage ?? window.localStorage;
    if (collapsed) s.setItem(DRAWER_STORAGE_KEY, 'collapsed');
    else s.removeItem(DRAWER_STORAGE_KEY);
  } catch {
    /* โหมดส่วนตัว/ปิดการเก็บ: ใช้ค่าเริ่มต้น (ขยาย) */
  }
}
