import { describe, expect, it } from 'vitest';

/** mobile-v1 (เจ้าของอนุมัติ 21 ธ.ค. 2569): แถบเมนูล่างบนจอ <1024px · ปุ่ม + กลางแถบเปิดแผ่นเพิ่มรายการจากทุกหน้า */
const ui = import.meta.glob('/src/ui/*.{tsx,css}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const nav = ui['/src/ui/MobileNav.tsx'] ?? '';
const shell = ui['/src/ui/Shell.tsx'] ?? '';
const app = ui['/src/ui/App.tsx'] ?? '';
const css = ui['/src/ui/styles.css'] ?? '';

describe('แถบเมนูล่างมือถือ', () => {
  it('ปุ่ม + มี aria-label "เพิ่มรายการ" + aria-haspopup=dialog และอยู่ตรงกลางระหว่างแท็บ 2 ซ้าย 1 ขวา', () => {
    expect(nav).toContain('aria-label="เพิ่มรายการ"');
    expect(nav).toContain('aria-haspopup="dialog"');
    expect(nav.indexOf('tabs.slice(0, 2)')).toBeLessThan(nav.indexOf('mnav-plus-cell'));
    expect(nav.indexOf('mnav-plus-cell')).toBeLessThan(nav.indexOf('tabs.slice(2)'));
  });
  it('Shell ส่ง onAdd ให้แถบล่าง และ App ผูกกับ openAdd', () => {
    expect(shell).toContain('onAdd={onAdd}');
    expect(app).toContain('onAdd={openAdd}');
  });
  it('แถบล่างซ่อนบนคอม (แสดงเฉพาะ <1024px) และไม่มีปุ่มลอยเดิม', () => {
    expect(css).toContain('.sheet, .sheet-backdrop, .mnav { display: none; }');
    expect(css).toMatch(/@media \(max-width: 1023px\) \{\s+\.mnav \{ display: block;/);
    expect(css).not.toContain('.fab');
  });
});
