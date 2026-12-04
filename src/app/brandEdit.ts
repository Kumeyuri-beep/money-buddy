/**
 * แก้ชื่อเมนู/ชื่อแอป/โลโก้ใน Drawer (home v2 PR 4) → ค่าที่ส่งให้ repo.updateSettings (เปลี่ยนเฉพาะคีย์นั้นผ่าน merge_settings_if)
 * ไม่ใช่ข้อมูลเงิน · ตรวจด้วยกฎเดียวกับ settingsProblem (brandSettings.ts)
 */
import {
  APP_NAME_MAX,
  DEFAULT_BRAND,
  LOGO_TEXT_MAX,
  MENU_NAME_MAX,
  brandTextProblem,
  type BrandColor,
  type BrandSettings,
  type MenuId,
  type MenuNames,
} from '../domain/bills/brandSettings';

export type EditResult<P> = { ok: true; patch: P } | { ok: false; problem: string };

/** ว่างหรือเท่าชื่อเดิม = กลับชื่อเดิม (ลบคีย์) · ไม่เหลือชื่อที่แก้ = ลบทั้งค่า */
export function menuNamePatch(current: MenuNames | undefined, id: MenuId, text: string, defaultLabel: string): EditResult<{ menuNames: MenuNames | null }> {
  const name = text.trim();
  const next: MenuNames = { ...(current ?? {}) };
  if (name === '' || name === defaultLabel) {
    delete next[id];
  } else {
    const problem = brandTextProblem(name, MENU_NAME_MAX);
    if (problem) return { ok: false, problem: `ชื่อเมนู${problem}` };
    next[id] = name;
  }
  return { ok: true, patch: { menuNames: Object.keys(next).length > 0 ? next : null } };
}

export interface BrandInput {
  appName: string;
  logoText: string;
  logoColor: BrandColor;
}

/** ช่องที่ว่างหรือเท่าค่าตั้งต้นไม่เก็บ · ทั้งหมดเป็นค่าตั้งต้น = ลบทั้งค่า */
export function brandPatch(input: BrandInput): EditResult<{ brand: BrandSettings | null }> {
  const out: BrandSettings = {};
  const appName = input.appName.trim();
  if (appName !== '' && appName !== DEFAULT_BRAND.appName) {
    const problem = brandTextProblem(appName, APP_NAME_MAX);
    if (problem) return { ok: false, problem: `ชื่อแอป${problem}` };
    out.appName = appName;
  }
  const logoText = input.logoText.trim();
  if (logoText !== '' && logoText !== DEFAULT_BRAND.logoText) {
    const problem = brandTextProblem(logoText, LOGO_TEXT_MAX);
    if (problem) return { ok: false, problem: `ตัวอักษรโลโก้${problem}` };
    out.logoText = logoText;
  }
  if (input.logoColor !== DEFAULT_BRAND.logoColor) out.logoColor = input.logoColor;
  return { ok: true, patch: { brand: Object.keys(out).length > 0 ? out : null } };
}
