import { expect, test, type Page } from '@playwright/test';

/**
 * แก้ชื่อเมนู ชื่อแอป และโลโก้ใน Drawer (home v2 PR 4 · เจ้าของเลือกทาง ก 4 ธ.ค. 2569)
 * เก็บในค่าตั้งค่าเดิม (คีย์ menuNames / brand) · ชื่อแท็บเบราว์เซอร์คงที่ "Money Buddy" · จอ ≥1024px เท่านั้น
 * ใช้ข้อมูลสมมติจาก harness (ในเบราว์เซอร์ ไม่ออกนอกเครื่อง)
 */
const drawer = (page: Page) => page.locator('nav.drawer');
/** เปิด harness · light = กดปุ่มธีมให้เป็นสว่างจริง (บนคอมค่าเริ่มต้นมืดเสมอ) */
async function open(page: Page, theme: 'dark' | 'light' = 'dark'): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
  if (theme === 'light') {
    await drawer(page).getByRole('button', { name: /^ธีม/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  }
}

for (const scheme of ['dark', 'light'] as const) {
  for (const width of [1280, 1440]) {
    test.describe(`แก้ชื่อใน Drawer ${scheme === 'dark' ? 'มืด' : 'สว่าง'} ${width}px`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: scheme, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

      test('ชื่อเมนู: ดินสอ → พิมพ์ → Enter บันทึก · Esc ยกเลิก · เว้นว่าง = ชื่อเดิม · โฟกัสกลับที่ดินสอ', async ({ page }) => {
        await open(page, scheme);
        const pencil = drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู รายรับ-รายจ่าย' });
        // ดินสอเห็นเต็มสีเสมอ (ค้นพบได้ · ไอคอนผ่าน 3:1) ไม่ใช้ความโปร่งใส
        await expect(pencil).toHaveCSS('opacity', '1');
        await pencil.focus();
        await page.keyboard.press('Enter');
        const input = drawer(page).getByRole('textbox', { name: 'ชื่อเมนู รายรับ-รายจ่าย' });
        await expect(input).toBeFocused();
        await input.fill('สมุดเงิน');
        await input.press('Enter');
        const renamed = drawer(page).getByRole('button', { name: 'สมุดเงิน', exact: true });
        await expect(renamed).toBeVisible();
        await expect(drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู สมุดเงิน' })).toBeFocused();
        // ชื่อใหม่ยังพาไปหน้าเดิม
        await renamed.click();
        await expect(renamed).toHaveAttribute('aria-current', 'page');

        // Esc ยกเลิก ไม่เปลี่ยนชื่อ
        await drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู สมุดเงิน' }).click();
        await drawer(page).getByRole('textbox', { name: 'ชื่อเมนู รายรับ-รายจ่าย' }).fill('อย่างอื่น');
        await page.keyboard.press('Escape');
        await expect(renamed).toBeVisible();
        await expect(drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู สมุดเงิน' })).toBeFocused();

        // เว้นว่าง = กลับชื่อเดิม
        await drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู สมุดเงิน' }).click();
        await drawer(page).getByRole('textbox', { name: 'ชื่อเมนู รายรับ-รายจ่าย' }).fill('   ');
        await page.keyboard.press('Enter');
        await expect(drawer(page).getByRole('button', { name: 'รายรับ-รายจ่าย', exact: true })).toBeVisible();
      });

      test('กดเมนูแล้วเปิดช่องแก้ชื่อทันที ระหว่างหน้า lazy ยังโหลด: โฟกัสไม่ถูกแย่งไปหัวข้อหน้า · Esc ยังปิดช่องได้', async ({ page }) => {
        await open(page, scheme);
        // หน่วงโมดูลหน้าภาษี (lazy) ให้โหลดเสร็จหลังผู้ใช้เปิดช่องแก้ชื่อ (เหตุที่ CI ล้มครั้งแรก)
        await page.route('**/src/ui/TaxView.tsx*', async (route) => {
          await new Promise((r) => setTimeout(r, 1500));
          await route.continue();
        });
        await drawer(page).getByRole('button', { name: 'คำนวณภาษี', exact: true }).click();
        await drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู คำนวณภาษี' }).click();
        const input = drawer(page).getByRole('textbox', { name: 'ชื่อเมนู คำนวณภาษี' });
        await input.fill('ภาษีปีนี้');
        await expect(page.locator('main h2.page-title, main [data-page-title]').first()).toBeVisible({ timeout: 10_000 });
        await page.waitForTimeout(300); // ให้ตัวย้ายโฟกัสไปหัวข้อหน้าได้ทำงานแล้ว
        await expect(input).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(drawer(page).getByRole('button', { name: 'คำนวณภาษี', exact: true })).toBeVisible();
      });

      test('ระหว่างหน้า lazy ยังโหลด กดปุ่ม Shift เดี่ยว (ไม่ได้ย้ายโฟกัส): หัวข้อหน้ายังได้โฟกัสตามเดิม', async ({ page }) => {
        await open(page, scheme);
        await page.route('**/src/ui/TaxView.tsx*', async (route) => {
          await new Promise((r) => setTimeout(r, 1500));
          await route.continue();
        });
        const item = drawer(page).getByRole('button', { name: 'คำนวณภาษี', exact: true });
        await item.focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Shift');
        await page.keyboard.press('Control');
        const title = page.locator('main h2.page-title, main [data-page-title]').first();
        await expect(title).toBeVisible({ timeout: 10_000 });
        await expect(title).toBeFocused();
      });

      test('ระหว่างหน้า lazy ยังโหลด เปิดช่องแก้ชื่อแล้วกด Esc ก่อนหน้าโหลดเสร็จ: โฟกัสอยู่ที่ดินสอ ไม่ถูกย้ายไปหัวข้อหน้าทีหลัง', async ({ page }) => {
        await open(page, scheme);
        await page.route('**/src/ui/TaxView.tsx*', async (route) => {
          await new Promise((r) => setTimeout(r, 1500));
          await route.continue();
        });
        await drawer(page).getByRole('button', { name: 'คำนวณภาษี', exact: true }).click();
        const edit = drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู คำนวณภาษี' });
        await edit.click();
        await drawer(page).getByRole('textbox', { name: 'ชื่อเมนู คำนวณภาษี' }).fill('ภาษีปีนี้');
        await page.keyboard.press('Escape');
        await expect(edit).toBeFocused();
        await expect(page.locator('main h2.page-title, main [data-page-title]').first()).toBeVisible({ timeout: 10_000 });
        await page.waitForTimeout(300); // ให้ตัวย้ายโฟกัสไปหัวข้อหน้าได้ทำงานแล้ว
        await expect(edit).toBeFocused();
      });

      test('ชื่อเมนูยาวเกิน 20 ตัว = บอกเหตุผล ไม่บันทึก · ชื่อไทยมีสระบน 20 ตัว = บันทึกได้', async ({ page }) => {
        await open(page, scheme);
        await drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู ภาพรวม' }).click();
        const input = drawer(page).getByRole('textbox', { name: 'ชื่อเมนู ภาพรวม' });
        await input.fill('ก'.repeat(21));
        await input.press('Enter');
        await expect(drawer(page).getByRole('alert')).toContainText('20');
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        // หลังเจอปัญหา โฟกัสยังอยู่ที่ช่อง (พิมพ์แก้ต่อได้)
        await expect(input).toBeFocused();
        await input.fill('กี่'.repeat(20));
        await input.press('Enter');
        await expect(drawer(page).getByRole('button', { name: 'กี่'.repeat(20), exact: true })).toBeVisible();
        // ชื่อยาวไม่ดันดินสอหรือป้ายล้น Drawer
        expect(await drawer(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      });

      test('ชื่อแอปเดิม "Money Buddy" ไม่ถูกตัด · ชื่อเมนูมี title ชื่อเต็ม · ปุ่มบันทึก/ยกเลิกของช่องแก้ชื่อเมนู', async ({ page }) => {
        await open(page, scheme);
        const name = drawer(page).locator('.drawer-brand .drawer-label');
        await expect(name).toHaveText('Money Buddy');
        expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        // ชื่อเดิมของเมนูที่มีป้าย "พักไว้" ไม่ถูกตัด (ดินสอซ่อนจนชี้/โฟกัส) · ชี้แล้วดินสอโผล่
        for (const label of ['พอร์ตการลงทุน', 'ถัวเฉลี่ยต้นทุน']) {
          const el = drawer(page).getByRole('button', { name: label, exact: true }).locator('.drawer-label');
          expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
        }
        await drawer(page).getByRole('button', { name: 'พอร์ตการลงทุน', exact: true }).hover();
        await expect(drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู พอร์ตการลงทุน' })).toHaveCSS('opacity', '1');
        await expect(drawer(page).getByRole('button', { name: 'ภาพรวม', exact: true })).toHaveAttribute('title', 'ภาพรวม');
        await drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู ภาพรวม' }).click();
        await drawer(page).getByRole('textbox', { name: 'ชื่อเมนู ภาพรวม' }).fill('หน้าแรก');
        await drawer(page).getByRole('button', { name: 'บันทึก', exact: true }).click();
        await expect(drawer(page).getByRole('button', { name: 'หน้าแรก', exact: true })).toHaveAttribute('title', 'หน้าแรก');
        await drawer(page).getByRole('button', { name: 'แก้ชื่อเมนู หน้าแรก' }).click();
        await drawer(page).getByRole('button', { name: 'ยกเลิก', exact: true }).click();
        await expect(drawer(page).getByRole('textbox')).toHaveCount(0);
      });

      test('ชื่อแอปและโลโก้: ตั้งชื่อ ตัวอักษร สี → Drawer เปลี่ยน · ชื่อแท็บยังเป็น Money Buddy · ค่าเดิม = กลับ', async ({ page }) => {
        await open(page, scheme);
        const title = await page.title();
        await drawer(page).getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' }).click();
        const form = drawer(page).getByRole('form', { name: 'ชื่อแอปและโลโก้' });
        await expect(form.getByRole('textbox', { name: /ชื่อแอป/ })).toBeFocused();
        await form.getByRole('textbox', { name: /ชื่อแอป/ }).fill('เงินบ้านเรา');
        await form.getByRole('textbox', { name: /ตัวอักษรโลโก้/ }).fill('งบ');
        await form.getByRole('radio', { name: 'เขียวหัวเป็ด' }).check();
        await form.getByRole('button', { name: 'บันทึก' }).click();
        await expect(form).toHaveCount(0);
        await expect(drawer(page).locator('.drawer-brand')).toContainText('เงินบ้านเรา');
        const logo = drawer(page).locator('.drawer-logo');
        await expect(logo).toHaveText('งบ');
        await expect(logo).toHaveAttribute('data-color', 'teal');
        await expect(logo).toHaveCSS('background-color', 'rgb(15, 118, 110)');
        await expect(drawer(page).getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' })).toBeFocused();
        // บันทึกด้วยเมาส์แล้ว ดินสอที่หัวไม่บังชื่อที่เพิ่งตั้ง (ซ่อน หรือไม่ซ้อนกรอบชื่อ)
        await page.mouse.move(900, 500);
        const overlap = await drawer(page).locator('.drawer-brand').evaluate((el) => {
          const pen = el.querySelector('.drawer-edit') as HTMLElement;
          const lab = el.querySelector('.drawer-label') as HTMLElement;
          const a = pen.getBoundingClientRect();
          const b = lab.getBoundingClientRect();
          const hit = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          return hit && getComputedStyle(pen).opacity !== '0';
        });
        expect(overlap).toBe(false);
        expect(await page.title()).toBe(title);
        expect(title).toContain('Money Buddy');

        await drawer(page).getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' }).click();
        await drawer(page).getByRole('button', { name: 'ค่าเดิม' }).click();
        await expect(drawer(page).locator('.drawer-brand')).toContainText('Money Buddy');
        await expect(logo).toHaveText('฿');
        await expect(logo).toHaveAttribute('data-color', 'violet');
      });

      test('ตัวอักษรโลโก้เกิน 2 ตัว = บอกเหตุผล · Esc ปิดแผงโดยไม่บันทึก', async ({ page }) => {
        await open(page, scheme);
        await drawer(page).getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' }).click();
        const form = drawer(page).getByRole('form', { name: 'ชื่อแอปและโลโก้' });
        await form.getByRole('textbox', { name: /ตัวอักษรโลโก้/ }).fill('กขค');
        await form.getByRole('button', { name: 'บันทึก' }).click();
        await expect(form.getByRole('alert')).toContainText('โลโก้');
        const logoBox = form.getByRole('textbox', { name: /ตัวอักษรโลโก้/ });
        await expect(logoBox).toBeFocused();
        await expect(logoBox).toHaveAttribute('aria-invalid', 'true');
        await form.getByRole('textbox', { name: /ชื่อแอป/ }).fill('ไม่บันทึก');
        await page.keyboard.press('Escape');
        await expect(form).toHaveCount(0);
        await expect(drawer(page).locator('.drawer-brand')).toContainText('Money Buddy');
      });
    });
  }
}

test.describe('Drawer ย่อ: ไม่มีปุ่มดินสอ', () => {
  test.use({ viewport: { width: 1280, height: 800 }, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
  test('ย่อเหลือ 72px แล้วไม่มีปุ่มแก้ชื่อ', async ({ page }) => {
    await open(page);
    await drawer(page).getByRole('button', { name: 'ย่อหรือขยายเมนู' }).click();
    await expect(drawer(page).getByRole('button', { name: /^แก้ชื่อ/ })).toHaveCount(0);
  });
});

for (const w of [360, 390]) {
  test.describe(`ต่ำกว่า 1024px (${w}px): ไม่เห็นปุ่มแก้ชื่อ (มือถือไม่เปลี่ยน)`, () => {
    test.use({ viewport: { width: w, height: 800 }, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
    test(`${w}px`, async ({ page }) => {
      await open(page);
      expect(page.viewportSize()?.width).toBe(w);
      await expect(page.getByRole('button', { name: /^แก้ชื่อ/ })).toHaveCount(0);
    });
  });
}
