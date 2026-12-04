import { expect, test, type Page } from '@playwright/test';
import { openDesktopView } from './helpers/nav';

/**
 * ตัวเลือกธีม (โหมดสว่าง เฟส 3 + home v2 · 4 ธ.ค. 2569): ตามเครื่อง/ค่าเริ่มต้น · มืด · สว่าง · จำในเครื่อง · ตั้งก่อนวาดหน้า (ไม่กะพริบ)
 * คอม (≥1024px): ไม่เคยเลือก = มืดเสมอ · มือถือ (<1024px): ไม่เคยเลือก = ตามเครื่องเหมือนเดิม
 * ข้อมูลสมมติจาก harness (ที่เก็บในเครื่อง ไม่ออกนอกเครื่อง)
 */
const DARK_BAR = '#07080d';
const LIGHT_BAR = '#eef1f8';

const state = (page: Page) =>
  page.evaluate(() => ({
    attr: document.documentElement.getAttribute('data-theme'),
    bar: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    stored: window.localStorage.getItem('mb.theme'),
    bg: getComputedStyle(document.body).backgroundColor,
  }));

async function open(page: Page): Promise<void> {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
}

async function openProfile(page: Page): Promise<void> {
  await openDesktopView(page, 'โปรไฟล์');
  await expect(page.getByRole('heading', { name: 'สีหน้าจอ' })).toBeVisible();
}

test.describe('คอม 1280 · เครื่องตั้งสีสว่าง', () => {
  test.use({ viewport: { width: 1280, height: 800 }, locale: 'th-TH', colorScheme: 'light' });

  test('ไม่เคยเลือก = มืด (ค่าเริ่มต้นบนคอม) · ตัวเลือก "ค่าเริ่มต้น" ถูกติ๊ก', async ({ page }) => {
    await open(page);
    const s = await state(page);
    expect(s.attr).toBe('dark');
    expect(s.stored).toBeNull();
    expect(s.bar).toBe(DARK_BAR);
    expect(s.bg).toBe('rgb(11, 10, 18)');
    await openProfile(page);
    await expect(page.getByRole('radio', { name: /^ค่าเริ่มต้น/ })).toBeChecked();
  });

  test('เลือก "สว่าง": เปลี่ยนทันที จำในเครื่อง และยังอยู่หลังโหลดใหม่ (สคริปต์ก่อนวาดหน้า)', async ({ page }) => {
    await open(page);
    await openProfile(page);
    await page.getByRole('radio', { name: /^สว่าง/ }).check();
    await expect.poll(async () => (await state(page)).attr).toBe('light');
    const s = await state(page);
    expect(s.stored).toBe('light');
    expect(s.bar).toBe(LIGHT_BAR);
    expect(s.bg).toBe('rgb(246, 245, 242)');
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    const early = await state(page);
    expect(early.attr).toBe('light');
    expect(early.bar).toBe(LIGHT_BAR);
  });

  test('กลับเป็น "ค่าเริ่มต้น": มืด และล้างค่าในเครื่อง · คีย์บอร์ดใช้ลูกศรเลือกได้', async ({ page }) => {
    await open(page);
    await openProfile(page);
    await page.getByRole('radio', { name: /^ค่าเริ่มต้น/ }).focus();
    await page.keyboard.press('ArrowDown'); // → มืด
    await page.keyboard.press('ArrowDown'); // → สว่าง
    await expect(page.getByRole('radio', { name: /^สว่าง/ })).toBeChecked();
    await expect.poll(async () => (await state(page)).attr).toBe('light');
    await page.getByRole('radio', { name: /^ค่าเริ่มต้น/ }).check();
    await expect.poll(async () => (await state(page)).attr).toBe('dark');
    expect((await state(page)).stored).toBeNull();
  });
});

test.describe('มือถือ 390 (ไม่เปลี่ยนจากเดิม)', () => {
  test.use({ viewport: { width: 390, height: 844 }, locale: 'th-TH' });

  test.describe('เครื่องตั้งสีสว่าง', () => {
    test.use({ colorScheme: 'light' });
    test('ไม่เคยเลือก = ตามเครื่อง (สว่าง) ตั้งแต่เปิด · ไม่ตั้ง data-theme', async ({ page }) => {
      await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
      await page.goto('/harness.html?seed=1', { waitUntil: 'domcontentloaded' });
      expect((await state(page)).bar).toBe(LIGHT_BAR);
      await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
      const s = await state(page);
      expect(s.attr).toBeNull();
      expect(s.bg).toBe('rgb(238, 241, 248)');
    });
  });

  test.describe('เครื่องตั้งสีมืด', () => {
    test.use({ colorScheme: 'dark' });
    test('ไม่เคยเลือก = ตามเครื่อง (มืด) สีพื้นเดิม', async ({ page }) => {
      await open(page);
      const s = await state(page);
      expect(s.attr).toBeNull();
      expect(s.bar).toBe(DARK_BAR);
      expect(s.bg).toBe('rgb(7, 8, 13)');
    });
  });
});
