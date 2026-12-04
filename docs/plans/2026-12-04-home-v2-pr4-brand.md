# แผน home v2 PR 4: ชื่อเมนู ชื่อแอป และโลโก้ต่อบัญชี (ทาง ก)

เจ้าของตอบ 4 ธ.ค. 2569 (ข้อ B): เลือกทาง ก (คีย์ใหม่ในตาราง settings เดิม) · ชื่อแท็บเบราว์เซอร์ "Money Buddy" คงที่ · ข้อเสนอ `docs/proposals/home-v2-pr4-brand-storage.md`

1. เทสต์ก่อน: `tests/unit/brandSettings.test.ts` (นับ grapheme, ขอบ 0/1/20/21, ไทยสระบน, อีโมจิ, ตัวควบคุม/กลับทิศ, สีนอกรายการ, คีย์เมนูแปลก) · `brandEdit.test.ts` · `brandBackup.test.ts` · `tests/e2e/drawerBrand.spec.ts`
2. โดเมน: `src/domain/bills/brandSettings.ts` + เพิ่มคีย์ `menuNames`/`brand` ใน `settings.ts`, `settingsPatch.ts`
3. หน้าจอ: Drawer ดินสอแก้ชื่อเมนู + แผงชื่อแอป/โลโก้ · บันทึกผ่าน `repo.updateSettings` (merge_settings_if เดิม)
4. ฐานข้อมูล: `20261210000300_settings_brand_check.sql` (add check constraint NOT VALID → VALIDATE) + `supabase/tests/settings_brand_check_test.sql`
5. ตรวจ: security-auditor + design-critic · เปิด PR แบบ **draft** · **หยุดรอเจ้าของอนุมัติ migration** (AUTOPILOT ข้อ 1) ก่อน dry-run/นับแถว/ใส่จริง/เทสต์ SQL/live-contract
