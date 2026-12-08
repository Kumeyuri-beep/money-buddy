import { expect, test, type Locator, type Page } from '@playwright/test';

// รูปในเทสต์สร้างในหน้าเว็บจากสีล้วน (สังเคราะห์) · ที่เก็บรูปเป็นของจำลองในหน่วยความจำ (?images=)

/** สร้างไฟล์ในหน้าเว็บแล้วใส่ให้ช่องเลือกไฟล์ที่อยู่ในขอบเขตที่ระบุ (ไม่ใช้ไฟล์จากเครื่อง) */
type Source = { kind: 'png' | 'jpeg-exif'; width: number; height: number } | { kind: 'text'; text: string };

async function putFile(scope: Locator, name: string, source: Source) {
  await scope.locator('input[type="file"]').evaluate(
    (input, [fileName, src]) => {
      const bytesOf = (url: string) => Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0));
      let parts: BlobPart[];
      let type = 'image/png';
      if (src.kind === 'text') parts = [src.text];
      else {
        const c = document.createElement('canvas');
        c.width = src.width;
        c.height = src.height;
        const g = c.getContext('2d')!;
        g.fillStyle = '#2563eb';
        g.fillRect(0, 0, src.width, src.height);
        g.fillStyle = '#f59e0b';
        g.beginPath();
        g.arc(src.width / 2, src.height / 2, Math.min(src.width, src.height) / 3, 0, Math.PI * 2);
        g.fill();
        if (src.kind === 'png') parts = [bytesOf(c.toDataURL('image/png'))];
        else {
          // แทรกก้อน EXIF ปลอม (ข้อความ GPS-SECRET) หลังหัว JPEG
          type = 'image/jpeg';
          const jpeg = bytesOf(c.toDataURL('image/jpeg'));
          const body = new TextEncoder().encode('Exif\0\0GPS-SECRET');
          parts = [jpeg.slice(0, 2), new Uint8Array([0xff, 0xe1, 0, body.length + 2]), body, jpeg.slice(2)];
        }
      }
      const transfer = new DataTransfer();
      transfer.items.add(new File(parts, fileName, { type }));
      (input as HTMLInputElement).files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [name, source] as const,
  );
}

const stored = (page: Page) => page.evaluate(() => (window as unknown as { __images?: { slot: string; mime: string; data: string }[] }).__images ?? []);

async function openProfile(page: Page, mode = '1') {
  await page.goto(`/harness.html?seed=1&images=${mode}`);
  await page.getByRole('button', { name: /โปรไฟล์และการตั้งค่า/ }).first().click();
  await expect(page.getByRole('heading', { name: 'รูปโปรไฟล์และโลโก้' })).toBeVisible();
}

const card = (page: Page) => page.locator('.user-image-card');

test.describe('อัปโหลดรูป (คอม)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('รูปโปรไฟล์: ตัวอย่าง → บันทึก → เห็นใน Drawer → ลบแล้วกลับเป็นตัวอักษร · EXIF หาย · ย่อเหลือ 256', async ({ page }) => {
    await openProfile(page);
    await putFile(card(page), 'a.jpg', { kind: 'jpeg-exif', width: 400, height: 300 });
    await expect(card(page).getByText('(ตัวอย่าง ยังไม่บันทึก)')).toBeVisible();
    expect(await stored(page)).toEqual([]);
    await card(page).getByRole('button', { name: 'บันทึกรูป' }).click();
    await expect(card(page).getByRole('status').filter({ hasText: 'บันทึกรูปโปรไฟล์แล้ว' })).toBeVisible();
    await expect(page.locator('.drawer-avatar canvas')).toBeVisible();
    const [saved] = await stored(page);
    const bytes = atob(saved!.data);
    expect(bytes.length).toBeLessThanOrEqual(65536);
    expect(bytes).not.toContain('GPS-SECRET');
    expect(bytes).not.toContain('Exif');
    const size = await page.evaluate(async ([data, mime]) => {
      const bin = Uint8Array.from(atob(data!), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bin], { type: mime! }));
      return [bitmap.width, bitmap.height];
    }, [saved!.data, saved!.mime]);
    expect(size).toEqual([256, 256]);
    const download = page.waitForEvent('download');
    await card(page).getByRole('button', { name: 'ดาวน์โหลดรูป' }).click();
    expect((await download).suggestedFilename()).toMatch(/^money-buddy-profile\.(webp|jpg)$/);
    await card(page).getByRole('button', { name: 'ลบรูป' }).click();
    await expect(page.locator('.drawer-avatar canvas')).toHaveCount(0);
    expect(await stored(page)).toEqual([]);
    await expect(card(page).getByRole('button', { name: 'เลือกรูปโปรไฟล์' })).toBeFocused();
  });

  test('ไฟล์ผิดชนิด (SVG เปลี่ยนนามสกุล) มีข้อความไทยและไม่บันทึก', async ({ page }) => {
    await openProfile(page);
    await putFile(card(page), 'x.png', { kind: 'text', text: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' });
    await expect(card(page).getByRole('alert')).toHaveText('ใช้ได้เฉพาะรูป PNG, JPG หรือ WebP');
    await expect(card(page).getByRole('button', { name: 'บันทึกรูป' })).toHaveCount(0);
  });

  test('โลโก้: เลือกจากหัวเมนู บันทึกพร้อมชื่อ · "ค่าเดิม" ลบรูป', async ({ page }) => {
    await page.goto('/harness.html?seed=1&images=1');
    const nav = page.getByRole('navigation', { name: 'เมนูหลัก' });
    await nav.locator('.drawer-brand').hover();
    await nav.getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' }).click();
    await expect(nav.getByRole('button', { name: 'เลือกรูปโลโก้' })).toBeVisible();
    await putFile(nav, 'logo.png', { kind: 'png', width: 900, height: 300 });
    await expect(nav.getByText('ตัวอย่าง ยังไม่บันทึก กดบันทึกด้านล่าง')).toBeVisible();
    expect(await stored(page)).toEqual([]);
    await nav.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(nav.locator('.drawer-head .drawer-logo canvas')).toBeVisible();
    expect((await stored(page)).map((i) => i.slot)).toEqual(['logo']);
    await nav.locator('.drawer-brand').hover();
    await nav.getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' }).click();
    await nav.getByRole('button', { name: 'ลบรูปโลโก้' }).click();
    // ปุ่มที่กดหายไป: โฟกัสต้องไม่หลุด และ Esc ยังปิดแผงได้โดยไม่ลบรูป
    await expect(nav.getByRole('button', { name: 'เลือกรูปโลโก้' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nav.locator('.drawer-head .drawer-logo canvas')).toBeVisible();
    // เมนูย่อยังเห็นรูปโลโก้
    await nav.getByRole('button', { name: 'ย่อหรือขยายเมนู' }).click();
    await expect(nav.locator('.drawer-head .drawer-logo canvas')).toBeVisible();
    await nav.getByRole('button', { name: 'ย่อหรือขยายเมนู' }).click();
    await nav.locator('.drawer-brand').hover();
    await nav.getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' }).click();
    await nav.getByRole('button', { name: 'ค่าเดิม' }).click();
    await expect(nav.locator('.drawer-head .drawer-logo canvas')).toHaveCount(0);
    await expect(nav.locator('.drawer-head .drawer-logo')).toHaveText('฿');
    expect(await stored(page)).toEqual([]);
  });

  test('ลบโลโก้จากหน้าโปรไฟล์ได้ โฟกัสไม่หลุด', async ({ page }) => {
    await openProfile(page);
    const nav = page.getByRole('navigation', { name: 'เมนูหลัก' });
    await nav.locator('.drawer-brand').hover();
    await nav.getByRole('button', { name: 'แก้ชื่อแอปและโลโก้' }).click();
    await expect(nav.getByRole('button', { name: 'เลือกรูปโลโก้' })).toBeVisible();
    await putFile(nav, 'logo.png', { kind: 'png', width: 300, height: 300 });
    await expect(nav.getByText('ตัวอย่าง ยังไม่บันทึก กดบันทึกด้านล่าง')).toBeVisible();
    await nav.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await card(page).getByRole('button', { name: 'ลบโลโก้' }).click();
    await expect(card(page).getByRole('status').filter({ hasText: 'ลบรูปโลโก้แล้ว' })).toBeFocused();
    await expect(nav.locator('.drawer-head .drawer-logo canvas')).toHaveCount(0);
    expect(await stored(page)).toEqual([]);
  });

  for (const mode of ['fail', 'bomb']) {
    test(`โหลดรูปไม่ได้/รูปในฐานข้อมูลผิดปกติ (${mode}) = ใช้ตัวอักษรเดิม แอปใช้ได้`, async ({ page }) => {
      await openProfile(page, mode);
      await expect(page.locator('.drawer-avatar')).toHaveText('ผ');
      await expect(page.locator('.drawer-avatar canvas:visible')).toHaveCount(0);
    });
  }
});

test.describe('จอแคบ: ไม่มีส่วนอัปโหลด', () => {
  for (const width of [360, 390]) {
    test(`${width}px การ์ดรูปถูกซ่อน`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/harness.html?seed=1&images=1&view=โปรไฟล์');
      await expect(page.locator('.user-image-card')).toHaveCount(1);
      await expect(page.locator('.user-image-card')).toBeHidden();
    });
  }
});
