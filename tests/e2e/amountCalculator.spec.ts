import { expect, test, type Page } from '@playwright/test';
import { pageContrastFailures } from './helpers/contrast';
import { openDesktopView } from './helpers/nav';

/** คิดเลขในช่องจำนวนเงิน (R32) บนคอม · ข้อมูลสมมติจาก harness */
async function openAdd(page: Page, theme: 'dark' | 'light'): Promise<void> {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
  // บนคอมค่าเริ่มต้นเป็นมืด สลับด้วยปุ่มธีมในแถบเมนู
  if (theme === 'light') await page.locator('nav.drawer').getByRole('button', { name: /^ธีม/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.getByRole('button', { name: /เพิ่มรายการ/ }).first().click();
  await expect(page.locator('dialog[open]')).toBeVisible();
}

for (const theme of ['dark', 'light'] as const) {
  for (const width of [1280, 1440]) {
    test.describe(`คิดเลขในช่องเงิน ${theme} ${width}px`, () => {
      test.use({ viewport: { width, height: 900 }, locale: 'th-TH' });

      test('แสดงผลระหว่างพิมพ์ · Enter บันทึกผลลัพธ์ · เปิดแก้เห็นตัวเลข', async ({ page }) => {
        await openAdd(page, theme);
        const dialog = page.locator('dialog[open]');
        const amount = page.locator('#entry-amount');
        const result = dialog.locator('output.amount-result');
        await amount.fill('120');
        await expect(result).toHaveText('');
        await amount.fill('120+35=');
        await expect(result).toHaveText('= ฿155.00');
        expect((await pageContrastFailures(page)).failures).toEqual([]);
        await page.locator('#entry-memo').fill('สูตรทดสอบ');
        await amount.press('Enter');
        await expect(dialog).toBeHidden();
        await openDesktopView(page, 'รายรับ-รายจ่าย');
        await expect(page.locator('.ledger-tx').filter({ hasText: 'สูตรทดสอบ' }).first()).toContainText('฿155.00');
        await page.getByRole('button', { name: /แก้ไข สูตรทดสอบ/ }).first().click();
        await expect(amount).toHaveValue('155.00');
        await expect(result).toHaveText('');
      });

      test('ระหว่างพิมพ์สูตรช่องไม่กระโดด', async ({ page }) => {
        await openAdd(page, theme);
        const amount = page.locator('#entry-amount');
        await amount.fill('120+35');
        const before = await amount.boundingBox();
        await amount.fill('120+35+');
        expect((await amount.boundingBox())?.y).toBe(before?.y);
      });

      test('สูตรผิด: ระหว่างพิมพ์ไม่ฟ้อง · กดบันทึกบอกเหตุผลและข้อความคงอยู่', async ({ page }) => {
        await openAdd(page, theme);
        const dialog = page.locator('dialog[open]');
        const amount = page.locator('#entry-amount');
        for (const [text, message] of [
          ['12+', 'อ่านสูตรไม่ได้ ตรวจตัวเลข เครื่องหมาย และวงเล็บ'],
          ['5/0', 'หารด้วยศูนย์ไม่ได้'],
          ['10-20', 'จำนวนเงินต้องมากกว่า 0'],
        ] as const) {
          await amount.fill(text);
          await expect(dialog.getByRole('alert')).toHaveCount(0);
          await expect(dialog.locator('output.amount-result')).toHaveText('');
          await amount.press('Enter');
          await expect(dialog.getByRole('alert')).toContainText(message);
          await expect(amount).toHaveValue(text);
          await expect(amount).toHaveAttribute('aria-invalid', 'true');
          await expect(amount).toHaveAttribute('aria-describedby', 'entry-error');
          await expect(amount).toBeFocused();
        }
      });
    });
  }
}

for (const width of [360, 390]) {
  test.describe(`ช่องเงินบนมือถือ ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, locale: 'th-TH' });
    test('พิมพ์ตัวเลขปกติ ช่องผลว่างไม่กินที่', async ({ page }) => {
      await page.route((url) => !/^(localhost|127.0.0.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1');
      await page.getByRole('button', { name: 'เมนู', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: /เพิ่มรายการ/ }).first().click();
      const amount = page.locator('#entry-amount');
      await amount.fill('120');
      await expect(page.locator('output.amount-result')).toHaveCSS('position', 'absolute');
      const field = await amount.locator('xpath=..').boundingBox();
      const input = await amount.boundingBox();
      expect(Math.round(field!.y + field!.height - (input!.y + input!.height))).toBe(0);
    });
  });
}
