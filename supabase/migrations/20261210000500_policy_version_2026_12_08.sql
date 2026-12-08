-- นโยบายความเป็นส่วนตัวฉบับ 2026-12-08: เพิ่มการเก็บรูปโปรไฟล์และรูปโลโก้ (เจ้าของอนุมัติให้ขึ้นเวอร์ชัน 8 ธ.ค. 2569)
-- **ยังไม่ใส่ฐานข้อมูล** · ใส่หลังเจ้าของอ่านข้อความนโยบายแล้ว และ merge/deploy เว็บต่อทันที
--   (ช่วงที่เว็บกับฐานข้อมูลคนละเวอร์ชัน จะกด "ยอมรับ" ไม่ได้)
-- ลำดับ: ใส่ → เทสต์ SQL ครบทุกไฟล์จาก branch ของ PR → live-contract บน branch → merge → live-contract บน main
-- แก้แถวข้อมูลในตารางรายการเวอร์ชัน ไม่แตะข้อมูลผู้ใช้ (profiles.consented_version คงเดิม เว็บเทียบแล้วขอยอมรับใหม่เอง)
--
-- current-policy-version: 2026-12-08

update private.policy_versions set is_current = false where is_current;
insert into private.policy_versions (version, is_current) values ('2026-12-08', true);
