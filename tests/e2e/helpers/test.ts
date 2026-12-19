import { expect, test as base } from '@playwright/test';

/**
 * test ของชุด e2e ที่ตรึงนาฬิกาเบราว์เซอร์เป็น 20 พ.ย. 2569 (เวลาไทย) ทุกเทสต์โดยอัตโนมัติ
 * เหตุผล: ข้อมูลสมมติ (src/dev/*) ใช้วันที่ตายตัว ถ้าปล่อยให้ตามวันที่จริง เทสต์จะล้มเมื่อเวลาผ่านไป
 * (เช่น ราคาเก่าเกิน 30 วัน, หน้าต่าง 12 เดือน, "เดือนนี้") · เทสต์ที่ต้องการวันอื่นเรียก page.clock.setFixedTime ทับได้
 * ตรึงเฉพาะค่า Date (setTimeout/requestAnimationFrame ยังเดินจริง)
 */
export const FIXED_NOW = new Date('2026-11-20T03:00:00Z');

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.clock.setFixedTime(FIXED_NOW);
    await use(page);
  },
});

export { expect };
export type { Locator, Page } from '@playwright/test';
