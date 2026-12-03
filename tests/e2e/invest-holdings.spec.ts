import { expect, test, type Page } from '@playwright/test';
import { obscured, overflowing, watch } from './helpers/layoutChecks';

/**
 * หน้า Portfolio → Holdings ของ /invest (invest-v2 · แบบร่าง 20) ตอนมีข้อมูล: harness ใส่ข้อมูลสมมติด้วย ?investDemo=1 (src/dev/investDemo.ts)
 * ตรวจ: ตาราง 4 แท็บ · ไม่มีคอลัมน์ Daily · สลับ USD/THB แล้วตัวเลขเปลี่ยน · ค้นหา · เมนู ⋯ ครบ 4 รายการ · Delete มี confirm (ไม่ลบจริงบน harness)
 * ไม่ล้นจอที่ 360/390 (มือถือต้องไม่พัง) และ 1280/1440 (คอม) · ข้อมูลสมมติทั้งหมด
 */
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;

async function openHoldings(page: Page): Promise<void> {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1&investDemo=1#/invest/portfolio/holdings');
  await expect(page.getByRole('heading', { name: 'Holdings', level: 2, exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('row', { name: /Demo Alpha Tech/ })).toBeVisible();
}

for (const w of WIDTHS) {
  test.describe(`Holdings ${w.width}px`, () => {
    test.use({ viewport: { width: w.width, height: w.height }, locale: 'en-US', timezoneId: 'Asia/Bangkok' });

    test('ตาราง My holdings: 6 หุ้น + แถวรวม · ไม่มี Daily · สลับ USD/THB แล้วตัวเลขเปลี่ยน · ไม่ล้นจอ ไม่มี error', async ({ page }) => {
      const seen = watch(page);
      await openHoldings(page);
      await expect(page.locator('.hd-table').getByRole('row')).toHaveCount(8); // หัวตาราง + 6 หุ้น + แถวรวม
      await expect(page.getByRole('columnheader', { name: 'Daily' })).toHaveCount(0);
      const first = page.getByRole('row', { name: /Demo Alpha Tech/ });
      await expect(first).toContainText('DEMA');
      await expect(first).toContainText('$');
      await expect(page.getByRole('row', { name: /Total · 6 holdings/ })).toContainText('$');
      const usdText = await first.innerText();

      await page.getByRole('button', { name: '฿ THB', exact: true }).click();
      await expect(first).toContainText('฿');
      expect(await first.innerText()).not.toBe(usdText);
      await expect(page.getByRole('row', { name: /Total · 6 holdings/ })).toContainText('฿');

      const doc = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(doc.scroll, `page scrolls sideways (${doc.scroll} > ${doc.client})`).toBeLessThanOrEqual(doc.client + 1);
      expect(await overflowing(page), 'overflowing elements').toEqual([]);
      expect(await obscured(page), 'covered controls').toEqual([]);
      expect(seen.external).toEqual([]);
      expect(seen.errors).toEqual([]);
    });

    test('4 แท็บเปลี่ยนชุดคอลัมน์ · Returns แยก 6 แหล่งกำไร (USD: แหล่งค่าเงินเป็น "—") · คีย์บอร์ดลูกศรสลับแท็บได้', async ({ page }) => {
      await openHoldings(page);
      const tabs = page.getByRole('tablist', { name: 'Holdings columns' });
      for (const name of ['My holdings', 'General', 'Dividends', 'Returns']) await expect(tabs.getByRole('tab', { name })).toBeVisible();
      await expect(tabs.getByRole('tab', { name: 'My holdings' })).toHaveAttribute('aria-selected', 'true');

      await tabs.getByRole('tab', { name: 'General' }).click();
      for (const h of ['Weight', 'Avg cost / share', 'Last price']) await expect(page.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
      await tabs.getByRole('tab', { name: 'Dividends' }).click();
      for (const h of ['Dividends (12 months)', 'Yield', 'Yield on cost']) await expect(page.getByRole('columnheader', { name: h, exact: true })).toBeVisible();

      await tabs.getByRole('tab', { name: 'Returns' }).click();
      for (const h of ['Price (unrealized)', 'Price (realized)', 'Options', 'Dividends', 'Currency', 'Fees & tax', 'Total profit']) {
        await expect(page.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
      }
      await expect(page.getByText('The currency source is not shown in USD view')).toBeVisible();
      await page.getByRole('button', { name: '฿ THB', exact: true }).click();
      await expect(page.getByText('The currency source is not shown in USD view')).toHaveCount(0);

      await tabs.getByRole('tab', { name: 'Returns' }).focus();
      await page.keyboard.press('ArrowLeft');
      await expect(tabs.getByRole('tab', { name: 'Dividends' })).toBeFocused();
      await expect(tabs.getByRole('tab', { name: 'Dividends' })).toHaveAttribute('aria-selected', 'true');
    });

    test('แบบร่าง 20: อวาตาร์ตัวอักษรย่อ + บรรทัดล่างต่อหุ้น + แท็บ/ค้นหาแถวเดียวบนคอม · มือถือไม่เปลี่ยน (ซ่อน)', async ({ page }) => {
      await openHoldings(page);
      const row = page.getByRole('row', { name: /Demo Alpha Tech/ });
      const avatar = row.locator('.hd-avatar');
      const perShare = row.locator('.hd-persub');
      if (w.width >= 1024) {
        await expect(avatar).toBeVisible();
        await expect(avatar).toHaveText('DEMA');
        await expect(perShare.first()).toBeVisible();
        await expect(perShare.first()).toContainText('$100.03'); // ต้นทุนเฉลี่ยต่อหุ้น (domain คำนวณ)
        const tabs = await page.getByRole('tablist', { name: 'Holdings columns' }).boundingBox();
        const search = await page.getByRole('searchbox', { name: 'Search' }).boundingBox();
        expect(Math.abs((tabs!.y + tabs!.height / 2) - (search!.y + search!.height / 2))).toBeLessThan(20); // อยู่แถวเดียวกัน
      } else {
        await expect(avatar).toBeHidden();
        await expect(perShare.first()).toBeHidden();
      }
    });

    test('Add stock (ปุ่ม Add บนแถบบน): คอม = dialog modal (Esc ปิด โฟกัสกลับ) · มือถือ = การ์ดในหน้าเหมือนเดิม', async ({ page }) => {
      await openHoldings(page);
      const add = page.getByRole('button', { name: 'Add', exact: true }).first();
      await add.click();
      const heading = page.getByRole('heading', { name: 'Add US stock', level: 2 });
      await expect(heading).toBeVisible();
      const dialog = page.getByRole('dialog', { name: 'Add US stock' });
      if (w.width >= 1024) {
        await expect(dialog).toBeVisible();
        await expect(dialog.getByLabel('Stock name')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      } else {
        await expect(dialog).toHaveCount(0); // ไม่ใช่ dialog บนมือถือ (การ์ดในหน้าเหมือนเดิม)
      }
    });

    test('Export CSV (คอมเท่านั้น): ดาวน์โหลดแท็บปัจจุบัน ตัวเลขตรงตาราง · ปุ่มไม่แสดงบนมือถือ', async ({ page }) => {
      await openHoldings(page);
      const btn = page.getByRole('button', { name: 'Export CSV' });
      if (w.width < 1024) {
        await expect(btn).toBeHidden();
        return;
      }
      // เก็บข้อความของไฟล์ที่สร้าง (Blob) เพื่อตรวจเนื้อหา · ไม่มีการส่งออกนอกเครื่อง
      await page.evaluate(() => {
        const w = window as unknown as { __csv?: string };
        const orig = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (b: Blob | MediaSource) => {
          void (b as Blob).text().then((t) => (w.__csv = t));
          return orig(b);
        };
      });
      const [download] = await Promise.all([page.waitForEvent('download'), btn.click()]);
      expect(download.suggestedFilename()).toMatch(/^holdings-holdings-USD-\d{4}-\d{2}-\d{2}\.csv$/);
      await page.waitForFunction(() => (window as unknown as { __csv?: string }).__csv !== undefined);
      const text = await page.evaluate(() => (window as unknown as { __csv: string }).__csv);
      const lines = text.replace(/^\uFEFF/, '').split('\r\n');
      expect(lines[0]).toBe('Currency,USD');
      expect(lines[1]).toContain('Ticker,Name,');
      expect(lines.find((l: string) => l.startsWith('DEMA,Demo Alpha Tech,30,'))).toBeTruthy();
      expect(lines.some((l: string) => l.startsWith('Total,6 holdings,'))).toBe(true);
      await page.getByRole('tab', { name: 'Returns' }).click();
      const [d2] = await Promise.all([page.waitForEvent('download'), btn.click()]);
      expect(d2.suggestedFilename()).toContain('holdings-returns-USD-');
    });

    test('ค้นหา · เรียง · Show sold', async ({ page }) => {
      await openHoldings(page);
      await page.getByRole('searchbox', { name: 'Search' }).fill('beta');
      await expect(page.locator('.hd-table').getByRole('row')).toHaveCount(3); // หัวตาราง + 1 หุ้น + แถวรวม
      await expect(page.getByRole('row', { name: /Demo Beta Health/ })).toBeVisible();
      await page.getByRole('searchbox', { name: 'Search' }).fill('zzz');
      await expect(page.getByText('No holdings match your search.')).toBeVisible();
      await page.getByRole('searchbox', { name: 'Search' }).fill('');

      await page.getByRole('combobox', { name: 'Sort by' }).selectOption('value');
      await page.getByRole('button', { name: /Sort direction/ }).click(); // มาก → น้อย
      const firstName = await page.locator('.hd-table').getByRole('row').nth(1).getByRole('rowheader').innerText();
      expect(firstName).toContain('DEMA'); // 30 หุ้น × ราคาสูงสุดในข้อมูลสมมติ

      await page.getByRole('checkbox', { name: /Show sold/ }).check();
      await expect(page.getByRole('checkbox', { name: /Show sold/ })).toBeChecked();
    });

    test('Delete: Esc ปิด confirm แล้วโฟกัสกลับปุ่ม ⋯ · ปุ่ม Delete N records ลบจริง แถวหาย โฟกัสไปหัวข้อหน้า · Tab วนอยู่ในกรอบ', async ({ page }) => {
      await openHoldings(page);
      const more = page.getByRole('button', { name: 'Actions for DEMB' });
      await more.click();
      await page.getByRole('menuitem', { name: 'Delete all records', exact: true }).click();
      const dialog = page.getByRole('alertdialog', { name: /Delete DEMB/ });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Delete 1 record' })).toBeVisible(); // DEMB มี 1 รายการซื้อ
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused(); // วนกลับต้นกรอบ
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(more).toBeFocused();

      await more.click();
      await page.getByRole('menuitem', { name: 'Delete all records', exact: true }).click();
      await page.getByRole('button', { name: 'Delete 1 record' }).click();
      await expect(page.getByText('Deleted DEMB: 1 record')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Holdings', level: 2, exact: true })).toBeFocused();
      // ลบรายการหมดแล้ว สินทรัพย์ยังอยู่ (ไม่เคยขาย จึงไม่ซ่อน) · ตัวเลขของแถวเป็น 0
      await expect(page.getByRole('row', { name: /Demo Beta Health/ }).getByRole('cell').first()).toHaveText('0');
      await expect(page.getByRole('row', { name: /Demo Beta Health/ })).toContainText('$0.00');
    });

    test('เมนู ⋯: 4 รายการ · Open holding ขยายรายละเอียด · Delete มี confirm และ Keep ไม่ลบ · Esc ปิดแล้วโฟกัสกลับปุ่ม', async ({ page }) => {
      await openHoldings(page);
      const more = page.getByRole('button', { name: 'Actions for DEMA' });
      await more.click();
      const menu = page.getByRole('menu', { name: 'Actions for DEMA' });
      // คอม: มี 'Edit sector' และ 'Delete asset' (ปิดเพราะ DEMA ยังมีรายการ · เหตุผลอยู่ในข้อความ) · มือถือ: ไม่มีสองรายการนี้ (หน้าตาเหมือนเดิม)
      await expect(menu.getByRole('menuitem')).toHaveText(w.width >= 1024 ? ['Add a transaction', 'Open holding', 'Update price/rate', 'Edit sector', 'Delete all records', /^Delete asset/] : ['Add a transaction', 'Open holding', 'Update price/rate', 'Delete all records']);
      await expect(menu.getByRole('menuitem').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(more).toBeFocused();

      await more.click();
      await menu.getByRole('menuitem', { name: 'Open holding' }).click();
      await expect(page.locator('dl[aria-label="Details of DEMA"]')).toBeVisible();

      await more.click();
      await menu.getByRole('menuitem', { name: 'Delete all records', exact: true }).click();
      const dialog = page.getByRole('alertdialog', { name: /Delete DEMA/ });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused();
      await dialog.getByRole('button', { name: 'Keep' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('row', { name: /Demo Alpha Tech/ })).toBeVisible(); // ยังอยู่

      await more.click();
      await menu.getByRole('menuitem', { name: 'Add a transaction' }).click();
      await expect(page.getByRole('heading', { level: 2, name: /DEMA/ }).first()).toBeVisible();
    });

    test('Edit sector (คอมเท่านั้น): เติมค่าเดิม · บันทึกแล้วจำค่า · ว่าง = ล้างค่า · Esc ปิดแล้วโฟกัสกลับปุ่ม ⋯', async ({ page }) => {
      test.skip(w.width < 1024, 'ช่อง sector มีเฉพาะบนคอม');
      await page.route((url) => !/^(localhost|127.0.0.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1&investDemo=cat#/invest/portfolio/holdings');
      const more = page.getByRole('button', { name: 'Actions for DEMA' });
      await expect(more).toBeVisible({ timeout: 20_000 });
      await more.click();
      await page.getByRole('menu', { name: 'Actions for DEMA' }).getByRole('menuitem', { name: 'Edit sector' }).click();
      const dialog = page.getByRole('dialog', { name: /Edit sector/ });
      const input = dialog.getByLabel('Sector', { exact: true });
      await expect(input).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(more).toBeFocused();

      await more.click();
      await page.getByRole('menu', { name: 'Actions for DEMA' }).getByRole('menuitem', { name: 'Edit sector' }).click();
      await input.fill('Health Care');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText('Sector saved')).toBeVisible();
      await expect(dialog).toHaveCount(0);

      await more.click();
      await page.getByRole('menu', { name: 'Actions for DEMA' }).getByRole('menuitem', { name: 'Edit sector' }).click();
      await expect(input).toHaveValue('Health Care');
      await input.fill('');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText('Sector cleared')).toBeVisible();
    });

    test('ราคาล่าสุด 0 = ไม่มีราคา: ป้าย No price · หน่วยยังอยู่ · Weight เป็น — ทุกแถว · ไม่มีข้อความ Allocation by value', async ({ page }) => {
      const seen = watch(page);
      await page.route((url) => !/^(localhost|127.0.0.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1&investDemo=zeroprice#/invest/portfolio/holdings');
      const row = page.getByRole('row', { name: /Demo Beta Health/ });
      await expect(row).toBeVisible({ timeout: 20_000 });
      await expect(row.locator('.hd-badge')).toHaveText('No price');
      await expect(row).toContainText('40'); // หน่วยยังอยู่ ไม่กลายเป็น 0
      await expect(row).not.toContainText("Couldn't load");
      await expect(page.getByRole('row', { name: /Demo Alpha Tech/ }).locator('.hd-badge')).toHaveCount(0);
      await expect(page.getByText('Some holdings have no price or exchange rate')).toBeVisible();
      await expect(page.getByText('Allocation by value')).toHaveCount(0);
      expect(await overflowing(page)).toEqual([]);
      expect(seen.errors).toEqual([]);
    });
  });
}
