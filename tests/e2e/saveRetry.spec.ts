import { expect, test, type Page } from '@playwright/test';
import { openDesktopView } from './helpers/nav';

/** เน็ตหลุดตอนบันทึก แล้วลองอีกครั้ง ต้องได้รายการเดียว (ทาง ก. · docs/proposals/offline-entry.md) · ข้อมูลสมมติ */
async function open(page: Page, fault: 'lost' | 'down', delay = 0): Promise<void> {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`/harness.html?seed=1&saveFault=${fault}&saveDelay=${delay}`);
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
}

async function rows(page: Page, memo: string) {
  await openDesktopView(page, 'รายรับ-รายจ่าย');
  await expect(page.locator('.ledger-tx').first()).toBeVisible();
  return page.locator('.ledger-tx').filter({ hasText: memo });
}

async function fillDialog(page: Page, memo: string) {
  await page.getByRole('button', { name: /เพิ่มรายการ/ }).first().click();
  const dialog = page.locator('dialog[open]');
  await page.locator('#entry-amount').fill('120');
  await page.locator('#entry-memo').fill(memo);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'บันทึก', exact: true }).click();
  return dialog;
}

for (const width of [1280, 1440]) {
  test.describe(`บันทึกแล้วเน็ตหลุด ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const fault of ['lost', 'down'] as const) {
      test(`ฟอร์มเพิ่มรายการ (${fault}): ข้อความคงอยู่ · ลองอีกครั้งได้รายการเดียว`, async ({ page }) => {
        await open(page, fault);
        const dialog = await fillDialog(page, 'ทดสอบเน็ตหลุด');
        await expect(dialog.getByRole('alert')).toContainText('เชื่อมต่อ');
        await expect(page.locator('#entry-amount')).toHaveValue('120');
        await expect(page.locator('#entry-memo')).toHaveValue('ทดสอบเน็ตหลุด');
        await dialog.getByRole('button', { name: 'ลองอีกครั้ง' }).click();
        await expect(dialog).toBeHidden();
        await expect(await rows(page, 'ทดสอบเน็ตหลุด')).toHaveCount(1);
      });

      test(`ช่องจดเร็ว (${fault}): ข้อความคงอยู่ · ลองอีกครั้งได้รายการเดียว`, async ({ page }) => {
        await open(page, fault);
        const input = page.locator('#quick-text');
        await input.fill('กาแฟทดสอบ 65');
        await page.locator('.quick').getByRole('combobox', { name: 'หมวด' }).selectOption({ index: 1 });
        await input.press('Enter');
        await expect(page.locator('.quick-error')).toContainText('เชื่อมต่อ');
        await expect(input).toHaveValue('กาแฟทดสอบ 65');
        await page.locator('.quick').getByRole('button', { name: 'ลองอีกครั้ง' }).click();
        await expect(input).toHaveValue('');
        await expect(await rows(page, 'กาแฟทดสอบ')).toHaveCount(1);
      });
    }

    test('บันทึกเข้าแล้ว แต่แก้ยอดก่อนลองอีกครั้ง: ไม่เขียนทับ ไม่เพิ่มซ้ำ และบอกผู้ใช้', async ({ page }) => {
      await open(page, 'lost');
      const dialog = await fillDialog(page, 'ทดสอบแก้ยอด');
      await expect(dialog.getByRole('alert')).toContainText('เชื่อมต่อ');
      await page.locator('#entry-amount').fill('999');
      // แก้ช่องแล้วข้อความเตือนหาย ปุ่มกลับเป็น "บันทึก" (รหัสรายการยังเดิม)
      await dialog.getByRole('button', { name: 'บันทึก', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('บันทึกไปแล้ว');
      await dialog.getByRole('button', { name: 'ยกเลิก' }).click();
      const found = await rows(page, 'ทดสอบแก้ยอด');
      await expect(found).toHaveCount(1);
      await expect(found).toContainText('฿120.00');
    });

    test('แก้รายการแล้วลองอีกครั้ง: "เลิกทำ" ต้องกลับเป็นยอดก่อนแก้', async ({ page }) => {
      await open(page, 'lost');
      await openDesktopView(page, 'รายรับ-รายจ่าย');
      await page.getByRole('button', { name: /แก้ไข ข้าวมันไก่/ }).first().click();
      const dialog = page.locator('dialog[open]');
      await page.locator('#entry-amount').fill('150');
      await dialog.getByRole('button', { name: 'บันทึกการแก้ไข' }).click();
      await dialog.getByRole('button', { name: 'ลองอีกครั้ง' }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('button', { name: 'เลิกทำ' }).click();
      await expect(page.locator('.ledger-tx').filter({ hasText: 'ข้าวมันไก่' })).toContainText('฿65.00');
    });

    test('จดเร็ว: พิมพ์ทับเป็นรายการอื่นหลังบันทึกเข้าแล้ว บอกวิธีเริ่มรายการใหม่', async ({ page }) => {
      await open(page, 'lost');
      const input = page.locator('#quick-text');
      const pick = () => page.locator('.quick').getByRole('combobox', { name: 'หมวด' }).selectOption({ index: 1 });
      await input.fill('กาแฟทดสอบ 65');
      await pick();
      await input.press('Enter');
      await expect(page.locator('.quick-error')).toContainText('เชื่อมต่อ');
      await input.fill('ข้าวทดสอบ 50');
      await input.press('Enter');
      await expect(page.locator('.quick-error')).toContainText('กด Esc');
      await input.press('Escape');
      await input.fill('ข้าวทดสอบ 50');
      await pick();
      await input.press('Enter');
      await expect(input).toHaveValue('');
      await expect(await rows(page, 'กาแฟทดสอบ')).toHaveCount(1);
      await expect(page.locator('.ledger-tx').filter({ hasText: 'ข้าวทดสอบ' })).toHaveCount(1);
    });

    test('จดเร็ว: ระหว่างบันทึกกด Esc ไม่ล้างร่าง · ปุ่มคงโฟกัสและกดลองอีกครั้งด้วยคีย์บอร์ดได้', async ({ page }) => {
      await open(page, 'lost', 1500);
      const input = page.locator('#quick-text');
      const button = page.locator('.quick button[type="submit"]');
      await input.fill('นมทดสอบ 30');
      await page.locator('.quick').getByRole('combobox', { name: 'หมวด' }).selectOption({ index: 1 });
      const idle = (await button.boundingBox())!.width;
      await button.focus();
      await button.press('Enter');
      await expect(button).toHaveText('กำลังบันทึก…');
      expect((await button.boundingBox())!.width).toBe(idle);
      await input.press('Escape');
      await expect(input).toHaveValue('นมทดสอบ 30');
      await button.focus();
      await expect(button).toHaveText('ลองอีกครั้ง');
      expect((await button.boundingBox())!.width).toBe(idle);
      await expect(button).toBeFocused();
      await button.press('Enter');
      await expect(input).toHaveValue('');
      await expect(await rows(page, 'นมทดสอบ')).toHaveCount(1);
    });

    test('จดเร็วข้อความเดิมสองครั้งหลังสำเร็จ = สองรายการ (รหัสใหม่ทุกร่าง)', async ({ page }) => {
      await open(page, 'down');
      const input = page.locator('#quick-text');
      const pick = () => page.locator('.quick').getByRole('combobox', { name: 'หมวด' }).selectOption({ index: 1 });
      await input.fill('ชาทดสอบ 20');
      await pick();
      await input.press('Enter');
      await expect(page.locator('.quick-error')).toBeVisible();
      await input.press('Enter');
      await expect(input).toHaveValue('');
      await input.fill('ชาทดสอบ 20');
      await pick();
      await input.press('Enter');
      await expect(input).toHaveValue('');
      await expect(await rows(page, 'ชาทดสอบ')).toHaveCount(2);
    });
  });
}
