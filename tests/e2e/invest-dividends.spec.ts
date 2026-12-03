import { expect, test, type Page } from '@playwright/test';
import { obscured, openHarness, overflowing, watch } from './helpers/layoutChecks';

/**
 * Analytics · Dividends (แบบร่าง 12) บนหน้าทดสอบ (ข้อมูลสมมติ ไม่ต่อฐานข้อมูล)
 * ?investDemo=1 = มีหุ้นและปันผล · ?investDemo=norate = ปันผลหนึ่งรายการไม่มีเรต · ไม่มีข้อมูลลงทุน = หน้าว่าง
 */
const WIDTHS = [360, 390, 1280, 1440] as const;

async function open(page: Page, demo: string | null) {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`/harness.html?seed=1${demo ? `&investDemo=${demo}` : ''}#/invest/analytics/dividends`);
  await expect(page.getByRole('heading', { name: 'Analytics · Dividends', level: 2 })).toBeVisible({ timeout: 20_000 });
}

for (const width of WIDTHS) {
  test.describe(`Analytics · Dividends ${width}px`, () => {
    test.use({ viewport: { width, height: width >= 1024 ? 900 : 800 }, locale: 'en-US', timezoneId: 'Asia/Bangkok' });

    test('การ์ดตามแบบร่าง · ค่าก่อนภาษี · เฉลี่ยต่อเดือน · การ์ดที่รอเฟส B · สลับ Yield/Payout · ไม่ล้นจอ', async ({ page }) => {
      const seen = watch(page);
      await open(page, '1');
      for (const name of ['Yield', 'Dividends', 'Yield/Payout', 'Passive income diversification', 'Dividends received', 'Dividends received by holding']) {
        await expect(page.getByRole('heading', { name, level: 2, exact: true })).toBeVisible();
      }
      for (const name of ['Dividend rating', 'Average annual growth', 'Future payments']) {
        const card = page.getByRole('region', { name });
        await expect(card).toContainText('Available after automatic data is enabled');
      }
      const div = page.locator('section[aria-labelledby="dv-div-title"]');
      await expect(div).toContainText('annually');
      await expect(div).toContainText('monthly');
      await expect(div).toContainText('average of the last 12 months');
      const payout = page.getByRole('button', { name: /^Payout/ });
      await payout.click();
      await expect(payout).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('list', { name: 'Payout by holding' })).toBeAttached();
      expect(await overflowing(page), 'ล้นจอ').toEqual([]);
      expect(await obscured(page), 'ถูกบัง').toEqual([]);
      expect(seen.external, 'คำขอออกนอกเครื่อง').toEqual([]);
      expect(seen.errors, 'error ใน console').toEqual([]);
    });

    test('Payouts by holding: Tab หยุดแถวแรก ลูกศรเลื่อนแถว · แถวมีชื่อให้ screen reader', async ({ page }) => {
      await open(page, '1');
      const list = page.getByRole('list', { name: /^Payouts by holding. Use arrow keys/ });
      const rows = list.getByRole('listitem');
      await expect(rows.first()).toHaveAttribute('tabindex', '0');
      await expect(rows.first()).toHaveAttribute('aria-label', /%/);
      if ((await rows.count()) > 1) {
        await expect(rows.nth(1)).toHaveAttribute('tabindex', '-1');
        await rows.first().focus();
        await page.keyboard.press('ArrowDown');
        await expect(rows.nth(1)).toBeFocused();
      }
    });

    test('สลับ ฿ THB: ยอดเป็นบาท', async ({ page }) => {
      await open(page, '1');
      await page.getByRole('button', { name: '฿ THB', exact: true }).click();
      await expect(page.locator('section[aria-labelledby="dv-div-title"]')).toContainText('฿');
      await page.getByRole('button', { name: '$ USD', exact: true }).click();
    });

    test('ปันผลไม่มีเรต: แจ้งรายการที่ขาด และติดป้าย Incomplete', async ({ page }) => {
      await open(page, 'norate');
      await expect(page.getByText('Incomplete', { exact: false }).first()).toBeVisible();
      await expect(page.locator('section[aria-labelledby="dv-div-title"]')).toContainText('Incomplete');
    });
  });
}

test.describe('Analytics · Dividends ไม่มีข้อมูลลงทุน', () => {
  test.use({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
  test('หน้าว่างบอกขั้นต่อไป', async ({ page }) => {
    await openHarness(page);
    await page.goto('/harness.html?seed=1#/invest/analytics/dividends');
    await expect(page.getByRole('heading', { name: 'No US stocks yet', level: 2 })).toBeVisible({ timeout: 20_000 });
  });
});
