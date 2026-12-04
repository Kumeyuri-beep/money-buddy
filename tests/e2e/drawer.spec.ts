import { expect, test, type Page } from '@playwright/test';

/**
 * เมนู Drawer ซ้าย + ปุ่ม + สีม่วง + ธีมมืดค่าเริ่มต้น (home v2 · เจ้าของอนุมัติ 4 ธ.ค. 2569 · docs/design/home-v2/README.md)
 * จอ ≥1024px เท่านั้น · 1280 และ 1440 × เครื่องตั้งมืด/สว่าง · ต่ำกว่า 1024px ไม่มี Drawer และหน้าตาเดิม (มือถือ/แท็บเล็ตไม่เปลี่ยน)
 * ใช้ข้อมูลสมมติจาก harness (ในเบราว์เซอร์ ไม่ออกนอกเครื่อง)
 */
const GROUPS: [string, string[]][] = [
  ['เงินประจำวัน', ['ภาพรวม', 'รายรับ-รายจ่าย', 'บิลและเป้า']],
  ['ลงทุน', ['พอร์ตการลงทุน', 'ถัวเฉลี่ยต้นทุน']],
  ['เครื่องมือ', ['วางแผนเกษียณ', 'คำนวณภาษี']],
];
const MENU = GROUPS.flatMap(([, items]) => items);

async function open(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
}

const drawer = (page: Page) => page.locator('nav.drawer');
const item = (page: Page, name: string) => drawer(page).getByRole('button', { name, exact: true });
const themeAttr = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'));

for (const scheme of ['dark', 'light'] as const) {
  for (const width of [1280, 1440]) {
    test.describe(`Drawer เครื่องตั้ง${scheme === 'dark' ? 'มืด' : 'สว่าง'} ${width}px`, () => {
      test.use({ viewport: { width, height: 800 }, colorScheme: scheme, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

      test('ไม่เคยเลือกธีม = มืดบนคอม (แม้เครื่องตั้งสว่าง) · ตั้งตั้งแต่ก่อนวาดหน้า', async ({ page }) => {
        await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
        await page.goto('/harness.html?seed=1', { waitUntil: 'domcontentloaded' });
        expect(await themeAttr(page)).toBe('dark');
        await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
        expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(11, 10, 18)');
      });

      test('ชิดซ้ายเต็มความสูง กว้าง 248px · 3 กลุ่มเมนู · ป้าย "พักไว้" เฉพาะหมวดลงทุน · แถบข้างเดิมถูกซ่อน', async ({ page }) => {
        await open(page);
        const box = (await drawer(page).boundingBox())!;
        expect(box.x).toBe(0);
        expect(box.y).toBe(0);
        expect(Math.round(box.width)).toBe(248);
        expect(Math.round(box.height)).toBe(800);
        await expect(page.locator('aside.sidebar')).toBeHidden();
        for (const [title, items] of GROUPS) {
          const group = drawer(page).getByRole('group', { name: title });
          await expect(group).toBeVisible();
          for (const name of items) await expect(group.getByRole('button', { name, exact: true })).toBeVisible();
        }
        await expect(drawer(page).locator('.drawer-badge')).toHaveCount(2);
        for (const name of ['พอร์ตการลงทุน', 'ถัวเฉลี่ยต้นทุน']) {
          await expect(item(page, name)).toContainText('พักไว้');
          await expect(item(page, name)).toHaveAccessibleDescription(/พักไว้/);
        }
        await expect(item(page, 'ภาพรวม')).not.toHaveAccessibleDescription(/พักไว้/);
        await expect(item(page, 'พอร์ตการลงทุน')).toHaveAttribute('title', /^พอร์ตการลงทุน \(พักไว้: ยังใช้ได้ตามปกติ/);
        // เนื้อหาไม่ถูก Drawer บัง และไม่ล้นจอแนวนอน
        const c = (await page.locator('.content').boundingBox())!;
        expect(c.x).toBeGreaterThanOrEqual(box.width + 16);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      });

      test('หน้าปัจจุบัน aria-current="page" + พื้นสีม่วง · คลิกเปลี่ยนหน้าแล้วย้ายตาม · ไม่มี error ใน console', async ({ page }) => {
        const errors: string[] = [];
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
        page.on('pageerror', (e) => errors.push(e.message));
        await open(page);
        await expect(item(page, 'ภาพรวม')).toHaveAttribute('aria-current', 'page');
        const activeBg = await item(page, 'ภาพรวม').evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(activeBg).not.toBe('rgba(0, 0, 0, 0)');
        expect(await item(page, 'ภาพรวม').evaluate((el) => getComputedStyle(el).boxShadow)).toMatch(/inset/);
        for (const name of MENU) {
          await item(page, name).click();
          await expect(item(page, name)).toHaveAttribute('aria-current', 'page');
          await expect(drawer(page).locator('[aria-current="page"]')).toHaveCount(1);
        }
        expect(errors).toEqual([]);
      });

      test('ย่อเหลือ 72px: ไอคอนอย่างเดียว ชื่อยังอ่านได้ด้วยโปรแกรมอ่านจอ + title · จำหลังโหลดใหม่ · ขยายกลับได้', async ({ page }) => {
        await open(page);
        const toggle = drawer(page).getByRole('button', { name: 'ย่อหรือขยายเมนู' });
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await toggle.click();
        await expect.poll(async () => Math.round((await drawer(page).boundingBox())!.width)).toBe(72);
        await expect(drawer(page).locator('.drawer-badge')).toHaveCount(0);
        await expect(item(page, 'บิลและเป้า')).toHaveAttribute('title', 'บิลและเป้า');
        await expect(item(page, 'พอร์ตการลงทุน')).toHaveAttribute('title', /^พอร์ตการลงทุน \(พักไว้: ยังใช้ได้ตามปกติ/);
        const c = (await page.locator('.content').boundingBox())!;
        expect(c.x).toBeGreaterThanOrEqual(72 + 16);
        expect(c.x).toBeLessThan(140);
        await page.reload();
        await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
        const expand = drawer(page).getByRole('button', { name: 'ย่อหรือขยายเมนู' });
        await expect(expand).toHaveAttribute('aria-expanded', 'false');
        await expand.click();
        await expect.poll(async () => Math.round((await drawer(page).boundingBox())!.width)).toBe(248);
      });

      test('คีย์บอร์ด: ทางลัด "ข้ามไปเมนู" โฟกัสหน้าปัจจุบัน · Enter เปลี่ยนหน้า · Drawer มาก่อนเนื้อหาในลำดับ Tab', async ({ page }) => {
        await open(page);
        const order = await page.evaluate(() => {
          const d = document.querySelector('nav.drawer')!;
          const m = document.getElementById('main')!;
          return d.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING;
        });
        expect(order).toBeTruthy();
        await page.getByRole('link', { name: 'ข้ามไปเนื้อหาหลัก' }).focus();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('link', { name: 'ข้ามไปเมนู' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(item(page, 'ภาพรวม')).toBeFocused();
        // ถัดจากเมนูคือปุ่มดินสอแก้ชื่อเมนูนั้น (home v2 PR 4) แล้วจึงเมนูถัดไป
        await page.keyboard.press('Tab');
        await expect(drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู ภาพรวม' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(item(page, 'รายรับ-รายจ่าย')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(item(page, 'รายรับ-รายจ่าย')).toHaveAttribute('aria-current', 'page');
      });

      test('ปุ่มธีม: สลับมืด ↔ สว่าง ทันที จำในเครื่อง · ตรงกับตัวเลือกในหน้าโปรไฟล์ · กลับเป็นมืด = ค่าเริ่มต้น', async ({ page }) => {
        await open(page);
        const btn = drawer(page).getByRole('button', { name: /^ธีม:/ });
        await expect(btn).toHaveText('ธีม: มืด');
        await btn.click();
        await expect.poll(() => themeAttr(page)).toBe('light');
        await expect(btn).toHaveText('ธีม: สว่าง');
        expect(await page.evaluate(() => window.localStorage.getItem('mb.theme'))).toBe('light');
        expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(246, 245, 242)');
        await drawer(page).getByRole('button', { name: /โปรไฟล์และการตั้งค่า/ }).click();
        await expect(page.getByRole('radio', { name: /^สว่าง/ })).toBeChecked();
        await btn.click();
        await expect.poll(() => themeAttr(page)).toBe('dark');
        // สลับกลับเป็นมืดบนคอม = บันทึกเป็น "ค่าเริ่มต้น" ไม่ใช่ "มืด" ถาวร (เจ้าของสั่ง 4 ธ.ค. 2569 ข้อ F)
        await expect(page.getByRole('radio', { name: /^ค่าเริ่มต้น/ })).toBeChecked();
        expect(await page.evaluate(() => window.localStorage.getItem('mb.theme'))).toBeNull();
      });

      test('ท้าย Drawer: โปรไฟล์และการตั้งค่าเปิดหน้าโปรไฟล์ (aria-current) · มีปุ่มออกจากระบบ', async ({ page }) => {
        await open(page);
        const profile = drawer(page).getByRole('button', { name: /โปรไฟล์และการตั้งค่า/ });
        await profile.click();
        await expect(profile).toHaveAttribute('aria-current', 'page');
        await expect(page.getByRole('heading', { name: 'สีหน้าจอ' })).toBeVisible();
        await expect(drawer(page).locator('[aria-current="page"]')).toHaveCount(1);
        await expect(drawer(page).getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible();
      });

      test('ปุ่ม + สีม่วง 44×44 ที่หัวหน้า: ชื่อ "เพิ่มรายการ" ปุ่มเดียว · เปิดฟอร์มเพิ่มรายการเดิม (คลิกและ Enter)', async ({ page }) => {
        await open(page);
        const add = page.getByRole('button', { name: 'เพิ่มรายการ', exact: true });
        await expect(add).toHaveCount(1);
        const box = (await add.boundingBox())!;
        expect(Math.round(box.width)).toBe(44);
        expect(Math.round(box.height)).toBe(44);
        await add.click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();
        await add.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog')).toBeVisible();
      });

      test('ป้ายสถานะตรวจบัญชีมุมขวาบนของเนื้อหา', async ({ page }) => {
        await open(page);
        await expect(page.locator('.status-row')).toBeVisible();
      });
    });
  }
}

test.describe('ลดการเคลื่อนไหว · พื้น Drawer', () => {
  test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  test('ลดการเคลื่อนไหว: ปุ่ม + ไม่มี transition', async ({ page }) => {
    await open(page);
    const t = await page.getByRole('button', { name: 'เพิ่มรายการ', exact: true }).evaluate((el) => getComputedStyle(el).transitionProperty);
    expect(t).toBe('none');
  });
  test('พื้น Drawer ทึบเสมอ ไม่มี blur (จึงไม่ต้องพึ่งโหมดลดความโปร่งใส)', async ({ page }) => {
    await open(page);
    const s = await drawer(page).evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, blur: getComputedStyle(el).backdropFilter }));
    expect(s.bg).toBe('rgb(16, 14, 25)');
    expect(s.blur).toBe('none');
  });
});

test.describe('ต่ำกว่า 1024px: ไม่มี Drawer ไม่มีปุ่ม + สีม่วง ธีมตามเครื่องเหมือนเดิม (มือถือ/แท็บเล็ตไม่เปลี่ยน)', () => {
  test.use({ colorScheme: 'light' });
  for (const [w, h] of [[1023, 800], [900, 800], [390, 844], [360, 740]] as const) {
    test(`${w}px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await open(page);
      await expect(drawer(page)).toBeHidden();
      await expect(page.locator('.add-fab')).toBeHidden();
      await expect(page.locator('.status-row')).toBeHidden();
      await expect(page.locator('aside.sidebar')).toBeVisible();
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.page')!).paddingLeft)).toBe('20px');
      // ไม่เคยเลือกธีม = ตามเครื่อง (สว่าง) เหมือนเดิม
      expect(await themeAttr(page)).toBeNull();
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(238, 241, 248)');
      if (w >= 721) {
        await expect(page.getByRole('navigation', { name: 'เมนูหลัก' }).getByRole('button', { name: 'โปรไฟล์' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'เพิ่มรายการ' })).toBeVisible();
      } else {
        await expect(page.getByRole('button', { name: 'เมนู', exact: true })).toBeVisible();
      }
    });
  }
  test('1024px มี Drawer พอดี เนื้อหาไม่ซ้อน', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page);
    await expect(drawer(page)).toBeVisible();
    const d = (await drawer(page).boundingBox())!;
    const c = (await page.locator('.content').boundingBox())!;
    expect(c.x).toBeGreaterThanOrEqual(d.x + d.width + 16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
  });
});
