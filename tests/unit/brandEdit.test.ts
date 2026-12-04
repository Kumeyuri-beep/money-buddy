import { describe, expect, it } from 'vitest';
import { brandPatch, menuNamePatch } from '../../src/app/brandEdit';

describe('menuNamePatch (แก้ชื่อเมนูใน Drawer)', () => {
  it('ตั้งชื่อใหม่: เพิ่มเฉพาะคีย์นั้น คงคีย์อื่น', () => {
    expect(menuNamePatch({ ledger: 'บัญชี' }, 'today', 'หน้าแรก', 'ภาพรวม')).toEqual({ ok: true, patch: { menuNames: { ledger: 'บัญชี', today: 'หน้าแรก' } } });
  });
  it('ตัดช่องว่างหัวท้ายก่อนเก็บ', () => {
    expect(menuNamePatch(undefined, 'today', '  หน้าแรก  ', 'ภาพรวม')).toEqual({ ok: true, patch: { menuNames: { today: 'หน้าแรก' } } });
  });
  it('ว่าง หรือ เท่าชื่อเดิม = ลบคีย์ · ไม่เหลือคีย์ = ลบทั้งค่า (null)', () => {
    expect(menuNamePatch({ today: 'หน้าแรก', ledger: 'บัญชี' }, 'today', '   ', 'ภาพรวม')).toEqual({ ok: true, patch: { menuNames: { ledger: 'บัญชี' } } });
    expect(menuNamePatch({ today: 'หน้าแรก' }, 'today', 'ภาพรวม', 'ภาพรวม')).toEqual({ ok: true, patch: { menuNames: null } });
    expect(menuNamePatch(undefined, 'today', '', 'ภาพรวม')).toEqual({ ok: true, patch: { menuNames: null } });
  });
  it('ยาวเกิน 20 / มีขึ้นบรรทัด = บอกเหตุผล ไม่บันทึก', () => {
    const long = menuNamePatch(undefined, 'today', 'ก'.repeat(21), 'ภาพรวม');
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.problem).toMatch(/20/);
    expect(menuNamePatch(undefined, 'today', 'ก\nข', 'ภาพรวม').ok).toBe(false);
  });
});

describe('brandPatch (ชื่อแอปและโลโก้)', () => {
  it('ค่าที่เท่าค่าตั้งต้นไม่เก็บ · ทั้งหมดเป็นค่าตั้งต้น = ลบ (null)', () => {
    expect(brandPatch({ appName: 'Money Buddy', logoText: '฿', logoColor: 'violet' })).toEqual({ ok: true, patch: { brand: null } });
    expect(brandPatch({ appName: ' เงินบ้าน ', logoText: '฿', logoColor: 'violet' })).toEqual({ ok: true, patch: { brand: { appName: 'เงินบ้าน' } } });
    expect(brandPatch({ appName: 'Money Buddy', logoText: 'กข', logoColor: 'teal' })).toEqual({ ok: true, patch: { brand: { logoText: 'กข', logoColor: 'teal' } } });
  });
  it('ช่องว่าง = ใช้ค่าตั้งต้นของช่องนั้น', () => {
    expect(brandPatch({ appName: '', logoText: '', logoColor: 'blue' })).toEqual({ ok: true, patch: { brand: { logoColor: 'blue' } } });
  });
  it('ผิดรูป = บอกเหตุผล', () => {
    const r = brandPatch({ appName: 'ก'.repeat(21), logoText: '฿', logoColor: 'violet' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toMatch(/ชื่อแอป/);
    const l = brandPatch({ appName: 'Money Buddy', logoText: 'กขค', logoColor: 'violet' });
    expect(!l.ok && l.problem).toMatch(/โลโก้/);
  });
});
