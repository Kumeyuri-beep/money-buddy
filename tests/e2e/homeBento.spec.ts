import { expect, test, type Page } from '@playwright/test';

/**
 * หน้าภาพรวม v2 บนคอม (home v2 PR 2 · docs/design/home-v2/README.md)
 * Bento 4 คอลัมน์ · Cash flow กลางหน้า ข้างแผนภาพมีแค่ชื่อ ตัวเลขขึ้นตอนชี้ · แถวล่าง หมวดเด่น | รายการล่าสุด 3 รายการ
 * เอฟเฟกต์: เอียงเฉพาะการ์ดสรุป · ปิดเมื่อลดการเคลื่อนไหว · มือถือไม่เปลี่ยน · ข้อมูลสมมติจาก harness
 */
/** ข้อมูลสมมติของ harness อยู่ในเดือน พ.ย. 2569 จึงตั้งวันที่เป็น 20 พ.ย. (ระบุวันอื่นได้) */
async function open(page: Page, at = '2026-11-20T03:00:00Z'): Promise<void> {
  await page.clock.setFixedTime(new Date(at));
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
}

const home = (page: Page) => page.locator('section.hv-home');
const card = (page: Page, label: string) => home(page).getByRole('region', { name: label, exact: true });

for (const scheme of ['dark', 'light'] as const) {
  for (const width of [1280, 1440]) {
    test.describe(`ภาพรวม v2 ${scheme} ${width}px`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

      test('หัวหน้า + การ์ด Bento 4 ใบตามตำแหน่ง · ไม่ล้นจอแนวนอน', async ({ page }) => {
        await open(page);
        await expect(home(page).getByRole('heading', { name: 'ภาพรวมเดือนนี้' })).toBeVisible();
        await expect(home(page).locator('.hv-month')).toHaveText('พฤศจิกายน 2569');
        const bal = (await card(page, 'ยอดคงเหลือ').boundingBox())!;
        const inc = (await card(page, 'รายรับเดือนนี้').boundingBox())!;
        const exp = (await card(page, 'รายจ่ายเดือนนี้').boundingBox())!;
        const bud = (await card(page, 'งบประมาณเดือนนี้').boundingBox())!;
        expect(Math.round(bal.height)).toBe(168 * 2 + 16);
        expect(Math.round(inc.height)).toBe(168);
        expect(inc.x).toBeGreaterThan(bal.x + bal.width);
        expect(exp.y).toBeGreaterThan(inc.y + inc.height);
        expect(bud.x).toBeGreaterThan(inc.x + inc.width);
        expect(Math.round(bud.height)).toBe(168 * 2 + 16);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      });

      test('Cash flow ข้างแผนภาพมีแค่ชื่อ · ชี้แล้วกล่องบอกจำนวนเงินและ %', async ({ page }) => {
        await open(page);
        const sankey = home(page).locator('section.sankey');
        await expect(sankey).toBeVisible();
        await expect(sankey.locator('.sankey-svg .sankey-amount')).toHaveCount(0);
        await expect(sankey.locator('.sankey-tip')).toHaveCount(0);
        const link = sankey.locator('.sankey-link').first();
        await link.scrollIntoViewIfNeeded();
        const b = (await link.boundingBox())!;
        await page.mouse.move(b.x + b.width / 2 - 2, b.y + b.height / 2);
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        const tip = sankey.locator('.sankey-tip');
        await expect(tip).toBeVisible();
        await expect(tip).toContainText('฿');
        await expect(tip).toContainText('%');
        await page.keyboard.press('Escape');
        await expect(tip).toHaveCount(0);
        // ตารางสำหรับโปรแกรมอ่านจอยังมีตัวเลขครบ
        await expect(sankey.locator('table.sankey-table td').first()).toBeAttached();
      });

      test('แถวล่าง: หมวดที่ใช้มากสุด | รายการล่าสุดไม่เกิน 3 รายการ + ดูทั้งหมด', async ({ page }) => {
        await open(page);
        await expect(card(page, 'หมวดที่ใช้มากสุด')).toBeVisible();
        const recent = home(page).locator('section.recent');
        expect(await recent.locator('li.tx').count()).toBeLessThanOrEqual(3);
        await expect(recent.getByRole('button', { name: /ดูทั้งหมด/ })).toBeVisible();
      });

      test('เลือกเดือนก่อนแล้วหัวข้อเปลี่ยน · เดือนนี้กดถัดไปไม่ได้', async ({ page }) => {
        await open(page, '2026-12-04T03:00:00Z');
        await expect(home(page).getByRole('button', { name: 'เดือนถัดไป' })).toHaveAttribute('aria-disabled', 'true');
        await home(page).getByRole('button', { name: 'เดือนก่อน' }).click();
        await expect(home(page).getByRole('heading', { name: /^ภาพรวมพฤศจิกายน 2569$/ })).toBeVisible();
        // ข้อความ "เดือนนี้" เปลี่ยนตามเดือนที่เลือก (การ์ดและหัว Cash flow)
        await expect(card(page, 'รายรับพฤศจิกายน 2569')).toBeVisible();
        // ชื่อการ์ดยาวไม่ทับลูกศรมุมการ์ด
        for (const name of ['รายรับพฤศจิกายน 2569', 'รายจ่ายพฤศจิกายน 2569']) {
          const h = (await card(page, name).locator('h3').boundingBox())!;
          const arrow = (await card(page, name).locator('.hv-corner').boundingBox())!;
          const overlap = h.x < arrow.x + arrow.width && arrow.x < h.x + h.width - 32 && h.y < arrow.y + arrow.height && arrow.y < h.y + h.height;
          expect(overlap).toBe(false);
        }
        await expect(home(page).getByRole('heading', { level: 3, name: /^เงินเข้า-ออกพฤศจิกายน 2569/ })).toBeVisible();
      });

      test('คีย์บอร์ด: สวิตช์ "แสดงตัวเลข" เปิดจำนวนเงินข้างแผนภาพ · หัวข้อการ์ดเป็น h3 ใต้ h2 ของหน้า', async ({ page }) => {
        await open(page);
        await expect(page.locator('main h2.page-title')).toHaveText('ภาพรวมเดือนนี้');
        await expect(home(page).getByRole('heading', { level: 3, name: 'ยอดคงเหลือ' })).toBeVisible();
        const sw = home(page).getByRole('switch', { name: 'แสดงตัวเลข' });
        await expect(sw).toHaveAttribute('aria-checked', 'false');
        await sw.focus();
        await page.keyboard.press('Space');
        await expect(sw).toHaveAttribute('aria-checked', 'true');
        await expect(home(page).locator('.sankey-svg .sankey-amount').first()).toBeVisible();
      });
    });
  }
}

test.describe('เอฟเฟกต์การ์ด 1280px', () => {
  test.use({ viewport: { width: 1280, height: 900 }, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

  test('ชี้การ์ดสรุป = เอียงไม่เกิน 4° และมีแสง · การ์ดรายการล่าสุดไม่เอียง', async ({ page }) => {
    await open(page);
    const bal = card(page, 'ยอดคงเหลือ');
    const b = (await bal.boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.15);
    await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.1);
    await expect(bal).toHaveAttribute('data-glow', '');
    const rx = await bal.evaluate((el) => parseFloat((el as HTMLElement).style.getPropertyValue('--rx')));
    expect(Math.abs(rx)).toBeGreaterThan(0);
    expect(Math.abs(rx)).toBeLessThanOrEqual(4);
    await expect(home(page).locator('section.recent')).not.toHaveAttribute('data-tilt', /.*/);
  });
});

test.describe('ลดการเคลื่อนไหว 1280px', () => {
  test.use({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

  test('ไม่เอียง ไม่มีดาว', async ({ page }) => {
    await open(page);
    const bal = card(page, 'ยอดคงเหลือ');
    const b = (await bal.boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.15);
    await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.1);
    expect(await bal.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--rx'))).toBe('');
    expect(await bal.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    await expect(bal.locator('.hv-stars')).toBeHidden();
  });
});

for (const width of [360, 390]) {
  test.describe(`มือถือ ${width}px ไม่เปลี่ยน`, () => {
    test.use({ viewport: { width, height: 800 }, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
    test('ไม่มี Bento · การ์ดสรุปเดิมยังอยู่ · Cash flow แบบเดิม', async ({ page }) => {
      await open(page);
      await expect(page.locator('section.hv-home')).toHaveCount(0);
      expect(await page.locator('article.glass.card').count()).toBeGreaterThan(1);
      await expect(page.locator('.sankey-hint, .sankey-switch')).toHaveCount(0);
      await expect(page.locator('h2#sankey-title')).toBeAttached();
    });
  });
}
