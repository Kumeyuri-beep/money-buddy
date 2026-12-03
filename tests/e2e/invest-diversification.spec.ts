import { expect, test, type Page } from '@playwright/test';
import { obscured, overflowing, watch } from './helpers/layoutChecks';

/**
 * Analytics · Diversification (แบบร่าง 11) บนหน้าทดสอบ (ข้อมูลสมมติ ไม่ต่อฐานข้อมูล)
 * ?investDemo=1 = มีหุ้นราคาครบ · ?investDemo=norate = รายการหนึ่งไม่มีเรต (สัดส่วนไม่แสดง)
 */
const WIDTHS = [360, 390, 1280, 1440] as const;

async function open(page: Page, demo: string | null) {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`/harness.html?seed=1${demo ? `&investDemo=${demo}` : ''}#/invest/analytics/diversification`);
  await expect(page.getByRole('heading', { name: 'Analytics · Diversification', level: 2 })).toBeVisible({ timeout: 20_000 });
}

for (const width of WIDTHS) {
  test.describe(`Analytics · Diversification ${width}px`, () => {
    test.use({ viewport: { width, height: width >= 1024 ? 900 : 800 }, locale: 'en-US', timezoneId: 'Asia/Bangkok' });

    test('ราคาล่าสุด 0 = ไม่มีราคา: ไม่แสดงสัดส่วน และบอกชื่อหุ้นที่ขาดราคา', async ({ page }) => {
      const seen = watch(page);
      await open(page, 'zeroprice');
      const all = page.locator('section[aria-labelledby="dz-all-title"]');
      await expect(all).toContainText('Shares are not shown');
      await expect(all).toContainText('No price: DEMB');
      // หน้า Common: ธง Incomplete บอกชื่อหุ้นที่ขาดราคา
      await page.goto('/harness.html?seed=1&investDemo=zeroprice#/invest/analytics/common');
      await expect(page.getByText(/Incomplete: some stocks have no price.*No price: DEMB./)).toBeVisible({ timeout: 20_000 });
      // การ์ดกำไรแยกแหล่ง: แหล่งที่ไม่ใช้ราคายังแสดง ยอดรวมเป็น — พร้อมธง (เจ้าของสั่ง 3 ธ.ค. 2569)
      const src = page.locator('section[aria-labelledby="an-src-title"]');
      await expect(src).toContainText('Dividends (before tax)');
      await expect(src).toContainText('Incomplete');
      await expect(src).not.toContainText('Not shown yet');
      expect(await overflowing(page)).toEqual([]);
      expect(seen.errors).toEqual([]);
    });

    test('ราคาล่าสุด 0: แดชบอร์ด · Growth · Report · Dividends ไม่ขึ้นข้อผิดพลาด (นับเป็นไม่มีราคา)', async ({ page }) => {
      const seen = watch(page);
      await page.route((url) => !/^(localhost|127.0.0.1)$/.test(url.hostname), (route) => route.abort());
      for (const path of ['', 'analytics/growth', 'analytics/report', 'analytics/dividends']) {
        await page.goto(`/harness.html?seed=1&investDemo=zeroprice#/invest${path ? `/${path}` : ''}`);
        await expect(page.locator('main h2').first()).toBeVisible({ timeout: 20_000 });
        await expect(page.getByRole('alert').filter({ hasText: /too large|could not|couldn't/i })).toHaveCount(0);
      }
      expect(seen.errors).toEqual([]);
    });

    test('All holdings · กลุ่ม 5 แบบ · Buy in · Show holdings · X-Ray Soon · ไม่ล้นจอ', async ({ page }) => {
      const seen = watch(page);
      await open(page, '1');
      const all = page.locator('section[aria-labelledby="dz-all-title"]');
      await expect(all).toContainText('%');
      await expect(page.getByText('X-Ray Funds')).toBeVisible();
      // ข้อมูลสมมติไม่มี sector: เปิดที่ Classes ก่อน พร้อมข้อความบอกวิธีตั้ง sector
      await expect(page.getByRole('heading', { name: 'Asset classes', level: 2 })).toBeVisible();
      await expect(page.getByText('No stock has a sector yet')).toBeVisible();
      for (const [btn, title] of [['Classes', 'Asset classes'], ['Currencies', 'Currencies'], ['Regions', 'Regions'], ['Countries', 'Countries'], ['Sectors', 'Economy sectors']] as const) {
        await page.getByRole('group', { name: 'Group by' }).getByRole('button', { name: btn, exact: true }).click();
        await expect(page.getByRole('heading', { name: title, level: 2, exact: true })).toBeVisible();
      }
      const buyIn = page.getByRole('checkbox', { name: 'Buy in' }).first();
      await buyIn.check();
      await expect(page.getByRole('checkbox', { name: 'Buy in' }).last()).toBeChecked();
      await buyIn.uncheck();
      await page.getByRole('checkbox', { name: 'Show holdings' }).check();
      expect(await overflowing(page), 'ล้นจอ').toEqual([]);
      expect(await obscured(page), 'ถูกบัง').toEqual([]);
      expect(seen.external, 'คำขอออกนอกเครื่อง').toEqual([]);
      expect(seen.errors, 'error ใน console').toEqual([]);
    });

    test('รายการข้างโดนัท: Tab หยุดแถวแรกครั้งเดียว ลูกศรเลื่อนแถวและไฮไลต์ตาม', async ({ page }) => {
      await open(page, '1');
      const rows = page.getByRole('list', { name: /^Holdings. Use arrow keys/ }).getByRole('listitem');
      expect(await rows.count()).toBeGreaterThan(1);
      await expect(rows.first()).toHaveAttribute('tabindex', '0');
      await expect(rows.nth(1)).toHaveAttribute('tabindex', '-1');
      await rows.first().focus();
      await page.keyboard.press('ArrowDown');
      await expect(rows.nth(1)).toBeFocused();
      await expect(rows.nth(1)).toHaveClass(/is-active/);
      await page.keyboard.press('End');
      await expect(rows.last()).toBeFocused();
      await page.keyboard.press('Home');
      await expect(rows.first()).toBeFocused();
    });

    test('ลิงก์ตั้ง sector พาไป Portfolio → Holdings', async ({ page }) => {
      await open(page, '1');
      await page.getByRole('link', { name: 'Portfolio → Holdings' }).click();
      await expect(page).toHaveURL(/#\/invest\/portfolio\/holdings$/);
    });

    test('รายการไม่มีเรต: ไม่แสดงสัดส่วน บอกเหตุผล ไม่ใช้ต้นทุนแทน', async ({ page }) => {
      await open(page, 'norate');
      await expect(page.locator('section[aria-labelledby="dz-all-title"]')).toContainText('Shares are not shown');
    });
  });
}
