import { expect, test, type Page } from './helpers/test';
import { openDesktopView } from './helpers/nav';

/**
 * แถบข้างของหน้ารายรับ-รายจ่ายธีมอวกาศ (PR 4): เป้าออม R33.1 · หลุมดำงบ R33.2 · กลุ่มดาว R33.4 · ฝนดาวตกฉลอง
 * ข้อมูลสมมติ (harness · นาฬิกา 20 พ.ย. 2569): รายรับ 30,000.00 รายจ่าย 65.00 (ข้าวมันไก่) → net เดือนนี้ 29,935.00
 */
async function open(page: Page, query: string): Promise<void> {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`/harness.html?seed=1${query}`);
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
  await openDesktopView(page, 'รายรับ-รายจ่าย');
  await expect(page.locator('.ls-page')).toBeVisible();
}

for (const width of [1280, 1440]) {
  test.describe(`แถบข้างธีมอวกาศ ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

    test('หลุมดำ: ใช้ไป 65.00 จากงบ 100.00 = 65.00% · เป้าออมถึงแล้วและฉลองครั้งแรกของวัน (ครั้งเดียว) · กดฉลองอีกครั้งได้', async ({ page }) => {
      await open(page, '&budget=10000&goal=2000000');
      const side = page.locator('.ls-side');
      await expect(side.locator('.ls-hole-main')).toContainText('65.00%');
      await expect(side.locator('.ls-hole-sub')).toContainText('฿65.00');
      await expect(side.locator('.ls-hole-sub')).toContainText('฿100.00');
      await expect(side.locator('.ls-goal-state')).toHaveText('✓ ถึงเป้าออมแล้ว');
      await expect(side.getByText('คงเหลือของเดือน (รายรับ − รายจ่าย)')).toBeVisible();
      await expect(page.locator('.ls-shower')).toHaveCount(1); // เปิดหน้าครั้งแรกของวันและถึงเป้าอยู่แล้ว
      await page.reload();
      await expect(page.locator('.ls-page')).toBeVisible();
      await expect(page.locator('.ls-shower')).toHaveCount(0); // ฉลองแล้ววันนี้
      await page.locator('.ls-side').getByRole('button', { name: 'ฉลองอีกครั้ง' }).click();
      await expect(page.locator('.ls-shower')).toHaveCount(1);
    });

    test('ใช้เกิน 90% ของงบ: โทนส้มแดงและบอกว่าใกล้เต็ม · ใช้เกินงบบอกส่วนเกิน', async ({ page }) => {
      await open(page, '&budget=7000'); // 65.00 จาก 70.00 = 92.86%
      const hole = page.locator('.ls-hole');
      await expect(hole).toHaveClass(/is-hot/);
      await expect(hole.locator('.ls-hole-over')).toContainText('ใกล้เต็มงบ');
    });

    test('ยังไม่ตั้งงบ: ไม่หาร ไม่แสดงหลุมดำ · มีปุ่มตั้งเป้างบพาไปหน้า บิลและเป้า', async ({ page }) => {
      await open(page, '');
      const hole = page.locator('.ls-hole');
      await expect(hole.locator('.ls-hole-art')).toHaveCount(0);
      await hole.getByRole('button', { name: 'ตั้งเป้างบ' }).click();
      await expect(page.getByRole('heading', { name: /บิลและเป้า/ }).first()).toBeVisible();
    });

    test('กลุ่มดาว: กดดาวหมวด = กรองรายการ · กดซ้ำ = ล้าง · ชื่อดาวบอกสัดส่วน', async ({ page }) => {
      await open(page, '&budget=10000');
      const star = page.locator('.ls-star').first();
      await expect(star).toHaveAttribute('aria-pressed', 'false');
      await expect(star.locator('.ls-star-name')).toContainText('100.00%'); // หมวดเดียวมีรายจ่าย
      await star.click();
      await expect(star).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.ls-page .ledger-tx')).toHaveCount(1);
      await expect(page.locator('.ls-page .ledger-tx').first()).toContainText('ข้าวมันไก่');
      await star.click();
      await expect(star).toHaveAttribute('aria-pressed', 'false');
      expect(await page.locator('.ls-page .ledger-tx').count()).toBeGreaterThan(1);
    });

    test('ฉลองเมื่อบันทึกแล้ว net ข้ามเป้า (ก่อน < เป้า): เป้า 29,950.00 net 29,935.00 → เพิ่มรายรับ 20.00', async ({ page }) => {
      await open(page, '&goal=2995000');
      await expect(page.locator('.ls-shower')).toHaveCount(0);
      await expect(page.locator('.ls-goal-state')).toContainText('ถึงเป้า');
      await page.locator('.ls-page').getByRole('button', { name: 'เพิ่มรายการ' }).click();
      const dlg = page.locator('dialog.ls-dialog[open]');
      await dlg.getByRole('radio', { name: 'รายรับ' }).check();
      await dlg.locator('#entry-amount').fill('20');
      await dlg.locator('#entry-memo').fill('ทดสอบข้ามเป้า');
      await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
      await expect(page.locator('.ls-shower')).toHaveCount(1);
      await expect(page.locator('.ls-goal-state')).toHaveText('✓ ถึงเป้าออมแล้ว');
    });

    test('reduced-motion: ไม่มีฝนดาวตกและไม่มีปุ่มฉลองอีกครั้ง แต่ยังบอกว่าถึงเป้า', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, '&budget=10000&goal=2000000');
      await expect(page.locator('.ls-goal-state')).toHaveText('✓ ถึงเป้าออมแล้ว');
      await expect(page.locator('.ls-shower')).toBeHidden();
      await expect(page.locator('.ls-side').getByRole('button', { name: 'ฉลองอีกครั้ง' })).toBeHidden();
    });

    test('วงโคจรหมุนรอบกึ่งกลางหลุมดำ: ดาวเคราะห์น้อยอยู่ห่างศูนย์กลางเท่าเดิมทุกเวลา', async ({ page }) => {
      await open(page, '&budget=10000');
      const dist = () =>
        page.evaluate(() => {
          const svg = document.querySelector('.ls-hole-art')!.getBoundingClientRect();
          const a = document.querySelector('.ls-asteroid')!.getBoundingClientRect();
          return Math.hypot(a.left + a.width / 2 - (svg.left + svg.width / 2), a.top + a.height / 2 - (svg.top + svg.height / 2));
        });
      const d1 = await dist();
      await page.waitForTimeout(1500);
      const d2 = await dist();
      expect(d1).toBeGreaterThan(20);
      expect(Math.abs(d1 - d2)).toBeLessThan(2);
    });

    test('แถบข้างไม่ทำให้หน้าล้นจอ', async ({ page }) => {
      await open(page, '&budget=10000&goal=2000000');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
}

test.describe('มือถือและโหมดสว่าง: แถบข้างไม่โผล่', () => {
  test.describe('มือถือ 390', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
    test('ซ่อนแถบข้างและฝนดาวตก', async ({ page }) => {
      await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1&budget=10000&goal=2000000&view=ledger');
      await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.ls-side')).toBeHidden();
      await expect(page.locator('.ls-shower')).toHaveCount(0);
    });
  });
});

test.describe('ตัวกรอง "ทุกเดือน": แถบข้างใช้เดือนปัจจุบัน หัวแถบเขียน "เดือนนี้" (R33)', () => {
  test.use({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

  test('เลือกทุกเดือน → หัวแถบเป้าออม/งบเป็น "เดือนนี้" · ตัวเลขยังเป็นของเดือนปัจจุบัน', async ({ page }) => {
    await open(page, '&budget=10000&goal=2000000');
    await expect(page.locator('#ls-goal-title')).toHaveText(/เป้าออมของ(?!เดือนนี้)/); // เลือกเดือนเจาะจงอยู่ = ชื่อเดือน
    await page.locator('#f-month').selectOption('all');
    await expect(page.locator('#ls-goal-title')).toHaveText('เป้าออมของเดือนนี้');
    await expect(page.locator('#ls-hole-title')).toHaveText('งบประมาณของเดือนนี้');
    await expect(page.locator('.ls-side .ls-hole-main')).toContainText('65.00%');
  });
});
