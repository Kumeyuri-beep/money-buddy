import { expect, test } from '@playwright/test';
import { openDesktopView } from './helpers/nav';
import { openHarness } from './helpers/layoutChecks';

/**
 * เปลี่ยนหน้าแล้วแอปย้ายโฟกัสไปหัวข้อหน้า (หรือ #main เมื่อหน้าไม่มีหัวข้อ) · ต้องไม่แย่งโฟกัสคืนหลังผู้ใช้โฟกัสอย่างอื่นไปแล้ว
 * (เดิม: หน้าลงทุนไม่มี h2.page-title แอปรอราว 3 วินาทีแล้วย้ายไป #main แม้ผู้ใช้ Tab ไปที่แถวแล้ว · พบจากเทสต์แดชบอร์ดลงทุนที่ล้มตอนเครื่องทำงานหนัก)
 * ข้อมูลสมมติ ไม่ต่อฐานข้อมูล · เฉพาะคอม (การย้ายโฟกัสแบบนี้ใช้ทุกขนาดจอ แต่ขั้นตอนเปิดหน้าในเทสต์ใช้แถวตารางบนคอม)
 */
for (const width of [1280, 1440]) {
  test.describe(`โฟกัสหลังเปลี่ยนหน้า ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, locale: 'en-US', timezoneId: 'Asia/Bangkok' });

    test('เปิดหน้าลงทุนแล้วโฟกัสแถวทันที: ผ่านไป 4 วินาที โฟกัสยังอยู่ที่แถว ไม่ถูกย้ายไปเนื้อหาหลัก', async ({ page }) => {
      await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1&investDemo=1#/invest');
      const row = page.getByRole('row', { name: /Demo Beta Health/ });
      await expect(row).toBeVisible({ timeout: 20_000 });
      await row.focus();
      await page.waitForTimeout(4_000); // นานกว่าที่แอปรอหัวข้อหน้า (30 × 100 ms)
      await expect(row).toBeFocused();
      await expect(row).toHaveClass(/is-active/);
    });

    test('เปลี่ยนหน้าจากเมนูหลัก: โฟกัสไปหัวข้อหน้า · หน้าลงทุนไปหัวข้อของหน้า (ไม่ต้องรอ 3 วินาทีแล้วไปทั้งก้อน)', async ({ page }) => {
      await openHarness(page);
      await openDesktopView(page, 'รายรับ-รายจ่าย');
      await expect(page.locator('main h2.page-title')).toBeFocused();
      await openDesktopView(page, 'พอร์ตการลงทุน');
      await expect(page.locator('main [data-page-title]')).toBeFocused({ timeout: 2_000 });
    });
  });
}
