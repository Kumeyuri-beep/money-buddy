-- ด่านบรรทัดบัญชี (private.lines_guard) ให้ใช้แผนคำสั่งแบบทั่วไปเสมอ (เจ้าของอนุมัติให้ "ตรวจและเตรียม" 1 ธ.ค. 2569 · แบบเดียวกับ 20261201000100)
-- **ยังไม่ได้ใส่ฐานข้อมูล รอเจ้าของอนุมัติ**
--
-- ปัญหา: ด่านทำงานต่อบรรทัด (ผู้ใช้ทั่วไป) ค้นรายการด้วย user_id + id · ผู้ใช้ที่ยังไม่มีสถิติ แผนเฉพาะค่าเลือก entries_user_date_idx
--   (ใช้ได้แค่ user_id) แล้วอ่านรายการทั้งหมดของผู้ใช้ทิ้งทุกบรรทัด (วัด: ทิ้ง 14,999 จาก 15,000 แถว) · แผนทั่วไปใช้ entries_pkey
-- ไม่เปลี่ยนกติกาของด่าน: เนื้อฟังก์ชัน ชนิดความปลอดภัย (invoker) search_path สิทธิ์ และ trigger เดิมทุกอย่าง
-- เป็นการตั้งค่าบนฟังก์ชันอย่างเดียว ไม่แตะตารางหรือข้อมูล · ย้อนกลับ: alter function private.lines_guard() reset plan_cache_mode;
-- ข้อควรระวัง: ถ้า create or replace function private.lines_guard ในอนาคต ต้องใส่ set plan_cache_mode = 'force_generic_plan' ด้วย (lines_guard_plan_test.sql T1a จับได้)

alter function private.lines_guard() set plan_cache_mode = 'force_generic_plan';
