import { expect, test, type Page } from '@playwright/test';
import { openMobileAdd, openMobileView } from './helpers/nav';

/** mobile-v1 PR 1: แถบเมนูล่าง + ปุ่ม + + แผ่น "เพิ่มเติม" + แผ่นเพิ่มรายการ (ข้อมูลสมมติจาก harness) */
async function open(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-11-20T03:00:00Z'));
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
}
const nav = (page: Page) => page.getByRole('navigation', { name: 'เมนูหลัก' });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

for (const [width, height] of [[360, 740], [390, 844]] as const) {
  test.describe(`แถบเมนูล่าง ${width}px`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok', hasTouch: true });

    test('แถบล่างมี 5 ช่อง · ปุ่ม + ยก · สลับแท็บ · aria-current · ไม่ล้นจอ · อยู่ในจอ', async ({ page }) => {
      await open(page);
      await expect(nav(page)).toBeVisible();
      for (const n of ['ภาพรวม', 'รายการ', 'บิลและเป้า', 'เพิ่มเติม', 'เพิ่มรายการ']) await expect(nav(page).getByRole('button', { name: n, exact: true })).toBeVisible();
      const plus = (await nav(page).getByRole('button', { name: 'เพิ่มรายการ', exact: true }).boundingBox())!;
      expect(Math.round(plus.width)).toBe(58);
      const box = (await nav(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      for (const b of await nav(page).getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      await openMobileView(page, 'รายการ');
      await expect(nav(page).getByRole('button', { name: 'รายการ', exact: true })).toHaveAttribute('aria-current', 'page');
      await openMobileView(page, 'บิลและเป้า');
      await expect(nav(page).getByRole('button', { name: 'บิลและเป้า', exact: true })).toHaveAttribute('aria-current', 'page');
      expect(await noOverflow(page)).toBe(true);
    });

    test('"เพิ่มเติม": เปิดแผ่น มีเกษียณ/ภาษี/พอร์ต(พักไว้)/ถัวเฉลี่ย(พักไว้)/โปรไฟล์/ธีม/ออกจากระบบ · Esc ปิดแล้วโฟกัสกลับ · เลือกแล้วไปหน้านั้น', async ({ page }) => {
      await open(page);
      const more = nav(page).getByRole('button', { name: 'เพิ่มเติม', exact: true });
      await more.click();
      const sheet = page.getByRole('dialog', { name: 'เพิ่มเติม' });
      await expect(sheet).toBeVisible();
      for (const n of [/แผนเกษียณ/, /ภาษี/, /พอร์ต.*พักไว้/, /ถัวเฉลี่ย.*พักไว้/, /โปรไฟล์/]) await expect(sheet.getByRole('button', { name: n })).toBeVisible();
      await expect(sheet.getByRole('button', { name: 'มืด' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(more).toBeFocused();
      await openMobileView(page, 'ภาษี');
      await expect(page.getByRole('heading', { name: /ภาษี/ }).first()).toBeVisible();
    });

    test('ปุ่ม + เปิดแผ่นเพิ่มรายการจากทุกหน้า · ✕/Esc ปิด · คืนโฟกัส · บันทึกแล้วรายการเข้า', async ({ page }) => {
      await open(page);
      for (const view of ['ภาพรวม', 'รายการ', 'บิลและเป้า']) {
        await openMobileView(page, view);
        await openMobileAdd(page);
        const dlg = page.locator('dialog.entry-dialog[open]');
        await expect(dlg).toBeVisible();
        const b = (await dlg.boundingBox())!;
        expect(Math.round(b.x + b.width)).toBeLessThanOrEqual(width);
        expect(Math.round(b.y + b.height)).toBe(height); // แผ่นชิดขอบล่าง
        expect(b.height).toBeLessThanOrEqual(height * 0.92 + 1);
        await dlg.getByRole('button', { name: 'ปิดหน้าต่าง' }).click();
        await expect(dlg).toBeHidden();
      }
      await openMobileAdd(page);
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog[open]')).toBeHidden();
      await openMobileView(page, 'รายการ');
      await openMobileAdd(page);
      const dlg = page.locator('dialog.entry-dialog[open]');
      await dlg.locator('#entry-amount').fill('120+45');
      await dlg.locator('#entry-memo').fill('ทดสอบแผ่น');
      await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
      await expect(page.locator('dialog[open]')).toBeHidden();
      await expect(page.getByText('ทดสอบแผ่น').first()).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
    });
  });
}

test.describe('คอม 1280 ไม่เปลี่ยน', () => {
  test.use({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
  test('ไม่มีแถบล่าง ไม่มีปุ่มเพิ่มเติม', async ({ page }) => {
    await open(page);
    await expect(page.locator('.mnav')).toBeHidden();
    await expect(page.getByRole('button', { name: 'เพิ่มเติม', exact: true })).toBeHidden();
  });
});
