import { expect, test } from '@playwright/test';
import { investNav } from './helpers/investNav';
import { openHarness } from './helpers/layoutChecks';

/**
 * เมนูย่อยของแถบบน /invest ต้องไม่ปิดเองเมื่อ "หน้าเลื่อนไปใต้เมาส์ที่ไม่ได้ขยับ" (บั๊กที่พบขณะไล่เทสต์ไม่นิ่ง 390px):
 * เบราว์เซอร์ส่ง pointerleave แบบสังเคราะห์หลังเลื่อนหน้า ถ้าเมนูปิดตามจะหายไประหว่างผู้ใช้เมาส์กำลังเลื่อนไปหารายการที่อยู่ใต้ขอบจอ (หน้าต่างแคบ/เตี้ย)
 * แต่เมื่อผู้ใช้ขยับเมาส์ออกจริง เมนูต้องปิดเหมือนเดิม (พฤติกรรมชี้เมาส์บนคอมไม่เปลี่ยน)
 */
for (const vp of [{ width: 390, height: 500 }, { width: 1280, height: 420 }]) {
  test.describe(`เมนูย่อยไม่ปิดเพราะหน้าเลื่อน ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: vp, locale: 'en-US' });
    test('เลื่อนหน้าใต้เมาส์ที่นิ่ง = ยังเปิด · ขยับเมาส์ออกจริง = ปิด', async ({ page }) => {
      await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1&investDemo=1#/invest');
      await expect(investNav(page)).toBeVisible({ timeout: 20_000 });
      await page.mouse.move(1, 1);
      const trigger = investNav(page).getByRole('button', { name: 'Portfolio' });
      await trigger.scrollIntoViewIfNeeded();
      // จดตำแหน่งเมาส์ที่เบราว์เซอร์เห็นจริง (จุดคลิกของ Playwright ต่างจากกลางกล่องเป็นเศษพิกเซลได้)
      await page.evaluate(() => {
        document.addEventListener('pointermove', (e) => ((window as unknown as { __lastPointer?: [number, number] }).__lastPointer = [e.clientX, e.clientY]), true);
      });
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      const [px, py] = await page.evaluate(() => (window as unknown as { __lastPointer: [number, number] }).__lastPointer);
      const before = await page.evaluate(() => window.scrollY);
      // เลื่อนหน้าด้วยโปรแกรม (เหมือนที่ Playwright/เบราว์เซอร์เลื่อนเพื่อให้เห็นรายการ) ให้เมาส์ที่นิ่งอยู่ไปชี้ที่อื่น
      await page.evaluate(() => window.scrollBy(0, 400));
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
      await page.waitForTimeout(700); // รอให้เบราว์เซอร์ส่ง pointer event สังเคราะห์หลังเลื่อน (ยืนยันว่าไม่ปิด)
      // บังคับให้เกิดเหตุการณ์ออกจากเมนูที่ตำแหน่งเดิมเสมอ (เดิมขึ้นกับจังหวะของเบราว์เซอร์: ส่งก่อนแล้วเมนูค้างเปิด ทำให้เทสต์ไม่นิ่ง)
      await page.mouse.move(px, py);
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await page.mouse.move(1, 1); // ขยับเมาส์ออกจริง
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    });

    test('ชี้เปิดแล้วกดลูกศรเข้าไปในเมนู หน้าเลื่อน แล้วขยับเมาส์ออก: เมนูปิด โฟกัสกลับปุ่มหลัก ไม่หลุดไป body', async ({ page }) => {
      test.skip(vp.width < 1024, 'เมนูชี้เปิดเป็นพฤติกรรมบนคอม');
      await page.route((url) => !/^(localhost|127.0.0.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1&investDemo=1#/invest');
      await expect(investNav(page)).toBeVisible({ timeout: 20_000 });
      await page.evaluate(() => {
        document.addEventListener('pointermove', (e) => ((window as unknown as { __lastPointer?: [number, number] }).__lastPointer = [e.clientX, e.clientY]), true);
      });
      const trigger = investNav(page).getByRole('button', { name: 'Portfolio' });
      await trigger.scrollIntoViewIfNeeded();
      await trigger.hover();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await trigger.focus();
      await page.keyboard.press('ArrowDown');
      await expect(investNav(page).locator('[data-iv-panel="portfolio"] [data-iv-item]').first()).toBeFocused();
      const [px, py] = await page.evaluate(() => (window as unknown as { __lastPointer: [number, number] }).__lastPointer);
      await page.evaluate(() => window.scrollBy(0, 400));
      await page.waitForTimeout(700);
      await page.mouse.move(px, py);
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await page.mouse.move(1, 1);
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(trigger).toBeFocused();
    });
  });
}
