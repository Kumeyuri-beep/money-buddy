# หน้า Diversification: เปิดแท็บ Classes เมื่อยังไม่มี sector

## ทำอะไร
- ถ้าหุ้นที่ถืออยู่ยังไม่มีตัวไหนใส่ sector หน้าจะเปิดที่แท็บ **Classes** แทน Sectors (ไม่ต้องเห็น "Not set 100%" เป็นอย่างแรก) พร้อมข้อความสั้นๆ ว่า sector ใส่ได้ตอนเพิ่มหุ้น และลิงก์ไป Portfolio → Holdings
- ถ้ามีหุ้นที่ใส่ sector อย่างน้อยหนึ่งตัว ยังเปิดที่ Sectors เหมือนเดิม · ผู้ใช้กดเลือกแท็บเองได้ตลอด
- กันชื่อ sector "other" ชนกับก้อน "Other" ของโดนัท (สีและไฮไลต์ไม่ปนกันแล้ว)

## ทำไม
เจ้าของสั่ง 3 ธ.ค. 2569 · แอปยังไม่มีหน้าแก้ sector ของหุ้นที่เพิ่มไปแล้ว (เจ้าของเลือกให้ลิงก์ไป Holdings ก่อน · การแก้ sector ของหุ้นเดิมจดไว้ใน backlog)

## ทดสอบอย่างไร
`tests/unit/investDiversification.test.ts` (hasSector) · `tests/e2e/invest-diversification.spec.ts` (เปิดที่ Classes · ลิงก์ไป Holdings) ที่ 360 390 1280 1440
