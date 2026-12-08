import { expect, test, type Page } from '@playwright/test';

// ฐานจำลองเท่านั้น (mb-legacy-local / mb-legacy-web ในเบราว์เซอร์ใหม่ของ Playwright) · ข้อมูลสมมติ
async function open(page: Page, kind: string) {
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  await page.goto(`/harness.html?legacy=${kind}&view=${encodeURIComponent('โปรไฟล์')}`);
  await expect(page.getByRole('heading', { name: 'โปรไฟล์', exact: true })).toBeVisible();
}
const card = (page: Page) => page.getByRole('region', { name: 'ข้อมูลเก่าในเครื่องนี้' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'ลบข้อมูลเก่าในเครื่องนี้' });
const removeButton = (page: Page) => dialog(page).getByRole('button', { name: 'ลบข้อมูลในเครื่อง', exact: true });
const countLocal = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('mb-legacy-local');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const c = req.result.transaction('accounts').objectStore('accounts').count();
          c.onsuccess = () => {
            req.result.close();
            resolve(c.result);
          };
        };
      }),
  );

for (const width of [1280, 1440, 360]) {
  test(`ลบได้หลังดาวน์โหลดสำรอง ติ๊ก และใส่รหัสถูก (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, 'missing');
    await card(page).getByRole('button', { name: 'ลบข้อมูลเก่าในเครื่องนี้' }).click();
    await expect(dialog(page).getByText('รายการในเครื่องที่ไม่พบบนเว็บ: 1')).toBeVisible();
    await expect(removeButton(page)).toBeDisabled();
    await dialog(page).getByRole('checkbox', { name: /เห็นไฟล์สำรองแล้ว/ }).check();
    await expect(removeButton(page)).toBeDisabled(); // ยังไม่ได้ดาวน์โหลด
    const download = page.waitForEvent('download');
    await dialog(page).getByRole('button', { name: 'ดาวน์โหลดสำรองข้อมูลในเครื่อง' }).click();
    expect((await download).suggestedFilename()).toMatch(/^money-buddy-backup-.*\.json$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await dialog(page).evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);

    // รหัสผิด = ไม่ลบ
    await removeButton(page).click();
    await page.getByLabel('รหัสผ่านของคุณ').fill('wrong');
    await page.getByRole('button', { name: 'ลบข้อมูลเก่า', exact: true }).click();
    await expect(dialog(page).getByText(/ยังไม่ได้ลบอะไร/)).toBeVisible();
    await expect(removeButton(page)).toBeFocused();
    expect(await countLocal(page)).toBeGreaterThan(0);

    await removeButton(page).click();
    await page.getByLabel('รหัสผ่านของคุณ').fill('correct-password-123');
    await page.getByRole('button', { name: 'ลบข้อมูลเก่า', exact: true }).click();
    await expect(card(page).getByText('ลบข้อมูลเก่าในเครื่องนี้แล้ว ข้อมูลบนเว็บอยู่ครบ')).toBeVisible();
    expect(await countLocal(page)).toBe(0);
  });
}

test('อ่านข้อมูลบนเว็บไม่ได้ = ปุ่มลบกดไม่ได้', async ({ page }) => {
  await open(page, 'offline');
  await card(page).getByRole('button', { name: 'ลบข้อมูลเก่าในเครื่องนี้' }).click();
  await expect(dialog(page).getByText(/อ่านข้อมูลบนเว็บไม่ได้/)).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'ดาวน์โหลดสำรองข้อมูลในเครื่อง' }).click();
  await download;
  await dialog(page).getByRole('checkbox', { name: /เห็นไฟล์สำรองแล้ว/ }).check();
  await expect(removeButton(page)).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  expect(await countLocal(page)).toBeGreaterThan(0);
});

test('ข้อมูลเก่าเป็นของบัญชีอื่น = ไม่มีการ์ด', async ({ page }) => {
  await open(page, 'other');
  await expect(page.getByRole('heading', { name: 'ข้อมูลและความเป็นส่วนตัว' })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
