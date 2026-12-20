import { expect, test, type Page } from '@playwright/test';

/**
 * กราฟรายจ่าย 6 เดือนในการ์ดคงเหลือ (home v2 PR 3 · กฎ R31 เจ้าของอนุมัติ 5 ธ.ค. 2569) + ข้อ L (สีรายจ่ายส้มในรายการล่าสุด)
 * ข้อมูลสมมติจาก harness: ใส่ข้อมูลตัวอย่างวันที่ 20 พ.ย. 2569 แล้วเลื่อนนาฬิกาเป็น 10 ก.พ. 2570 (ข้อมูลอยู่ใน IndexedDB เดิม)
 * → ก.ย./ต.ค. ไม่มีข้อมูล · พ.ย. รายจ่าย ฿65.00 · ธ.ค./ม.ค. ฿0.00 · ก.พ. (นี้) ยังไม่จบเดือน
 */
async function open(page: Page, theme: 'dark' | 'light'): Promise<void> {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.clock.setFixedTime(new Date('2026-11-20T03:00:00Z'));
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
  await page.clock.setFixedTime(new Date('2027-02-10T03:00:00Z'));
  await page.reload();
  await expect(page.locator('.hv-balance')).toBeVisible({ timeout: 20_000 });
  if (theme === 'light') {
    await page.locator('nav.drawer').getByRole('button', { name: /^ธีม/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  }
}
const chart = (page: Page) => page.locator('.hv-balance .hv-chart');
const bar = (page: Page, name: RegExp) => chart(page).getByRole('button', { name });

for (const scheme of ['dark', 'light'] as const) {
  for (const width of [1280, 1440]) {
    test.describe(`กราฟรายจ่าย 6 เดือน ${scheme === 'dark' ? 'มืด' : 'สว่าง'} ${width}px`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

      test('6 แท่ง ก.ย.–ก.พ. · ป้ายมาก/น้อยสุดเฉพาะเดือนที่จบแล้ว (ยอดเท่ากัน = เดือนใหม่กว่า) · ค่าเฉลี่ยไม่นับเดือนนี้', async ({ page }) => {
        await open(page, scheme);
        await expect(chart(page).getByRole('heading', { name: 'รายจ่าย 6 เดือนล่าสุด' })).toBeVisible();
        await expect(chart(page).locator('.hv-bar-month')).toHaveText(['ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ. (นี้)']);
        await expect(bar(page, /^พ\.ย\. · ใช้มากสุด/)).toBeVisible();
        await expect(bar(page, /^ม\.ค\. · ใช้น้อยสุด/)).toBeVisible();
        await expect(bar(page, /^ก\.พ\. \(นี้\) · .*ยังไม่จบเดือน · ไม่นับในค่าเฉลี่ย$/)).toBeVisible();
        await expect(bar(page, /^ก\.ย\. · ไม่มีข้อมูล$/)).toBeVisible();
        // (6,500 + 0 + 0) ÷ 3 = 2,166.67 → 2,167 สตางค์ (R31.6)
        await expect(chart(page).getByText('ค่าเฉลี่ย 3 เดือนที่จบแล้ว ฿21.67')).toBeVisible();
        expect(await page.locator('.hv-balance').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      });

      test('ตัวเลขซ่อนจนชี้แท่ง หรือเปิดสวิตช์ "แสดงตัวเลข" · tooltip ขึ้นตอนชี้/โฟกัส · กดปักหมุด Esc ปลด', async ({ page }) => {
        await open(page, scheme);
        const nov = bar(page, /^พ\.ย\./);
        const num = nov.locator('.hv-bar-num');
        await expect(num).toBeHidden();
        await nov.hover();
        await expect(num).toBeVisible();
        const tip = chart(page).locator('.hv-bar-col').nth(2).locator('.hv-bar-tip');
        await expect(tip).toBeVisible();
        await expect(tip).toContainText('รายจ่าย ฿65.00');
        await expect(tip).toContainText('สูงกว่าค่าเฉลี่ย ฿43.33 (+199.95%)');
        await page.mouse.move(5, 5);
        await expect(tip).toBeHidden();

        const sw = chart(page).getByRole('switch', { name: 'แสดงตัวเลขบนกราฟรายจ่าย' });
        await sw.click();
        await expect(sw).toHaveAttribute('aria-checked', 'true');
        await expect(num).toBeVisible();
        await sw.click();
        await expect(num).toBeHidden();

        const dec = bar(page, /^ธ\.ค\./);
        await dec.focus();
        const decTip = chart(page).locator('.hv-bar-col').nth(3).locator('.hv-bar-tip');
        await expect(decTip).toBeVisible();
        // Esc ซ่อน tooltip ได้แม้ไม่ได้ปักหมุด (WCAG 1.4.13)
        await page.keyboard.press('Escape');
        await expect(decTip).toBeHidden();
        await expect(dec).toBeFocused();
        const decCol = chart(page).locator('.hv-bar-col').nth(3);
        await page.keyboard.press('Enter');
        await expect(decCol).toHaveAttribute('data-pinned', '');
        await expect(decTip).toBeVisible();
        await expect(dec).toHaveAttribute('aria-pressed', 'true'); // บอกสถานะปักหมุดให้โปรแกรมอ่านจอ (mobile-v1 PR 2 ใช้ร่วมกับคอม)
        await page.keyboard.press('Escape');
        await expect(decCol).not.toHaveAttribute('data-pinned', /.*/);
        await expect(dec).toHaveAttribute('aria-pressed', 'false');
        await expect(decTip).toBeHidden();
        await expect(dec).toBeFocused();
      });

      test('ข้อ L: จำนวนเงินรายจ่ายในรายการล่าสุดของหน้าภาพรวมเป็นสีส้ม v2 (--hv-expense)', async ({ page }) => {
        await open(page, scheme);
        const amount = page.locator('.hv-home .tx-expense').first();
        await expect(amount).toBeVisible();
        const [color, token] = await amount.evaluate((el) => {
          const probe = document.createElement('span');
          probe.style.color = 'var(--hv-expense)';
          el.parentElement!.appendChild(probe);
          const t = getComputedStyle(probe).color;
          probe.remove();
          return [getComputedStyle(el).color, t];
        });
        expect(color).toBe(token);
      });
    });
  }
}

for (const scheme of ['dark', 'light'] as const) {
  test.describe(`กราฟรายจ่าย 1024px ${scheme === 'dark' ? 'มืด' : 'สว่าง'}`, () => {
    test.use({ viewport: { width: 1024, height: 800 }, colorScheme: scheme, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
    test('การ์ดคงเหลือไม่ล้น (กว้าง/สูง) · บรรทัดสถานะท้ายการ์ดยังเห็น', async ({ page }) => {
      await open(page, scheme);
      const card = page.locator('.hv-balance');
      expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      // คอลัมน์แคบ: ไม่มีตัวเลขบนแท่งและสวิตช์ (ไม่ตัด/ไม่ปัดยอด R8) · ยอดเต็มยังอยู่ใน tooltip
      await expect(card.locator('.hv-chart-switch')).toBeHidden();
      const nov = card.locator('.hv-bar-btn').nth(2);
      await nov.hover();
      await expect(nov.locator('.hv-bar-num')).toBeHidden();
      await expect(card.locator('.hv-bar-col').nth(2).locator('.hv-bar-tip')).toContainText('รายจ่าย ฿65.00');
      // ป้ายของแท่งสูงสุด (สูง 100%) ต้องไม่ล้นขึ้นไปทับหัวกราฟ
      const overlap = await card.evaluate((el) => {
        const head = el.querySelector('.hv-chart-head')!.getBoundingClientRect().bottom;
        return [...el.querySelectorAll('.hv-bar-stack')].some((s) => s.getBoundingClientRect().top < head - 0.5);
      });
      expect(overlap).toBe(false);
      await expect(card.locator(':scope > .hv-note').last()).toBeInViewport();
    });
  });
}

for (const w of [360, 390]) {
  test.describe(`ต่ำกว่า 1024px (${w}px): กราฟ 6 เดือนแบบแตะ`, () => {
    test.use({ viewport: { width: w, height: 800 }, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
    test(`${w}px`, async ({ page }) => {
      await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
      await page.clock.setFixedTime(new Date('2026-11-20T03:00:00Z'));
      await page.goto('/harness.html?seed=1');
      await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.hv-chart')).toBeVisible();
      await expect(page.locator('.hv-chart-switch')).toBeHidden(); // ไม่มีสวิตช์ "แสดงตัวเลข" บนมือถือ
      const pick = page.locator('.hv-pick');
      await expect(pick).toContainText('เดือนนี้ยังไม่จบ');
      const first = page.locator('.hv-bar-btn').first();
      expect((await first.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      await first.click();
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await expect(pick).not.toContainText('เดือนนี้ยังไม่จบ');
      await first.click(); // แตะซ้ำ = เลิกเลือก
      await expect(first).toHaveAttribute('aria-pressed', 'false');
      await expect(pick).toContainText('เดือนนี้ยังไม่จบ');
      await expect(page.locator('.hv-bar-tip').first()).toBeHidden();
    });
  });
}
