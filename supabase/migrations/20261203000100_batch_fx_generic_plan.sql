-- ตัวลบแบบแบ่งชุด (private.delete_entry_batch) และการนำเข้าข้อมูลลงทุน (private.import_ledger_investments) ให้ใช้แผนคำสั่งแบบทั่วไปเสมอ
-- (เจ้าของอนุมัติให้ "ตรวจและเตรียม" 3 ธ.ค. 2569 · docs/decisions/2026-12-03-batch-fx-plan.md) · **ยังไม่ได้ใส่ฐานข้อมูล รอเจ้าของอนุมัติ**
--
-- ปัญหา (แบบเดียวกับ #310): ทั้งสองฟังก์ชันนับบรรทัดต่อรายการด้วย (user_id, entry_id) · ผู้ใช้ที่ยังไม่มีสถิติ แผนเฉพาะค่าเลือก lines_user_account_idx
--   (ใช้ได้แค่ user_id) แล้วอ่านบรรทัดทั้งหมดของผู้ใช้ทิ้งทุกรายการ · แผนทั่วไปใช้ lines_pkey
-- ผลวัด (ย้อนกลับ ผู้ใช้สมมติ 15,000 รายการ): ลบหนึ่งชุด 500 รายการ ≥1,000 ms → ราว 260 ms · ตรวจแลกเงินตอนนำเข้า 500 รายการ 64–70 ms → 4–5 ms
-- ไม่เปลี่ยนวิธีตรวจเงินหรือการลบ: เนื้อฟังก์ชัน ชนิดความปลอดภัย search_path สิทธิ์ เหมือนเดิมทุกอย่าง เป็นการตั้งค่าบนฟังก์ชันอย่างเดียว
-- ย้อนกลับ: alter function ... reset plan_cache_mode;
-- ข้อควรระวัง: ถ้า create or replace สองฟังก์ชันนี้ในอนาคต ต้องใส่ set plan_cache_mode = 'force_generic_plan' ในนิยามด้วย (batch_fx_plan_test.sql T1 จับได้)

alter function private.delete_entry_batch(uuid) set plan_cache_mode = 'force_generic_plan';
alter function private.import_ledger_investments(jsonb) set plan_cache_mode = 'force_generic_plan';
