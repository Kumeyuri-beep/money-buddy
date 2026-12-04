import { useEffect, useState } from 'react';
import { applyTheme, readStoredTheme, resolveTheme, storeTheme, systemPrefersLight, themeSettingPatch, type ResolvedTheme, type ThemeChoice } from '../app/theme';
import { friendlyError } from '../app/errorText';
import { useRepository } from './RepositoryContext';
import { useDesktop } from './useDesktop';

/** ผู้ฟังการเปลี่ยนธีมในหน้าเดียวกัน (ปุ่มธีมใน Drawer กับตัวเลือกในหน้าโปรไฟล์ต้องตรงกันเสมอ) */
const listeners = new Set<() => void>();

/** แจ้งทุกที่ที่แสดงธีมว่าค่าในเครื่องเปลี่ยนแล้ว (เช่น App ใช้ค่าจากบัญชีหลังโหลด) */
export function notifyThemeChanged(): void {
  listeners.forEach((l) => l());
}

export interface ThemeChoiceState {
  choice: ThemeChoice;
  /** สีที่เห็นอยู่จริง (บนคอม ไม่เคยเลือก = มืด) */
  resolved: ResolvedTheme;
  /** เลือกธีม: ใช้ทันที จำในเครื่อง แล้วเก็บในบัญชี · คืนข้อความเตือนเมื่อบันทึกลงบัญชีไม่สำเร็จ (สำเร็จ = '') */
  pick: (next: ThemeChoice) => Promise<string>;
}

export function useThemeChoice(): ThemeChoiceState {
  const repo = useRepository();
  const desktop = useDesktop();
  const [choice, setChoice] = useState<ThemeChoice>(() => readStoredTheme());

  useEffect(() => {
    const on = () => setChoice(readStoredTheme());
    listeners.add(on);
    return () => void listeners.delete(on);
  }, []);

  const pick = async (next: ThemeChoice): Promise<string> => {
    applyTheme(next);
    storeTheme(next);
    setChoice(next);
    notifyThemeChanged();
    try {
      await repo.updateSettings(['theme'], () => themeSettingPatch(next));
      return '';
    } catch (e) {
      return `ใช้สีนี้ในเครื่องนี้แล้ว แต่บันทึกลงบัญชีไม่สำเร็จ (${friendlyError(e, 'ลองเลือกอีกครั้ง')})`;
    }
  };

  return { choice, resolved: resolveTheme(choice, systemPrefersLight(), desktop), pick };
}
