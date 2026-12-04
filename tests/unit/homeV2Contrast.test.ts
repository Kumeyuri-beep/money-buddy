import { describe, expect, it } from 'vitest';

/**
 * home v2 (4 ธ.ค. 2569): ความคมชัดของโทเคน --hv-* ใน Drawer และปุ่ม + ทั้งสองโหมด (คำนวณจาก styles.css จริง)
 * ข้อความ ≥4.5:1 · ตัวบอกสถานะ/วงโฟกัส/ไอคอน ≥3:1 (WCAG 1.4.3 / 1.4.11)
 */
const css = (Object.values(import.meta.glob('/src/ui/styles.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0] ?? '').replace(/\r\n/g, '\n');
const dark = [...css.matchAll(/^:root \{([^}]*)\}/gm)].map((m) => m[1] ?? '').join('\n');
const light = css.match(/:root\[data-theme='light'\] \{([^}]*)\}/)?.[1] ?? '';
const lightSystem = css.match(/@media \(prefers-color-scheme: light\) \{\s*:root:not\(\[data-theme='dark'\]\) \{([^}]*)\}/)?.[1] ?? '';

type RGBA = [number, number, number, number];
const parse = (v: string): RGBA => {
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)).concat(1) as RGBA;
  const m = v.match(/^rgba?\(([^)]+)\)$/);
  if (!m) throw new Error(`parse ${v}`);
  const p = m[1]!.split(',').map((x) => Number(x.trim()));
  return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
};
const tok = (block: string, name: string): RGBA => {
  const v = block.match(new RegExp(`--${name}:\s*([^;]+);`))?.[1]?.trim();
  if (!v) throw new Error(`missing --${name}`);
  return parse(v);
};
const over = (fg: RGBA, bg: RGBA): RGBA => [0, 1, 2].map((i) => fg[i]! * fg[3] + bg[i]! * (1 - fg[3])).concat(1) as RGBA;
const lum = (c: RGBA) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const ratio = (a: RGBA, b: RGBA) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

describe('โทเคน home v2 ใน Drawer', () => {
  it('บล็อกสว่าง 2 ที่ (เลือกเอง/ตามเครื่อง) มีโทเคน --hv-* เหมือนกัน', () => {
    const names = (b: string) => [...b.matchAll(/(--hv-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(names(lightSystem)).toEqual(names(light));
    expect(names(light).length).toBeGreaterThan(15);
  });
  for (const [mode, block] of [['มืด', dark], ['สว่าง', light]] as const) {
    it(`โหมด${mode}: ข้อความใน Drawer ≥4.5:1 ทั้งพื้นปกติ ตอนชี้ และหน้าปัจจุบัน`, () => {
      const bg = tok(block, 'hv-drawer-bg');
      const hover = over(tok(block, 'hv-accent-12'), bg);
      const active = over(tok(block, 'hv-accent-22'), bg);
      for (const surface of [bg, hover, active]) {
        expect(ratio(tok(block, 'hv-drawer-ink'), surface)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(tok(block, 'hv-drawer-strong'), surface)).toBeGreaterThanOrEqual(4.5);
      }
      for (const surface of [bg, hover]) expect(ratio(tok(block, 'hv-drawer-head'), surface)).toBeGreaterThanOrEqual(4.5);
    });
    it(`โหมด${mode}: แถบหน้าปัจจุบัน/วงโฟกัส ≥3:1 กับพื้น Drawer · ไอคอนขาวบนปุ่ม + ≥3:1`, () => {
      const bg = tok(block, 'hv-drawer-bg');
      expect(ratio(tok(block, 'hv-focus'), bg)).toBeGreaterThanOrEqual(3);
      expect(ratio(tok(block, 'hv-focus'), over(tok(block, 'hv-accent-22'), bg))).toBeGreaterThanOrEqual(3);
      expect(ratio(tok(block, 'hv-on-accent'), tok(block, 'hv-accent'))).toBeGreaterThanOrEqual(3);
    });
  }
});
