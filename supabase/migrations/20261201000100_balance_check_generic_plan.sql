-- ตัวตรวจสมดุล (R16) ให้ใช้แผนคำสั่งแบบทั่วไปเสมอ (เจ้าของอนุมัติให้ "เตรียม" 1 ธ.ค. 2569 · docs/decisions/2026-12-01-balance-check-plan.md)
-- ใส่ฐานข้อมูลแล้ว 1 ธ.ค. 2569 (เจ้าของอนุมัติ) ก่อน 20261205000100_retire_legacy_rpc (PR #300) · เทสต์ SQL หลังใส่และผลวัด: docs/HANDOFF.md §132
-- ข้อควรระวัง: ถ้า create or replace function private.assert_entry_balanced ในอนาคต ต้องใส่ set plan_cache_mode = 'force_generic_plan' ในนิยามด้วย ไม่งั้นค่านี้หาย (balance_check_plan_test.sql T1a จับได้)
--
-- ปัญหา: ผู้ใช้ที่ยังไม่มีสถิติ ฐานข้อมูลประเมินว่ามีบรรทัดเดียวต่อผู้ใช้ จึงเลือก lines_user_account_idx (ใช้ได้แค่ user_id)
--   แล้วอ่านบรรทัดทั้งหมดของผู้ใช้ทุกครั้งที่ตรวจหนึ่งรายการ เวลารวมโตตามจำนวนบรรทัดกำลังสอง
-- ทางแก้: แผนทั่วไปเลือก lines_pkey (user_id, entry_id) ซึ่งอ่านเฉพาะบรรทัดของรายการที่ตรวจ
-- ไม่เปลี่ยนวิธีตรวจเงิน: เนื้อฟังก์ชัน ชนิดความปลอดภัย (invoker) search_path สิทธิ์ และ trigger เดิมทุกอย่าง
-- เป็นการตั้งค่าบนฟังก์ชันอย่างเดียว ไม่แตะตารางหรือข้อมูล · ย้อนกลับ: alter function private.assert_entry_balanced(uuid, text) reset plan_cache_mode;

alter function private.assert_entry_balanced(uuid, text) set plan_cache_mode = 'force_generic_plan';
