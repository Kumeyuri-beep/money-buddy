import { expect, test, type Page } from '@playwright/test';
import { obscured, overflowing, watch } from './helpers/layoutChecks';

/**
 * ฟอร์มบันทึกราคา/อัตราของหุ้นสหรัฐ (?investDemo=cash&priceSave=…): บันทึกล้มแล้วโฟกัสคีย์บอร์ดต้องยังอยู่ในฟอร์ม (Esc ปิดได้)
 * และกรณีราคาเข้าแล้วแต่อัตราไม่เข้าต้องบอกตามจริง · ข้อมูลสมมติ ไม่ต่อฐานข้อมูล
 * priceSave: ratefail = อัตราล้ม · fail = ราคาล้ม · ok = สำเร็จ (หน่วง 300ms · ok หน่วง 1000ms ให้ตรวจสถานะกำลังบันทึกได้)
 */
const WIDTHS = [360, 390, 1280, 1440] as const;

async function openPriceForm(page: Page, priceSave: string) {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`/harness.html?seed=1&investDemo=cash&priceSave=${priceSave}#/invest/portfolio/holdings`);
  const menu = page.getByRole('button', { name: /^Actions for / }).first();
  await expect(menu).toBeVisible({ timeout: 20_000 });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Update price/rate' }).click();
  await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toBeFocused();
  await page.getByLabel('Latest stock price (USD per share)').fill('150');
  await page.getByLabel('Latest exchange rate (THB per 1 USD)').fill('35');
}
const save = (page: Page) => page.getByRole('button', { name: /^(Save|Saving…)$/ });
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __priceCalls?: string[] }).__priceCalls ?? []);
/** กดบันทึกด้วยคีย์บอร์ด (โฟกัสอยู่ที่ปุ่ม) */
async function pressSave(page: Page) {
  await save(page).focus();
  await page.keyboard.press('Enter');
}

for (const width of WIDTHS) {
  test.describe(`บันทึกราคาหุ้นสหรัฐ ${width}px`, () => {
    test.use({ viewport: { width, height: width >= 1024 ? 900 : 800 }, locale: 'en-US', timezoneId: 'Asia/Bangkok' });

    test('ราคาเข้าแล้ว อัตราไม่เข้า: บอกตามจริง ฟอร์มและค่าที่กรอกยังอยู่ โฟกัสยังอยู่ที่ปุ่ม Save · Esc ปิดฟอร์มได้', async ({ page }) => {
      const seen = watch(page);
      await openPriceForm(page, 'ratefail');
      await pressSave(page);
      await expect(page.getByRole('alert').filter({ hasText: 'Price saved' })).toHaveText(
        'Price saved, but the exchange rate was not saved: Cannot connect. Check your internet connection and try again. Your entries are still here.',
      );
      await expect(page.getByLabel('Latest stock price (USD per share)')).toHaveValue('150');
      await expect(page.getByLabel('Latest exchange rate (THB per 1 USD)')).toHaveValue('35');
      await expect(page.getByText('Price/rate saved')).toHaveCount(0);
      await expect(save(page)).toBeFocused();
      expect(await calls(page)).toEqual(['price', 'rate']);
      expect(await overflowing(page), 'ล้นจอ').toEqual([]);
      expect(await obscured(page), 'ถูกบัง').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Actions for / }).first()).toBeFocused(); // กลับปุ่มของแถวที่เปิดฟอร์ม
      expect(seen.errors, 'error ใน console').toEqual([]);
    });

    test('ราคาล้ม: ไม่บันทึกอัตราต่อ ไม่อ้างว่าบันทึกราคาแล้ว โฟกัสยังอยู่ที่ปุ่ม Save', async ({ page }) => {
      await openPriceForm(page, 'fail');
      await pressSave(page);
      await expect(page.getByRole('alert').filter({ hasText: 'Cannot connect' })).toBeVisible();
      await expect(page.getByRole('alert').filter({ hasText: 'Price saved' })).toHaveCount(0);
      await expect(save(page)).toBeFocused();
      expect(await calls(page)).toEqual(['price']);
    });

    test('ระหว่างบันทึก: ปุ่มบอกว่ากดไม่ได้ (aria-disabled) และกดซ้ำไม่บันทึกซ้ำ · สำเร็จแล้วปิดฟอร์ม', async ({ page }) => {
      await openPriceForm(page, 'ok');
      await pressSave(page);
      await expect(save(page)).toHaveText('Saving…');
      await expect(save(page)).toHaveAttribute('aria-disabled', 'true');
      // โปรแกรมอ่านหน้าจอได้ยิน "Saving…" (ชื่อปุ่มที่เปลี่ยนขณะโฟกัสอยู่ไม่ถูกอ่านเสมอ) · ช่องกรอกแก้ไม่ได้ระหว่างบันทึก
      await expect(page.getByRole('status').filter({ hasText: 'Saving…' })).toHaveCount(1);
      await expect(page.getByLabel('Latest stock price (USD per share)')).toHaveAttribute('readonly', '');
      await page.keyboard.press('Enter');
      await page.getByLabel('Latest stock price (USD per share)').press('Enter'); // Enter ในช่องกรอกก็ต้องไม่บันทึกซ้ำ
      // ปิดฟอร์มระหว่างบันทึกไม่ได้ ผลการบันทึกจึงไม่หาย
      const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
      await expect(cancel).toHaveAttribute('aria-disabled', 'true');
      await cancel.click({ force: true });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toBeVisible();
      await expect(page.getByText('Price/rate saved')).toBeVisible();
      await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toHaveCount(0);
      expect(await calls(page)).toEqual(['price', 'rate']);
      await expect(page.getByRole('button', { name: /^Actions for / }).first()).toBeFocused();
    });

    test('กด Esc ระหว่างรอแล้วบันทึกล้ม: ฟอร์มยังเปิดและเห็นข้อความ · จบแล้วปิดด้วย Cancel ได้', async ({ page }) => {
      await openPriceForm(page, 'fail');
      await pressSave(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alert').filter({ hasText: 'Cannot connect' })).toBeVisible();
      const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
      await expect(cancel).not.toHaveAttribute('aria-disabled', 'true');
      await cancel.click();
      await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toHaveCount(0);
    });

    test('ระหว่างบันทึก เปิดฟอร์มของแถวอื่นไม่ได้ (ฟอร์มเดิมและค่าที่กรอกยังอยู่)', async ({ page }) => {
      await openPriceForm(page, 'ratefail');
      const title = await page.getByRole('heading', { name: /^Update price\/rate/ }).innerText();
      await pressSave(page);
      await page.getByRole('button', { name: /^Actions for / }).nth(1).click();
      await page.getByRole('menuitem', { name: 'Update price/rate' }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'Price saved' })).toBeVisible();
      await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toHaveText(title);
      await expect(page.getByLabel('Latest stock price (USD per share)')).toHaveValue('150');
      await expect(page.getByLabel('Latest stock price (USD per share)')).not.toHaveAttribute('readonly', '');
    });

    test('เปิดฟอร์มอื่นระหว่างบันทึก: บอกเหตุผลว่ากำลังบันทึกอยู่', async ({ page }) => {
      await openPriceForm(page, 'ok');
      await pressSave(page);
      await page.getByRole('button', { name: /^Actions for / }).nth(1).click();
      await page.getByRole('menuitem', { name: 'Update price/rate' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Still saving the price/rate' })).toHaveCount(1);
      await expect(page.getByText('Price/rate saved')).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: 'Still saving' })).toHaveCount(0);
    });

    test('เปิดฟอร์มแล้วกด Esc ทันที (โฟกัสอยู่ที่หัวข้อ): ฟอร์มปิด โฟกัสกลับปุ่มของแถว', async ({ page }) => {
      await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1&investDemo=cash&priceSave=ok#/invest/portfolio/holdings');
      const menu = page.getByRole('button', { name: /^Actions for / }).first();
      await expect(menu).toBeVisible({ timeout: 20_000 });
      await menu.click();
      await page.getByRole('menuitem', { name: 'Update price/rate' }).click();
      await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { name: /^Update price\/rate/ })).toHaveCount(0);
      await expect(menu).toBeFocused();
    });
  });
}
