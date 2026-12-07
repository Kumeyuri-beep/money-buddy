import { expect, test } from '@playwright/test';

/** หน้า "ไม่พบหน้านี้" และสถานะกำลังโหลดตอนเปิดเว็บ (เจ้าของสั่ง 7 ธ.ค. 2569) · ใช้ index.html จริง ไม่ต่อฐานข้อมูล */
test.beforeEach(async ({ page }) => {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
});

for (const width of [360, 390, 1280, 1440]) {
  for (const scheme of ['dark', 'light'] as const) {
    test(`URL ที่ไม่มีอยู่: หน้า "ไม่พบหน้านี้" + ปุ่มกลับหน้าหลัก (${width}px ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/no-such-page');
      await expect(page.getByRole('heading', { level: 1, name: 'ไม่พบหน้านี้' })).toBeVisible();
      await expect(page).toHaveTitle('ไม่พบหน้านี้ - Money Buddy');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await page.getByRole('link', { name: 'กลับหน้าหลัก' }).click();
      await expect(page).toHaveURL(/localhost:5199\/$/);
      await expect(page.getByRole('heading', { name: 'ไม่พบหน้านี้' })).toHaveCount(0);
    });
  }
}

test('หน้าที่มีจริง (/ /tax /invest) ไม่ขึ้น "ไม่พบหน้านี้"', async ({ page }) => {
  for (const path of ['/', '/tax', '/invest/portfolio/holdings']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'ไม่พบหน้านี้' })).toHaveCount(0);
  }
});

test('สคริปต์หลักโหลดไม่สำเร็จ: ครบ 20 วินาทีบอกให้โหลดใหม่ ไม่ค้างที่ "กำลังโหลด…"', async ({ page }) => {
  await page.clock.install();
  await page.route('**/src/main.tsx*', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('กำลังโหลด…');
  await page.clock.fastForward(21_000);
  await expect(page.getByRole('status')).toHaveText('โหลดนานผิดปกติ ตรวจอินเทอร์เน็ตแล้วโหลดหน้านี้ใหม่');
});

test('ระหว่างรอสคริปต์หลักโหลด จอมีข้อความกำลังโหลด ไม่ว่าง', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/src/main.tsx*', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.getByRole('status')).toHaveText('กำลังโหลด…');
  release();
  await expect(page.getByText('กำลังโหลด…')).toHaveCount(0);
});
