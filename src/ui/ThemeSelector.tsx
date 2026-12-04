import { useState } from 'react';
import type { ThemeChoice } from '../app/theme';
import { useDesktop } from './useDesktop';
import { useThemeChoice } from './useThemeChoice';

/** "ตามเครื่อง" บนคอม: ค่าเริ่มต้นเป็นสีมืด (home v2 · 4 ธ.ค. 2569) จึงเปลี่ยนชื่อให้ตรงกับสิ่งที่เห็น · มือถือใช้ชื่อเดิม */
const optionsFor = (desktop: boolean): { value: ThemeChoice; label: string; hint: string }[] => [
  desktop
    ? { value: 'system', label: 'ค่าเริ่มต้น', hint: 'บนคอมเป็นสีมืด · บนมือถือสลับมืด/สว่างตามเครื่อง' }
    : { value: 'system', label: 'ตามเครื่อง', hint: 'สลับมืด/สว่างตามเครื่องของคุณ (ค่าเริ่มต้น)' },
  { value: 'dark', label: 'มืด', hint: 'พื้นหลังเข้ม' },
  { value: 'light', label: 'สว่าง', hint: 'พื้นหลังสว่าง' },
];

/** เลือกธีมสี (หน้าโปรไฟล์): ใช้ทันที จำในเครื่อง (ไม่กะพริบตอนเปิดครั้งหน้า) และเก็บในบัญชีให้ตามไปทุกเครื่อง · ตรงกับปุ่มธีมใน Drawer เสมอ */
export function ThemeSelector() {
  const desktop = useDesktop();
  const { choice, pick } = useThemeChoice();
  const [note, setNote] = useState('');

  const choose = async (next: ThemeChoice) => {
    setNote('');
    setNote(await pick(next));
  };

  return (
    <section className="solid card" aria-labelledby="theme-title">
      <h2 id="theme-title">สีหน้าจอ</h2>
      <fieldset className="theme-options">
        <legend className="muted small">เลือกสีที่ใช้กับทุกเครื่องของบัญชีนี้</legend>
        {optionsFor(desktop).map((o) => (
          <label key={o.value} className="theme-option">
            <input type="radio" name="theme" value={o.value} checked={choice === o.value} onChange={() => void choose(o.value)} aria-describedby={`theme-hint-${o.value}`} />
            <span>
              {o.label}
              <span id={`theme-hint-${o.value}`} className="muted small theme-hint">
                {o.hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div role="status" className="muted small">
        {note}
      </div>
    </section>
  );
}
