import { describe, expect, it } from 'vitest';

describe('แถบเมนูล่างมือถือ (mobile-v1)', () => {
  const shell = Object.values(import.meta.glob('/src/ui/Shell.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0] ?? '';
  const block = shell.slice(shell.indexOf('const NAV_TABS'), shell.indexOf('function Icon'));
  it('แท็บล่าง 3 อัน (ภาพรวม รายการ บิลและเป้า) และ "เพิ่มเติม" มีเกษียณ ภาษี พอร์ต ถัวเฉลี่ย โปรไฟล์', () => {
    const [tabs, more] = block.split('const NAV_MORE');
    expect([...(tabs ?? '').matchAll(/id: '([a-z]+)'/g)].map((m) => m[1])).toEqual(['today', 'ledger', 'bills']);
    expect([...(more ?? '').matchAll(/id: '([a-z]+)'/g)].map((m) => m[1])).toEqual(['retirement', 'tax', 'portfolio', 'averaging', 'account']);
    expect(block).toContain("label: 'แผนเกษียณ'");
    expect(block).toContain("label: 'ภาษี'");
  });
  it('พอร์ตและถัวเฉลี่ยติดป้ายพักไว้ (ตรงกับ Drawer) และไอคอนอ้างจาก NAV_TOOLS ไม่ก๊อป path', () => {
    expect(block).toMatch(/id: 'portfolio'.*paused: true/);
    expect(block).toMatch(/id: 'averaging'.*paused: true/);
    expect(block).toMatch(/id: 'retirement'.*icon: NAV_TOOLS\[0\]!\.icon/);
  });
});
