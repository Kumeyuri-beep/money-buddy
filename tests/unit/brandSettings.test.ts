import { describe, expect, it } from 'vitest';
import migrationSql from '../../supabase/migrations/20261210000300_settings_brand_check.sql?raw';
import {
  BRAND_COLORS,
  CODE_POINTS_PER_CHAR,
  LOGO_TEXT_MAX,
  MENU_NAME_MAX,
  DEFAULT_BRAND,
  MENU_IDS,
  brandProblem,
  brandTextProblem,
  graphemeLength,
  menuNamesProblem,
  resolveBrand,
  sanitizeBrand,
  sanitizeMenuNames,
} from '../../src/domain/bills/brandSettings';
import { sanitizeSettings, settingsProblem } from '../../src/domain/bills/settings';
import { SETTINGS_KEYS, planSettingsPatch } from '../../src/domain/bills/settingsPatch';

describe('นับตัวอักษรที่เห็น (grapheme)', () => {
  it('ไทยมีสระบน/ล่างและวรรณยุกต์ = นับตามกลุ่มที่เห็น', () => {
    expect(graphemeLength('')).toBe(0);
    expect(graphemeLength('ก')).toBe(1);
    expect(graphemeLength('กี่')).toBe(1); // ก + ี + ่
    expect(graphemeLength('ภาพรวม')).toBe(6); // สระอา เป็นตัวที่เห็นแยก
  });
  it('อีโมจิ = 1 ตัว', () => {
    expect(graphemeLength('😀')).toBe(1);
    expect(graphemeLength('฿')).toBe(1);
  });
});

describe('ข้อความชื่อ (ชื่อเมนู/ชื่อแอป/ตัวอักษรโลโก้)', () => {
  it('ขอบ 0 / 1 / 20 / 21 ตัว', () => {
    expect(brandTextProblem('', 20)).toMatch(/ว่าง/);
    expect(brandTextProblem('ก', 20)).toBeNull();
    expect(brandTextProblem('ก'.repeat(20), 20)).toBeNull();
    expect(brandTextProblem('ก'.repeat(21), 20)).toMatch(/20/);
  });
  it('ไทยที่มีสระบนหลายชั้น 20 กลุ่ม = ผ่าน แม้ยาวเกิน 20 code unit', () => {
    const s = 'กี่'.repeat(20);
    expect(s.length).toBe(60);
    expect(brandTextProblem(s, 20)).toBeNull();
  });
  it('ช่องว่างหัวท้าย / ขึ้นบรรทัด / ตัวควบคุม / ตัวกลับทิศ = ไม่ผ่าน', () => {
    expect(brandTextProblem(' เงิน', 20)).not.toBeNull();
    expect(brandTextProblem('เงิน ', 20)).not.toBeNull();
    expect(brandTextProblem('เงิน\nออม', 20)).not.toBeNull();
    expect(brandTextProblem('เงิน\u0000', 20)).not.toBeNull();
    expect(brandTextProblem('a\u202Eb', 20)).not.toBeNull();
    expect(brandTextProblem('a\u2028b', 20)).not.toBeNull();
    expect(brandTextProblem('a\u200Bb', 20)).not.toBeNull(); // ศูนย์ความกว้าง (ชุดเดียวกับชื่อบัญชี)
    expect(brandTextProblem('a\uFEFFb', 20)).not.toBeNull();
    expect(brandTextProblem('a\u0085b', 20)).not.toBeNull(); // C1
    expect(brandTextProblem('เงิน 😀', 20)).toBeNull();
  });
  it('เพดาน code point 4 เท่า (ตรงกับฐานข้อมูล): ซ้อนเครื่องหมายผิดปกติ = ไม่ผ่าน · ไทยสระบน+วรรณยุกต์ 20 ตัว = ผ่าน', () => {
    const stacked = 'ก' + String.fromCharCode(0x0e34).repeat(10); // 1 ตัวที่เห็น แต่ 11 code point
    expect(graphemeLength(stacked)).toBe(1);
    expect(brandTextProblem(stacked, 2)).not.toBeNull();
    expect(brandTextProblem('กี่'.repeat(20), 20)).toBeNull(); // 60 code point ≤ 80
    expect(brandTextProblem('ก'.repeat(80), 20)).not.toBeNull();
  });
  it('ช่องว่างตรงกลาง = ผ่าน · ไม่ใช่ string = ไม่ผ่าน', () => {
    expect(brandTextProblem('เงิน ออม', 20)).toBeNull();
    expect(brandTextProblem(5 as never, 20)).not.toBeNull();
  });
});

describe('ชื่อเมนู (menuNames)', () => {
  it('คีย์ต้องเป็นหน้าที่มีจริงในเมนู', () => {
    expect(MENU_IDS).toContain('today');
    expect(menuNamesProblem({ today: 'หน้าแรก' })).toBeNull();
    expect(menuNamesProblem({ hacker: 'x' } as never)).toMatch(/เมนู/);
    expect(menuNamesProblem({ account: 'x' } as never)).toMatch(/เมนู/);
    expect(menuNamesProblem({ today: 'ก', __proto__: 'x' } as never)).toBeNull(); // __proto__ ในตัวอักษร object ไม่ใช่คีย์ของตัวเอง
  });
  it('ไม่ใช่ object / อาร์เรย์ = ไม่ผ่าน · ว่าง {} = ไม่ผ่าน (ไม่มีชื่อ = ลบคีย์)', () => {
    expect(menuNamesProblem([] as never)).not.toBeNull();
    expect(menuNamesProblem(null as never)).not.toBeNull();
    expect(menuNamesProblem({})).not.toBeNull();
  });
  it('sanitize: ทิ้งคีย์แปลกและค่าผิด เก็บที่ถูก · ไม่เหลือเลย = undefined', () => {
    expect(sanitizeMenuNames({ today: 'หน้าแรก', ledger: ' x', hacker: 'y', tax: 'ก'.repeat(21) })).toEqual({ today: 'หน้าแรก' });
    expect(sanitizeMenuNames({ hacker: 'y' })).toBeUndefined();
    expect(sanitizeMenuNames('x')).toBeUndefined();
    expect(sanitizeMenuNames(JSON.parse('{"__proto__":"x","today":"ก"}'))).toEqual({ today: 'ก' });
  });
});

describe('ชื่อแอปและโลโก้ (brand)', () => {
  it('ค่าตั้งต้น Money Buddy / ฿ / ม่วง', () => {
    expect(DEFAULT_BRAND).toEqual({ appName: 'Money Buddy', logoText: '฿', logoColor: 'violet' });
    expect(BRAND_COLORS).toEqual(['violet', 'blue', 'teal', 'orange', 'pink']);
    expect(resolveBrand(undefined)).toEqual(DEFAULT_BRAND);
    expect(resolveBrand({ appName: 'เงินบ้าน' })).toEqual({ ...DEFAULT_BRAND, appName: 'เงินบ้าน' });
  });
  it('ชื่อแอป ≤ 20 · โลโก้ 1–2 ตัว · สีใน 5 สีเท่านั้น', () => {
    expect(brandProblem({ appName: 'ก'.repeat(20), logoText: 'กข', logoColor: 'teal' })).toBeNull();
    expect(brandProblem({ appName: 'ก'.repeat(21) })).toMatch(/ชื่อแอป/);
    expect(brandProblem({ logoText: 'กขค' })).toMatch(/โลโก้/);
    expect(brandProblem({ logoText: '' })).toMatch(/โลโก้/);
    expect(brandProblem({ logoColor: '#8B5CF6' as never })).toMatch(/สี/);
    expect(brandProblem({ logoColor: 'Violet' as never })).toMatch(/สี/);
    expect(brandProblem({})).not.toBeNull();
    expect(brandProblem({ extra: 1 } as never)).not.toBeNull();
  });
  it('sanitize: เก็บเฉพาะช่องที่ถูก', () => {
    expect(sanitizeBrand({ appName: 'เงินบ้าน', logoText: 'กขค', logoColor: 'blue', x: 1 })).toEqual({ appName: 'เงินบ้าน', logoColor: 'blue' });
    expect(sanitizeBrand({ logoColor: 'red' })).toBeUndefined();
    expect(sanitizeBrand(null)).toBeUndefined();
  });
});

describe('ตรงกับ check constraint ในฐานข้อมูล (migration settings_brand_check)', () => {
  const sql: string = migrationSql;
  it('รายชื่อเมนูใน constraint = MENU_IDS · สี = BRAND_COLORS', () => {
    const keys = [...sql.matchAll(/@\.key == "([a-zA-Z]+)"/g)].map((m) => m[1]).filter((k) => !['appName', 'logoText', 'logoColor'].includes(k!));
    expect([...keys].sort()).toEqual([...MENU_IDS].sort());
    const colors = /in \(([^)]*)\)/.exec(sql)![1]!.split(',').map((x) => x.trim().replace(/'/g, ''));
    expect(colors).toEqual([...BRAND_COLORS]);
  });
  it('เพดาน code point ในฐานข้อมูล = เพดานแอป × CODE_POINTS_PER_CHAR', () => {
    expect(sql).toContain(`^.{${MENU_NAME_MAX * CODE_POINTS_PER_CHAR + 1},}$`);
    expect(sql).toContain(`^.{${LOGO_TEXT_MAX * CODE_POINTS_PER_CHAR + 1},}$`);
  });
});

describe('ต่อกับค่าตั้งค่าเดิม', () => {
  it('อยู่ใน SETTINGS_KEYS · settingsProblem/sanitizeSettings/planSettingsPatch', () => {
    expect(SETTINGS_KEYS).toContain('menuNames');
    expect(SETTINGS_KEYS).toContain('brand');
    expect(settingsProblem({ menuNames: { today: 'หน้าแรก' }, brand: { appName: 'เงินบ้าน' } })).toBeNull();
    expect(settingsProblem({ brand: { logoColor: 'red' as never } })).not.toBeNull();
    expect(sanitizeSettings({ menuNames: { today: 'หน้าแรก', x: 'y' }, brand: { appName: 'ก'.repeat(21) } })).toEqual({ menuNames: { today: 'หน้าแรก' } });
    const set = planSettingsPatch({ brand: { appName: 'เงินบ้าน' } });
    expect(set.ok && set.plan.set).toEqual({ brand: { appName: 'เงินบ้าน' } });
    const del = planSettingsPatch({ menuNames: null, brand: null });
    expect(del.ok && [...del.plan.remove].sort()).toEqual(['brand', 'menuNames']);
    expect(planSettingsPatch({ menuNames: { hacker: 'x' } as never }).ok).toBe(false);
  });
});
