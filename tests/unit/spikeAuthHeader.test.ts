import { describe, expect, it } from 'vitest';

/**
 * scripts/spike-auth.mjs (รันในเครื่องเจ้าของเท่านั้น ผู้ช่วยห้ามรัน): ตั้งแต่ 20261210000100 (#307) ฐานข้อมูลปฏิเสธการเขียนของผู้ใช้ที่ล็อกอิน
 * ถ้าไม่ส่งหัวคำขอ x-expected-user (PT428) · ทุกคำสั่งเขียนในสคริปต์จึงต้องส่งหัวคำขอ ไม่งั้นข้อ "เขียนได้หลังเปลี่ยนรหัส" ล้ม
 * และข้อ "เขียนไม่ได้ก่อนเปลี่ยนรหัส" ผ่านด้วยเหตุผลผิด (ต้องเป็นด่าน RLS 42501 เท่านั้น)
 */
const text = Object.values(import.meta.glob('/scripts/spike-auth.mjs', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0] ?? '';
// client ที่ล็อกอินเป็นผู้ใช้ทดสอบ (สร้างด้วย newAnon) · client ผู้ดูแลชื่อ admin ไม่ติดด่านนี้
const userClients = [...text.matchAll(/const (\w+) = newAnon\(\)/g)].map((m) => m[1]!);

describe('scripts/spike-auth.mjs ส่งข้อมูลบัญชีทุกคำสั่งเขียน', () => {
  it('มีไฟล์ และพบ client ของผู้ใช้', () => {
    expect(text.length).toBeGreaterThan(1000);
    expect(userClients).toContain('user');
  });
  it('ทุก insert/update/delete/upsert ของ client ผู้ใช้ส่ง x-expected-user (รวมคำสั่งที่เขียนหลายบรรทัด)', () => {
    let writes = 0;
    for (const c of userClients) {
      for (const m of text.matchAll(new RegExp(`\\b${c}\\.from\\([^)]*\\)\\s*\\.(insert|update|delete|upsert)\\([\\s\\S]*?;`, 'g'))) {
        writes += 1;
        expect(m[0], m[0]).toContain(".setHeader('x-expected-user', userId)");
      }
    }
    expect(writes).toBeGreaterThanOrEqual(2);
  });
  it('client ผู้ใช้ไม่เรียก rpc (ถ้าจะเพิ่ม ต้องเพิ่มการส่งหัวคำขอและแก้เทสต์นี้)', () => {
    for (const c of userClients) expect(text, c).not.toMatch(new RegExp(`\\b${c}\\.rpc\\(`));
  });
  it('ข้อ "เขียนไม่ได้ก่อนเปลี่ยนรหัส" นับผ่านเฉพาะรหัสด่าน RLS 42501', () => {
    expect(text).toContain("writeBefore.error?.code === '42501'");
  });
});
