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
