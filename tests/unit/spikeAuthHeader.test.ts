import { describe, expect, it } from 'vitest';

/**
 * scripts/spike-auth.mjs (รันในเครื่องเจ้าของเท่านั้น ผู้ช่วยห้ามรัน): ตั้งแต่ 20261210000100 (#307) ฐานข้อมูลปฏิเสธการเขียนของผู้ใช้ที่ล็อกอิน
 * ถ้าไม่ส่งหัวคำขอ x-expected-user (PT428) · ทุกคำสั่งเขียนในสคริปต์จึงต้องส่งหัวคำขอ ไม่งั้นข้อ "เขียนได้หลังเปลี่ยนรหัส" ล้ม
 * และข้อ "เขียนไม่ได้ก่อนเปลี่ยนรหัส" ผ่านด้วยเหตุผลผิด (PT428 แทนด่าน RLS)
 */
const text = Object.values(import.meta.glob('/scripts/spike-auth.mjs', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0] ?? '';

describe('scripts/spike-auth.mjs ส่งข้อมูลบัญชีทุกคำสั่งเขียน', () => {
  it('มีไฟล์', () => expect(text.length).toBeGreaterThan(1000));
  it('ทุก insert/update/delete/upsert ของผู้ใช้ทดสอบ (user.from) ส่ง x-expected-user', () => {
    const writes = [...text.matchAll(/user\.from\([^)]*\)\.(insert|update|delete|upsert)\([^\n]*/g)].map((m) => m[0]);
    expect(writes.length).toBeGreaterThanOrEqual(2);
    for (const w of writes) expect(w, w).toContain(".setHeader('x-expected-user', userId)");
  });
  it('ข้อ "เขียนไม่ได้ก่อนเปลี่ยนรหัส" ต้องไม่นับ PT428 เป็นผ่าน', () => {
    expect(text).toMatch(/writeBefore\.error\?\.code !== 'PT428'/);
  });
});
