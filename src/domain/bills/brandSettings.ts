/**
 * ชื่อเมนู ชื่อแอป และโลโก้ที่ผู้ใช้ตั้งเอง (home v2 PR 4 · เจ้าของเลือกทาง ก 4 ธ.ค. 2569: คีย์ใหม่ในตาราง settings เดิม)
 * ไม่ใช่ข้อมูลเงิน · แสดงผลด้วย React (textContent) เท่านั้น · ชื่อแท็บเบราว์เซอร์คงที่ "Money Buddy" (ไม่ใช้ชื่อที่ตั้งเอง)
 * นับความยาวเป็นตัวอักษรที่เห็น (grapheme) ไม่ใช่ byte หรือ code unit
 */

/**
 * หน้าที่อยู่ในเมนู Drawer และแก้ชื่อได้ ("โปรไฟล์และการตั้งค่า" ไม่อยู่ในรายการ)
 * **เปลี่ยนรายการนี้ต้องทำ migration แก้ check constraint settings_brand_check ด้วย** (เป็นการ drop/สร้างใหม่ ต้องรอเจ้าของ) · มีเทสต์เทียบกับไฟล์ migration
 */
export const MENU_IDS = ['today', 'ledger', 'bills', 'portfolio', 'averaging', 'retirement', 'tax'] as const;
export type MenuId = (typeof MENU_IDS)[number];
export type MenuNames = Partial<Record<MenuId, string>>;

/**
 * สีโลโก้ที่เลือกได้ 5 สีตามสเปก home v2 (ม่วง น้ำเงิน เขียวหัวเป็ด ส้ม ชมพู) ตัวแรก = ค่าตั้งต้น
 * เก็บเป็นชื่อสี ค่าสีจริงอยู่ใน styles.css (--brand-<ชื่อ>) ตามกติกา "สีอยู่ใน token เท่านั้น"
 */
export const BRAND_COLORS = ['violet', 'blue', 'teal', 'orange', 'pink'] as const;
export type BrandColor = (typeof BRAND_COLORS)[number];

export interface BrandSettings {
  appName?: string;
  logoText?: string;
  logoColor?: BrandColor;
}

export const MENU_NAME_MAX = 20;
export const APP_NAME_MAX = 20;
export const LOGO_TEXT_MAX = 2;
/** เพดาน code point ต่อ 1 ตัวอักษรที่เห็น (ตรงกับ migration settings_brand_check) */
export const CODE_POINTS_PER_CHAR = 4;

export const DEFAULT_BRAND: Required<BrandSettings> = { appName: 'Money Buddy', logoText: '฿', logoColor: 'violet' };

const segmenter = new Intl.Segmenter('th', { granularity: 'grapheme' });

/** จำนวนตัวอักษรที่เห็น (ไทยที่มีสระบน/ล่างและวรรณยุกต์นับเป็นกลุ่มเดียว อีโมจิประกอบนับ 1) */
export function graphemeLength(s: string): number {
  let n = 0;
  for (const _ of segmenter.segment(s)) n += 1;
  return n;
}

/** อักขระควบคุม/มองไม่เห็น/กลับทิศ ชุดเดียวกับชื่อบัญชี (accountName.ts INVISIBLE) + ตัวแบ่งบรรทัด U+2028/2029 · ตรงกับ check constraint ในฐานข้อมูล */
const FORBIDDEN = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]/;

/** เหตุผลที่ข้อความชื่อใช้ไม่ได้ (null = ใช้ได้) */
export function brandTextProblem(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return 'ต้องเป็นข้อความ';
  if (v.length === 0) return 'ห้ามว่าง';
  if (v !== v.trim()) return 'ห้ามมีช่องว่างหัวท้าย';
  if (FORBIDDEN.test(v)) return 'มีตัวอักษรที่ใช้ไม่ได้ (เช่น ขึ้นบรรทัด)';
  if (graphemeLength(v) > max) return `ยาวได้ไม่เกิน ${max} ตัวอักษร`;
  // ฐานข้อมูลนับ grapheme ไม่ได้ จึงจำกัด code point ไว้ 4 เท่า (ไทยสระ+วรรณยุกต์ ≤ 4) · กันข้อความที่ซ้อนเครื่องหมายผิดปกติ และให้ตรงกับ check constraint
  if ([...v].length > max * CODE_POINTS_PER_CHAR) return `ยาวได้ไม่เกิน ${max} ตัวอักษร`;
  return null;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isMenuId = (k: string): k is MenuId => (MENU_IDS as readonly string[]).includes(k);
const isBrandColor = (v: unknown): v is BrandColor => typeof v === 'string' && (BRAND_COLORS as readonly string[]).includes(v);

export function menuNamesProblem(v: MenuNames): string | null {
  if (!isPlainObject(v)) return 'ชื่อเมนูต้องเป็นรายการคีย์และชื่อ';
  const keys = Object.keys(v);
  if (keys.length === 0) return 'ชื่อเมนูว่าง (ไม่มีชื่อที่แก้ ให้ลบค่านี้แทน)';
  for (const k of keys) {
    if (!isMenuId(k)) return `ไม่รู้จักเมนู "${k.slice(0, 20)}"`;
    const p = brandTextProblem(v[k], MENU_NAME_MAX);
    if (p) return `ชื่อเมนู: ${p}`;
  }
  return null;
}

export function sanitizeMenuNames(raw: unknown): MenuNames | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: MenuNames = {};
  for (const k of Object.keys(raw)) {
    if (isMenuId(k) && brandTextProblem(raw[k], MENU_NAME_MAX) === null) out[k] = raw[k] as string;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function brandProblem(v: BrandSettings): string | null {
  if (!isPlainObject(v)) return 'ชื่อแอปและโลโก้ต้องเป็นรายการค่า';
  const keys = Object.keys(v);
  if (keys.length === 0) return 'ชื่อแอปและโลโก้ว่าง (ใช้ค่าเดิม ให้ลบค่านี้แทน)';
  for (const k of keys) if (k !== 'appName' && k !== 'logoText' && k !== 'logoColor') return `ไม่รู้จักค่า "${k.slice(0, 20)}"`;
  if (v.appName !== undefined) {
    const p = brandTextProblem(v.appName, APP_NAME_MAX);
    if (p) return `ชื่อแอป: ${p}`;
  }
  if (v.logoText !== undefined) {
    const p = brandTextProblem(v.logoText, LOGO_TEXT_MAX);
    if (p) return `ตัวอักษรโลโก้: ${p}`;
  }
  if (v.logoColor !== undefined && !isBrandColor(v.logoColor)) return 'สีโลโก้ต้องเป็นหนึ่งใน 5 สีที่มีให้เลือก';
  return null;
}

export function sanitizeBrand(raw: unknown): BrandSettings | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: BrandSettings = {};
  if (brandTextProblem(raw.appName, APP_NAME_MAX) === null) out.appName = raw.appName as string;
  if (brandTextProblem(raw.logoText, LOGO_TEXT_MAX) === null) out.logoText = raw.logoText as string;
  if (isBrandColor(raw.logoColor)) out.logoColor = raw.logoColor;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** ค่าที่ใช้แสดงจริง (ช่องที่ไม่ได้ตั้ง = ค่าตั้งต้น) */
export function resolveBrand(b: BrandSettings | undefined): Required<BrandSettings> {
  return { ...DEFAULT_BRAND, ...(b ?? {}) };
}
