import { expect, test, type Page } from '@playwright/test';
import { obscured, overflowing, watch } from './helpers/layoutChecks';

/**
 * Analytics · Growth (แบบร่าง 13) บนหน้าทดสอบ (ข้อมูลสมมติ ไม่ต่อฐานข้อมูล)
 * ?investDemo=1 = มีหุ้นราคาครบ · ไม่ใส่ = ยังไม่มีหุ้น
 */
const WIDTHS = [360, 390, 1280, 1440] as const;

async function open(page: Page, demo: string | null) {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`/harness.html?seed=1${demo ? `&investDemo=${demo}` : ''}#/invest/analytics/growth`);
  await expect(page.getByRole('heading', { name: 'Analytics · Growth', level: 2 })).toBeVisible({ timeout: 20_000 });
}

for (const width of WIDTHS) {
  test.describe(`Analytics · Growth ${width}px`, () => {
    test.use({ viewport: { width, height: width >= 1024 ? 900 : 800 }, locale: 'en-US', timezoneId: 'Asia/Bangkok' });

    test('การ์ดรอเฟส B · ผลตอบแทนรายเดือน (ช่วงเวลา + View details) · Holdings performance · ไม่ล้นจอ', async ({ page }) => {
      const seen = watch(page);
      await open(page, '1');
      await expect(page.getByRole('heading', { name: 'Portfolio value', level: 2 })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Portfolio performance', level: 2 })).toBeVisible();
      await expect(page.locator('.gr-soon').getByText('Available after automatic data is enabled')).toHaveCount(2);

      const ret = page.locator('section[aria-labelledby^="gr-ret-title"]');
      await expect(ret.getByRole('img', { name: /Monthly returns chart/ })).toBeVisible();
      await expect(ret.getByText('Based on THB values (R25)')).toBeVisible(); // สลับ $ แล้วไม่งง: บอกว่าคิดจากมูลค่าบาท
      await expect(ret.getByText('0%', { exact: true })).toBeVisible();
      const periods = ret.getByRole('group', { name: 'Period' });
      await periods.getByRole('button', { name: 'All', exact: true }).click();
      await expect(periods.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('heading', { name: 'Monthly returns', level: 3 })).toBeHidden();
      await ret.getByRole('button', { name: 'View details' }).click();
      await expect(page.getByRole('heading', { name: 'Monthly returns', level: 3 })).toBeVisible();
      await expect(ret.getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');

      const hold = page.locator('section[aria-labelledby="gr-hold-title"]');
      await expect(hold.getByRole('list', { name: 'Gain or loss of each holding' }).getByRole('listitem').first()).toContainText('%');

      expect(await overflowing(page), 'ล้นจอ').toEqual([]);
      expect(await obscured(page), 'ถูกบัง').toEqual([]);
      expect(seen.external, 'คำขอออกนอกเครื่อง').toEqual([]);
      expect(seen.errors, 'error ใน console').toEqual([]);
    });

    test('ยังไม่มีหุ้น: สถานะว่าง ไม่มีตัวเลขปลอม', async ({ page }) => {
      await open(page, null);
      await expect(page.getByRole('heading', { name: 'No US stocks yet', level: 2 })).toBeVisible();
      await expect(page.locator('.gr-page').getByText(/[+-]\d+(\.\d+)?%/)).toHaveCount(0);
    });
  });
}
