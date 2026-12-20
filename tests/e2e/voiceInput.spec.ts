import { expect, test, type Page } from './helpers/test';
import { openDesktopView } from './helpers/nav';
import { pageContrastFailures } from './helpers/contrast';

/**
 * พูดจด (R34): ปุ่มไมค์ในหน้าต่างเพิ่มรายการ · ใช้ตัวรู้จำเสียงปลอม (ไม่ใช้ไมค์จริง) · ข้อมูลสมมติจาก harness
 */
interface FakeOpts {
  support?: boolean;
  available?: 'available' | 'downloadable' | 'downloading' | 'unavailable';
  script?: { t: string; f: boolean }[];
  /** ไม่ส่งผลและไม่จบเอง (ค้างฟัง) */
  hang?: boolean;
}

async function fake(page: Page, opts: FakeOpts = {}): Promise<void> {
  await page.addInitScript((o) => {
    const state = { starts: [] as { local: boolean }[], aborts: 0, installs: 0, available: o.available ?? 'available', script: o.script ?? [{ t: 'กาแฟ หกสิบ', f: false }, { t: 'กาแฟ หกสิบห้า', f: true }] };
    (window as unknown as { __speech: typeof state }).__speech = state;
    if (o.support === false) {
      Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true });
      Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true });
      return;
    }
    class FakeRec {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      processLocally?: boolean;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      static available = async () => state.available;
      static install = async () => {
        state.installs += 1;
        state.available = 'available';
        return true;
      };
      start() {
        state.starts.push({ local: this.processLocally === true });
        if (o.hang) return;
        window.setTimeout(() => {
          const all: { isFinal: boolean; 0: { transcript: string } }[] = [];
          for (const s of state.script) {
            all.length = 0;
            all.push({ isFinal: s.f, 0: { transcript: s.t } });
            this.onresult?.({ resultIndex: 0, results: [...all] });
          }
          this.onend?.();
        }, 60);
      }
      stop() {
        this.onend?.();
      }
      abort() {
        state.aborts += 1;
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: FakeRec, configurable: true });
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: FakeRec, configurable: true });
  }, opts);
}

type SpeechState = { starts: { local: boolean }[]; aborts: number; installs: number };
const speech = (page: Page) => page.evaluate(() => (window as unknown as { __speech: SpeechState }).__speech);

async function openDialog(page: Page) {
  await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
  await page.goto('/harness.html?seed=1');
  await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
  await openDesktopView(page, 'รายรับ-รายจ่าย');
  await page.locator('.ls-page').getByRole('button', { name: 'เพิ่มรายการ' }).click();
  const dlg = page.locator('dialog.ls-dialog[open]');
  await expect(dlg).toBeVisible();
  return dlg;
}

test.describe('พูดจด', () => {
  test.use({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });

  test('เบราว์เซอร์ไม่รองรับ = ไม่มีปุ่มไมค์', async ({ page }) => {
    await fake(page, { support: false });
    const dlg = await openDialog(page);
    await expect(dlg.getByRole('button', { name: /พูดจด/ })).toHaveCount(0);
  });

  test('แปลงในเครื่อง: ได้ยิน → ใช้ข้อความ → ฟอร์มเติมยอด/หมวดและขึ้นป้ายยังไม่ยืนยัน · แตะช่องยอดแล้วป้ายหาย · ไม่บันทึกเอง', async ({ page }) => {
    await fake(page);
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await expect(dlg.getByText('แปลงเสียงในเครื่องนี้ ไม่ส่งเสียงออกไปที่ใด')).toBeVisible();
    await expect(dlg.getByLabel('ข้อความที่ได้ยิน (แก้ได้)')).toHaveValue('กาแฟ หกสิบห้า');
    expect((await speech(page)).starts).toEqual([{ local: true }]);
    await dlg.getByRole('button', { name: 'ใช้ข้อความนี้' }).click();
    await expect(dlg.locator('#entry-amount')).toHaveValue('65.00');
    await expect(dlg.locator('#entry-memo')).toHaveValue('กาแฟ');
    await expect(dlg.getByText('ได้จากเสียง ตรวจก่อนบันทึก')).toBeVisible();
    await expect(dlg).toBeVisible(); // ไม่บันทึกเอง
    await dlg.locator('#entry-amount').click();
    await expect(dlg.getByText('ได้จากเสียง ตรวจก่อนบันทึก')).toHaveCount(0);
  });

  test('บันทึกครั้งแรกขณะยังไม่ตรวจยอดจากเสียง = เตือนก่อน แล้วบันทึกซ้ำได้', async ({ page }) => {
    await fake(page);
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await dlg.getByRole('button', { name: 'ใช้ข้อความนี้' }).click();
    await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(dlg.getByRole('alert')).toContainText('ยอดที่ได้จากเสียงยังไม่ได้ตรวจ');
    await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(page.locator('dialog[open]')).toBeHidden();
    await expect(page.getByText('บันทึกแล้ว: กาแฟ').first()).toBeVisible();
  });

  test('ไม่มีภาษาไทยในเครื่อง: ต้องขึ้นข้อความส่งเสียงไปเซิร์ฟเวอร์ผู้ผลิตเบราว์เซอร์ก่อน และยังไม่เริ่มฟังจนกว่าจะกดยืนยัน', async ({ page }) => {
    await fake(page, { available: 'unavailable' });
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await expect(dlg.getByText(/เสียงจะถูกส่งไปเซิร์ฟเวอร์ของผู้ผลิตเบราว์เซอร์ \(เช่น Google, Microsoft หรือ Apple\)/).first()).toBeVisible();
    expect((await speech(page)).starts).toHaveLength(0);
    await dlg.getByRole('button', { name: /เริ่มพูด \(ส่งเสียงไปบริการของเบราว์เซอร์\)/ }).click();
    await expect(dlg.getByLabel('ข้อความที่ได้ยิน (แก้ได้)')).toHaveValue('กาแฟ หกสิบห้า');
    expect((await speech(page)).starts).toEqual([{ local: false }]);
    // พูดอีกครั้ง = ต้องเห็นข้อความเตือนอีกรอบก่อนเริ่ม
    await dlg.getByRole('button', { name: 'พูดอีกครั้ง' }).click();
    await expect(dlg.getByText(/ก่อนเริ่มพูด/)).toBeVisible();
    expect((await speech(page)).starts).toHaveLength(1);
  });

  test('ภาษาไทยในเครื่องดาวน์โหลดได้: มีปุ่มติดตั้ง กดแล้วเริ่มฟังแบบในเครื่อง', async ({ page }) => {
    await fake(page, { available: 'downloadable' });
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await dlg.getByRole('button', { name: 'ติดตั้งภาษาไทยในเครื่อง' }).click();
    await expect(dlg.getByLabel('ข้อความที่ได้ยิน (แก้ได้)')).toHaveValue('กาแฟ หกสิบห้า');
    expect((await speech(page)).installs).toBe(1);
    expect((await speech(page)).starts).toEqual([{ local: true }]);
  });

  test('ตัวเลขกำกวม ("สองร้อยห้า") = ยอดว่าง บอกให้พิมพ์เอง ไม่มีป้ายยืนยัน · ยังเติมหมวด/ข้อความ', async ({ page }) => {
    await fake(page, { script: [{ t: 'กาแฟ สองร้อยห้า', f: true }] });
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await dlg.getByRole('button', { name: 'ใช้ข้อความนี้' }).click();
    await expect(dlg.locator('#entry-amount')).toHaveValue('');
    await expect(dlg.getByText('ฟังตัวเลขไม่ชัด พิมพ์จำนวนเงินเอง หรือพูดใหม่')).toBeVisible();
    await expect(dlg.getByText('ได้จากเสียง ตรวจก่อนบันทึก')).toHaveCount(0);
    await expect(dlg.locator('#entry-memo')).toHaveValue('กาแฟ');
  });

  test('แก้ข้อความที่ได้ยินก่อนใช้ได้ · Enter ในช่องข้อความ = ใช้ข้อความ ไม่ส่งฟอร์ม', async ({ page }) => {
    await fake(page);
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    const box = dlg.getByLabel('ข้อความที่ได้ยิน (แก้ได้)');
    await expect(box).toHaveValue('กาแฟ หกสิบห้า');
    await box.fill('ข้าวมันไก่ ห้าสิบ');
    await box.press('Enter');
    await expect(dlg.locator('#entry-amount')).toHaveValue('50.00');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('alert')).toHaveCount(0);
  });

  test('Alt+M เปิดแผน · ปิดหน้าต่างแล้วหยุดฟังทันที', async ({ page }) => {
    await fake(page, { hang: true });
    const dlg = await openDialog(page);
    await page.keyboard.press('Alt+KeyM');
    await expect(dlg.getByRole('group', { name: /พูดจดรายการ/ })).toBeVisible();
    await expect.poll(async () => (await speech(page)).starts.length).toBe(1);
    await dlg.getByRole('button', { name: 'ปิดหน้าต่าง' }).click();
    await expect(page.locator('dialog[open]')).toBeHidden();
    expect((await speech(page)).aborts).toBe(1); // ปิดหน้าต่าง = หยุดฟัง
  });

  test('contrast WCAG AA: แผนพูดจดทั้งตอนเลือก (มีคำเตือนส่งเสียง) และตอนตรวจข้อความ · ธีมอวกาศ', async ({ page }) => {
    await fake(page, { available: 'unavailable' });
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await expect(dlg.getByRole('button', { name: /เริ่มพูด/ })).toBeVisible();
    expect((await pageContrastFailures(page)).failures).toEqual([]);
    await dlg.getByRole('button', { name: /เริ่มพูด/ }).click();
    await expect(dlg.getByRole('button', { name: 'ใช้ข้อความนี้' })).toBeVisible();
    expect((await pageContrastFailures(page)).failures).toEqual([]);
  });

  test('contrast WCAG AA: ฟอร์มเดิม (หน้าภาพรวม) ธีมมืด', async ({ page }) => {
    await fake(page, { available: 'unavailable' });
    await page.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (route) => route.abort());
    await page.goto('/harness.html?seed=1');
    await expect(page.getByText('ข้าวมันไก่').first()).toBeVisible({ timeout: 20_000 });
    await openDesktopView(page, 'ภาพรวม');
    await page.getByRole('button', { name: /เพิ่มรายการ/ }).first().click();
    const dlg = page.locator('dialog[open]');
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await expect(dlg.getByRole('button', { name: /เริ่มพูด/ })).toBeVisible();
    expect((await pageContrastFailures(page)).failures).toEqual([]);
  });

  test('ฟังอยู่เห็นสถานะ · Esc ปิดเฉพาะแผงไมค์ ไม่ปิดหน้าต่าง · ฟังจบโฟกัสไปช่องข้อความ · Alt+M ไม่ทิ้งข้อความที่กำลังแก้', async ({ page }) => {
    await fake(page, { hang: true });
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await expect(dlg.getByText('กำลังฟัง… พูดได้เลย')).toBeVisible();
    await dlg.locator('#entry-memo').fill('ของที่กรอกไว้');
    await dlg.getByRole('button', { name: 'หยุดฟัง' }).focus();
    await page.keyboard.press('Escape');
    await expect(dlg.getByRole('group', { name: /พูดจดรายการ/ })).toHaveCount(0);
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('#entry-memo')).toHaveValue('ของที่กรอกไว้');
  });

  test('ฟังจบ: โฟกัสไปช่องข้อความ · Alt+M ตอนมีข้อความไม่ปิดแผง', async ({ page }) => {
    await fake(page);
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    const box = dlg.getByLabel('ข้อความที่ได้ยิน (แก้ได้)');
    await expect(box).toBeFocused();
    await page.keyboard.press('Alt+KeyM');
    await expect(box).toHaveValue('กาแฟ หกสิบห้า');
  });

  test('ตัวหนังสือและปุ่มในแผนพูดจดอ่านออก (ปุ่มสูงอย่างน้อย 44px)', async ({ page }) => {
    await fake(page);
    const dlg = await openDialog(page);
    await dlg.getByRole('button', { name: /พูดจด/ }).click();
    await expect(dlg.getByRole('button', { name: 'ใช้ข้อความนี้' })).toBeVisible();
    for (const b of await dlg.locator('.voice button').all()) {
      const box = await b.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(43.5);
    }
  });
});
