import { expect, test, type Page } from '@playwright/test';
import { pageContrastFailures } from './helpers/contrast';
import { openDesktopView } from './helpers/nav';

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
  test.describe(`มือถือ ${width}px ไม่เปลี่ยน`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
    test('ส่วนของธีมอวกาศซ่อนทั้งหมด · แถบสรุปและตัวกรองเดิมแสดง · ไม่ล้นแนวนอน', async ({ page }) => {
      await open(page);
      await page.getByRole('button', { name: 'เมนู', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'รายการ', exact: true }).first().click();
      await expect(page.getByRole('dialog')).toBeHidden();
      const ls = page.locator('.ls-page');
      await expect(ls).toBeVisible();
      for (const sel of ['.ls-sky', '.ls-stats', '.ls-month', '.ls-plus', '.ls-kicker', '.ls-seg']) {
        await expect(ls.locator(sel)).toBeHidden();
      }
      for (const n of await ls.locator('.ls-day-net').all()) await expect(n).toBeHidden(); // ยอดสุทธิรายวันซ่อนบนมือถือ
      await expect(ls.locator('.ledger-summary')).toBeVisible();
      await expect(ls.locator('#f-kind')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
}
