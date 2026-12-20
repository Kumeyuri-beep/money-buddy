import type { Page } from '@playwright/test';

/**
 * เปิดหน้าบนคอม (≥1024px) ผ่านเมนู Drawer (home v2 · 4 ธ.ค. 2569) · "โปรไฟล์" อยู่ท้าย Drawer ("โปรไฟล์และการตั้งค่า")
 */
export async function openDesktopView(page: Page, name: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'เมนูหลัก' });
  if (name === 'โปรไฟล์') {
    await nav.getByRole('button', { name: /โปรไฟล์และการตั้งค่า/ }).click();
    return;
  }
  await nav.getByRole('button', { name, exact: true }).click();
}

const MOBILE_TABS = ['ภาพรวม', 'รายการ', 'บิลและเป้า'];

/** เปิดหน้าบนมือถือ (<1024px) ผ่านแถบเมนูล่าง · ชื่อนอกแท็บ 3 อัน (พอร์ต ถัวเฉลี่ย แผนเกษียณ ภาษี โปรไฟล์) อยู่ใน "เพิ่มเติม" */
export async function openMobileView(page: Page, name: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'เมนูหลัก' });
  if (MOBILE_TABS.includes(name)) {
    await nav.getByRole('button', { name, exact: true }).click();
    return;
  }
  await nav.getByRole('button', { name: 'เพิ่มเติม', exact: true }).click();
  const label = name === 'โปรไฟล์' ? /^โปรไฟล์/ : name;
  await page.getByRole('dialog').getByRole('button', { name: label }).first().click();
}

/** เปิดแผ่นเพิ่มรายการบนมือถือด้วยปุ่ม + กลางแถบล่าง */
export async function openMobileAdd(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: 'เมนูหลัก' }).getByRole('button', { name: 'เพิ่มรายการ', exact: true }).click();
}
