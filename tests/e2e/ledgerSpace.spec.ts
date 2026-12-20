import { expect, test, type Page } from '@playwright/test';
import { pageContrastFailures } from './helpers/contrast';
import { openDesktopView, openMobileView } from './helpers/nav';

/**
 * หน้ารายรับ-รายจ่ายธีมอวกาศ (คอม · PR 1 · docs/design/ledger-space/README.md)
 * ธีมเฉพาะคอม ≥1024px โหมดมืด · มือถือและโหมดสว่างไม่เปลี่ยนหน้าตา · ข้อมูลสมมติจาก harness (เดือน พ.ย. 2569)
 */
async function open(page: Page, at = '2026-11-20T03:00:00Z'): Promise<void> {
  await page.clock.setFixedTime(new Date(at));
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
}

async function openLedgerDesktop(page: Page): Promise<void> {
  await open(page);
  await openDesktopView(page, 'รายรับ-รายจ่าย');
  await expect(page.locator('.ls-page')).toBeVisible();
}

for (const width of [1280, 1440]) {
  test.describe(`ธีมอวกาศ มืด ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

    test('โครงหน้า: หัวหน้า + ปุ่มเดือน + ปุ่ม + 48px + การ์ดสรุป 4 ใบเรียงแถวเดียว · ไม่ล้นจอ', async ({ page }) => {
      await openLedgerDesktop(page);
      const ls = page.locator('.ls-page');
      await expect(ls).toHaveAttribute('data-space', 'on');
      await expect(ls.getByRole('heading', { name: 'รายรับ-รายจ่าย', level: 2 })).toBeVisible();
      await expect(ls.locator('.ls-month-label')).toHaveText('พฤศจิกายน 2569');
      const plus = (await ls.getByRole('button', { name: 'เพิ่มรายการ' }).boundingBox())!;
      expect(Math.round(plus.width)).toBe(48);
      expect(Math.round(plus.height)).toBe(48);
      const cards = ls.locator('.ls-stat');
      await expect(cards).toHaveCount(4);
      const boxes = await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as { x: number; y: number; width: number }));
      for (let i = 1; i < boxes.length; i += 1) {
        expect(Math.round(boxes[i]!.y)).toBe(Math.round(boxes[0]!.y));
        expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x + boxes[i - 1]!.width - 1);
      }
      // กระจกแท้ใช้กับการ์ดสรุป · รายการและตัวกรองเป็นพื้นทึบไม่มี blur
      const blur = await cards.first().evaluate((e) => getComputedStyle(e).backdropFilter);
      expect(blur).toContain('blur');
      for (const sel of ['.ledger-list', '.filters']) {
        expect(await ls.locator(sel).evaluate((e) => getComputedStyle(e).backdropFilter)).toBe('none');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('สีความหมายของเงิน: รายรับฟ้า · รายจ่ายส้ม · โอนเทาม่วง (ทั้งแอป)', async ({ page }) => {
      await openLedgerDesktop(page);
      const ls = page.locator('.ls-page');
      expect(await ls.locator('.ls-stat-value.income').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(108, 182, 255)');
      expect(await ls.locator('.ls-stat-value.expense').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(255, 159, 90)');
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--transfer').trim())).toBe('#b8b3cc');
    });

    test('ปุ่มเดือน: เลื่อนเดือน/ปิดปุ่มที่ปลายทาง · ปุ่มประเภทกรองรายการ · ตัวกรองเดิมยังอยู่', async ({ page }) => {
      await openLedgerDesktop(page);
      const ls = page.locator('.ls-page');
      await expect(ls.getByRole('button', { name: 'เดือนถัดไป' })).toHaveAttribute('aria-disabled', 'true');
      await expect(ls.getByLabel('ค้นหา')).toBeVisible();
      await expect(ls.getByLabel('กระเป๋าหรือหมวด')).toBeVisible();
      await expect(ls.locator('#f-month')).toBeVisible();
      const total = Number(await ls.locator('.ls-stat').nth(3).locator('.ls-stat-value').innerText());
      expect(total).toBeGreaterThan(0);
      await ls.getByRole('group', { name: 'ประเภทรายการ' }).getByRole('button', { name: 'รายจ่าย', exact: true }).click();
      await expect(ls.getByRole('group', { name: 'ประเภทรายการ' }).getByRole('button', { name: 'รายจ่าย', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(ls.locator('.ls-stat-value.income')).toHaveText(/\+฿0\.00/);
      const older = ls.getByRole('button', { name: 'เดือนก่อนหน้า' });
      if (await older.getAttribute('aria-disabled').then((v) => v !== 'true')) {
        await older.click();
        await expect(ls.locator('.ls-month-label')).not.toHaveText('พฤศจิกายน 2569');
      }
    });

    test('ปุ่ม + เปิดหน้าต่างบันทึกเดิม · ปุ่มแก้ไข/ลบโผล่ตอนชี้และตอนโฟกัส', async ({ page }) => {
      await openLedgerDesktop(page);
      const ls = page.locator('.ls-page');
      await ls.getByRole('button', { name: 'เพิ่มรายการ' }).click();
      await expect(page.locator('dialog[open]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog[open]')).toBeHidden();
      const row = ls.locator('.ledger-tx').first();
      const actions = row.locator('.tx-actions');
      expect(await actions.evaluate((e) => getComputedStyle(e).opacity)).toBe('0');
      await row.hover();
      await expect(actions).toHaveCSS('opacity', '1');
      await page.mouse.move(0, 0);
      await row.getByRole('button', { name: /^แก้ไข/ }).focus();
      await expect(actions).toHaveCSS('opacity', '1');
    });

    test('หน้าต่างเพิ่มรายการธีมอวกาศ: แท็บประเภท · หมวดแท็ก 3 คอลัมน์ · ✕/Esc/ฉากหลังปิด · คืนโฟกัสปุ่ม +', async ({ page }) => {
      await openLedgerDesktop(page);
      const plus = page.locator('.ls-page').getByRole('button', { name: 'เพิ่มรายการ' });
      await plus.click();
      const dlg = page.locator('dialog.ls-dialog[open]');
      await expect(dlg).toBeVisible();
      await expect(dlg.getByRole('radio', { name: 'รายจ่าย' })).toBeChecked();
      await expect(dlg.locator('#entry-amount')).toBeFocused();
      const cats = dlg.getByRole('radiogroup', { name: /หมวด/ });
      await expect(cats).toBeVisible();
      expect(await cats.locator('.ls-cat').count()).toBeGreaterThan(2);
      const cols = await cats.evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
      expect(cols).toBe(3);
      await expect(dlg.locator('#entry-counter')).toHaveCount(0);
      // โอน = กลับเป็นเลือกกระเป๋าปลายทาง
      await dlg.getByRole('radio', { name: 'ย้ายเงิน' }).check();
      await expect(dlg.locator('#entry-counter')).toBeVisible();
      await expect(dlg.getByRole('radiogroup')).toHaveCount(0);
      // ปิดด้วย ✕ แล้วโฟกัสกลับที่ปุ่ม +
      await dlg.getByRole('button', { name: 'ปิดหน้าต่าง' }).click();
      await expect(page.locator('dialog[open]')).toBeHidden();
      await expect(plus).toBeFocused();
      // ปิดด้วยคลิกฉากหลัง
      await plus.click();
      await page.mouse.click(5, 5);
      await expect(page.locator('dialog[open]')).toBeHidden();
      // ลากเมาส์จากช่องจำนวนเงินไปปล่อยนอกฟอร์ม (เลือกข้อความ) ต้องไม่ปิดและข้อมูลไม่หาย
      await plus.click();
      const amt = page.locator('dialog.ls-dialog #entry-amount');
      await amt.fill('123');
      const box = (await amt.boundingBox())!;
      await page.mouse.move(box.x + 20, box.y + 10);
      await page.mouse.down();
      await page.mouse.move(4, 4);
      await page.mouse.up();
      await expect(page.locator('dialog.ls-dialog[open]')).toBeVisible();
      await expect(amt).toHaveValue('123');
    });

    test('หน้าต่างเพิ่มรายการธีมอวกาศ: เลือกหมวดแท็ก คิดเลข R32 ยังทำงาน บันทึกแล้วรายการเข้า', async ({ page }) => {
      await openLedgerDesktop(page);
      await page.locator('.ls-page').getByRole('button', { name: 'เพิ่มรายการ' }).click();
      const dlg = page.locator('dialog.ls-dialog[open]');
      await dlg.locator('#entry-amount').fill('100+20.5');
      await expect(dlg.locator('output.amount-result')).toContainText('120.50');
      await dlg.locator('.ls-cat', { hasText: 'อาหาร' }).first().click();
      await expect(dlg.getByRole('radio', { name: /อาหาร/ })).toBeChecked();
      await dlg.locator('#entry-memo, input[name="memo"]').first().fill('ทดสอบธีมอวกาศ');
      await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
      await expect(page.locator('dialog[open]')).toBeHidden();
      await expect(page.locator('.ls-page').getByText('ทดสอบธีมอวกาศ').first()).toBeVisible();
    });

    test('หน้าต่างเพิ่มรายการธีมอวกาศ: ตัวหนังสือผ่าน WCAG AA และขอบเขตเฉพาะหน้ารายรับ-รายจ่าย', async ({ page }) => {
      await openLedgerDesktop(page);
      await page.locator('.ls-page').getByRole('button', { name: 'เพิ่มรายการ' }).click();
      await expect(page.locator('dialog.ls-dialog[open]')).toBeVisible();
      expect((await pageContrastFailures(page)).failures).toEqual([]);
      await page.keyboard.press('Escape');
      // หน้าอื่น (หน้าแรก): ฟอร์มเดิม ไม่มี ls-dialog
      await openDesktopView(page, 'ภาพรวม');
      await page.getByRole('button', { name: /เพิ่มรายการ/ }).first().click();
      await expect(page.locator('dialog[open]')).toBeVisible();
      await expect(page.locator('dialog.ls-dialog')).toHaveCount(0);
      await expect(page.locator('#entry-counter')).toBeVisible();
    });

    test('เอฟเฟกต์: บันทึก = ดาวตก + แถวใหม่เรืองแสง · ลบ = อุกกาบาตเผาไหม้ · เปลี่ยนเดือน = warp · เมาส์ = parallax', async ({ page }) => {
      await openLedgerDesktop(page);
      const ls = page.locator('.ls-page');
      // parallax
      await page.mouse.move(100, 100);
      await page.mouse.move(900, 600);
      await expect.poll(() => ls.locator('.ls-sky').evaluate((e) => (e as HTMLElement).style.getPropertyValue('--px'))).not.toBe('');
      // บันทึก
      await ls.getByRole('button', { name: 'เพิ่มรายการ' }).click();
      const dlg = page.locator('dialog.ls-dialog[open]');
      await dlg.locator('#entry-amount').fill('45');
      await dlg.locator('#entry-memo').fill('ทดสอบดาวตก');
      await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
      await expect(page.locator('.ls-fx-star')).toHaveCount(1);
      await expect(ls.locator('.ls-fx-new').filter({ hasText: 'ทดสอบดาวตก' })).toBeVisible();
      await expect(page.locator('.ls-fx-star')).toHaveCount(0, { timeout: 4000 });
      // ลบ
      await ls.getByRole('button', { name: /^ลบ ทดสอบดาวตก/ }).click({ force: true });
      const confirm = page.getByRole('button', { name: /^(ลบ|ยืนยัน)/ }).last();
      if (await page.locator('dialog[open]').count()) await confirm.click();
      await expect(page.locator('.ls-fx-burn')).toHaveCount(1);
      await expect(page.locator('.ls-fx-burn')).toHaveCount(0, { timeout: 3000 });
      // warp เมื่อเปลี่ยนเดือน
      await ls.locator('#f-month').selectOption('all');
      await expect(ls.locator('.ls-warp')).toHaveCount(1);
    });

    test('เอฟเฟกต์ปิดเมื่อ prefers-reduced-motion: ไม่มีดาวตก/warp/parallax', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openLedgerDesktop(page);
      const ls = page.locator('.ls-page');
      await page.mouse.move(100, 100);
      await page.mouse.move(900, 600);
      await ls.locator('#f-month').selectOption('all');
      await ls.getByRole('button', { name: 'เพิ่มรายการ' }).click();
      const dlg = page.locator('dialog.ls-dialog[open]');
      await dlg.locator('#entry-amount').fill('45');
      await dlg.locator('#entry-memo').fill('ไม่มีดาวตก');
      await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
      await expect(page.locator('dialog[open]')).toBeHidden();
      await page.waitForTimeout(500);
      await expect(page.locator('.ls-fx-star, .ls-fx-burn, .ls-warp')).toHaveCount(0);
      expect(await ls.locator('.ls-sky').evaluate((e) => (e as HTMLElement).style.getPropertyValue('--px'))).toBe('');
    });

    test('ยอดสุทธิรายวันที่หัววัน (R33.3): มีเครื่องหมาย · ผลรวมทุกวัน = การ์ดคงเหลือ', async ({ page }) => {
      await openLedgerDesktop(page);
      const ls = page.locator('.ls-page');
      const nets = ls.locator('.ls-day-net');
      await expect(nets.first()).toBeVisible();
      const texts = (await nets.allInnerTexts()).map((t) => t.replace('สุทธิ', '').trim());
      const parse = (t: string): number => {
        const sign = t.startsWith('−') ? -1 : 1;
        return sign * Math.round(Number(t.replace(/[^0-9.]/g, '')) * 100);
      };
      const sum = texts.map(parse).reduce((a, b) => a + b, 0);
      const cardText = await ls.locator('.ls-stat').nth(2).locator('.ls-stat-value').innerText();
      expect(sum).toBe(parse(cardText));
      expect(texts.some((t) => t.startsWith('+') || t.startsWith('−'))).toBe(true);
    });

    test('ตัวหนังสือบนพื้นอวกาศผ่าน WCAG AA (วัดจากภาพจริง)', async ({ page }) => {
      await openLedgerDesktop(page);
      await page.waitForTimeout(400);
      const { failures, checked } = await pageContrastFailures(page);
      expect(checked, 'ต้องตรวจข้อความได้จริง').toBeGreaterThan(10);
      expect(failures.slice(0, 12), 'ข้อความที่ contrast ต่ำ').toEqual([]);
    });

    test.describe('ลดความโปร่งใส', () => {
      test('การ์ดสรุปไม่มี blur และมีพื้นทึบ (เมื่อเบราว์เซอร์รองรับ reduced-transparency)', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openLedgerDesktop(page);
        const card = page.locator('.ls-page .ls-stat').first();
        // Chromium ยังจำลอง prefers-reduced-transparency ไม่ได้ทุกรุ่น จึงตรวจกฎใน CSS แทน
        const hasRule = await page.evaluate(() => {
          const walk = (rules: CSSRuleList): boolean => {
            for (const r of Array.from(rules)) {
              if (r instanceof CSSMediaRule && r.conditionText.includes('prefers-reduced-transparency') && r.cssText.includes('.ls-stat')) return true;
              if ('cssRules' in r && walk((r as CSSGroupingRule).cssRules)) return true;
            }
            return false;
          };
          return Array.from(document.styleSheets).some((s) => {
            try {
              return walk(s.cssRules);
            } catch {
              return false;
            }
          });
        });
        expect(hasRule, 'ต้องมีกฎ reduced-transparency ของการ์ดสรุป').toBe(true);
        await expect(card).toBeVisible();
      });
    });
  });
}

test.describe('โหมดสว่างบนคอม: ธีมอวกาศไม่ทำงาน', () => {
  test.use({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
  test('ไม่มีพื้นหลังอวกาศ ไม่มีการ์ด 4 ใบ ปุ่มเดือน/+ ซ่อนอยู่', async ({ page }) => {
    // บนคอมไม่เคยเลือกธีม = มืด จึงเลือก "สว่าง" ที่หน้าโปรไฟล์ก่อน (เหมือน theme.spec)
    await open(page);
    await openDesktopView(page, 'โปรไฟล์');
    await page.getByRole('radio', { name: /^สว่าง/ }).check();
    await openDesktopView(page, 'รายรับ-รายจ่าย');
    await expect(page.locator('.ls-page')).toBeVisible();
    const ls = page.locator('.ls-page');
    await expect(ls).toHaveAttribute('data-space', 'off');
    await expect(ls.locator('.ls-sky')).toBeHidden();
    await expect(ls.locator('.ls-stats')).toBeHidden();
    await expect(ls.getByRole('button', { name: 'เพิ่มรายการ' })).toBeHidden();
    await expect(ls.locator('.ledger-summary')).toBeVisible();
  });
});

for (const width of [360, 390]) {
  test.describe(`มือถือ ${width}px · ธีมอวกาศ (mobile-v1 PR 3)`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

    test('โครงหน้า: พื้นอวกาศ · เลื่อนเดือน · การ์ดสรุป 2 คอลัมน์ · ไม่ล้นแนวนอน · ปุ่ม + ซ่อน (อยู่ที่แถบล่าง)', async ({ page }) => {
      await open(page);
      await openMobileView(page, 'รายการ');
      const ls = page.locator('.ls-page');
      await expect(ls).toHaveAttribute('data-space', 'on');
      await expect(ls.locator('.ls-sky')).toBeVisible();
      await expect(page.locator('.aurora')).toBeHidden();
      await expect(ls.locator('.ls-month-label')).toHaveText('พฤศจิกายน 2569');
      await expect(ls.locator('.ls-plus')).toBeHidden();
      const [inc, exp, bal] = await ls.locator('.ls-stat').evaluateAll((els) => els.slice(0, 3).map((e) => e.getBoundingClientRect().toJSON() as { x: number; y: number; width: number }));
      expect(Math.round(inc!.y)).toBe(Math.round(exp!.y)); // รายรับ/รายจ่ายคู่กัน
      expect(bal!.y).toBeGreaterThan(inc!.y);
      await expect(ls.locator('.ls-stat').nth(3)).toBeHidden();
      await expect(ls.locator('.ledger-summary')).toBeHidden();
      await expect(ls.locator('.ls-day-net').first()).toBeVisible(); // ยอดสุทธิรายวัน R33.3
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    });

    test('สลับ รายการ | กลุ่มดาว · แตะดาว = กรองหมวดแล้วกลับไปรายการ', async ({ page }) => {
      await open(page);
      await openMobileView(page, 'รายการ');
      const ls = page.locator('.ls-page');
      const seg = ls.getByRole('group', { name: 'มุมมองหน้ารายการ' });
      await expect(seg.getByRole('button', { name: 'รายการ' })).toHaveAttribute('aria-pressed', 'true');
      await expect(ls.locator('.ls-side')).toBeHidden();
      await seg.getByRole('button', { name: 'กลุ่มดาว' }).click();
      await expect(ls.locator('.ledger-list')).toBeHidden();
      await expect(ls.locator('.ls-side')).toBeVisible();
      const star = ls.locator('.ls-star').first();
      await expect(star).toBeVisible();
      await star.click();
      await expect(seg.getByRole('button', { name: 'รายการ' })).toHaveAttribute('aria-pressed', 'true');
      await expect(ls.locator('.ledger-list')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    });

    test('คอนทราสต์ผ่าน AA ทั้งมุมมองรายการและกลุ่มดาว', async ({ page }) => {
      await open(page);
      await openMobileView(page, 'รายการ');
      const first = await pageContrastFailures(page);
      expect(first.failures).toEqual([]);
      await page.locator('.ls-page').getByRole('button', { name: 'กลุ่มดาว' }).click();
      await expect(page.locator('.ls-side')).toBeVisible();
      const second = await pageContrastFailures(page);
      expect(second.failures).toEqual([]);
    });

    test('แตะแถวรายการ = เปิดแผ่นแก้ไข · แถวสูง ≥60px', async ({ page }) => {
      await open(page);
      await openMobileView(page, 'รายการ');
      const row = page.locator('.ledger-tx', { hasText: 'ข้าวมันไก่' }).first();
      await row.scrollIntoViewIfNeeded();
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(59.5);
      const b = (await row.boundingBox())!;
      await page.touchscreen.tap(b.x + 30, b.y + b.height / 2);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('dialog').getByText(/แก้ไข/).first()).toBeVisible();
    });

    test('ทุกเดือน → ปุ่ม "เดือนนี้" พากลับเดือนล่าสุด', async ({ page }) => {
      await open(page);
      await openMobileView(page, 'รายการ');
      const ls = page.locator('.ls-page');
      await ls.locator('#f-month').selectOption('all');
      await ls.getByRole('button', { name: 'เดือนนี้' }).click();
      await expect(ls.locator('.ls-month-label')).toHaveText('พฤศจิกายน 2569');
    });
  });
}
