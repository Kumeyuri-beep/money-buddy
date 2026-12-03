# หน้า Analytics · Growth (แผน Analytics 3/3)

## ทำอะไร
หน้าใหม่ตามแบบร่าง `docs/design/invest-v2/13-analytics-growth`:
- **Dynamics of portfolio returns:** กราฟแท่งผลตอบแทนรายเดือน (เขียว = บวก แดง = ลบ) เลือกช่วง All · 12 months · รายปี · กด **View details** เปิดตารางรายเดือนเดิม
- **Holdings performance:** กำไร/ขาดทุนของหุ้นแต่ละตัวที่ยังถืออยู่ (All time) เรียงจากมากไปน้อย
- **รอข้อมูลอัตโนมัติ (เฟส B):** Portfolio value (กราฟรายวัน เทียบ S&P 500) · Portfolio performance · ช่วงสั้นของ Holdings performance

## ไม่มีสูตรเงินใหม่
ผลตอบแทนรายเดือนใช้ R25.4 (Modified Dietz · บาท) ตัวเดิม · กำไรรายหุ้นใช้ R24.6 ตัวเดิม (ตามสกุลที่แสดง) · ส่วนใหม่แค่เลือกช่วงเดือนและเรียงลำดับ · เดือนที่ไม่มีหุ้นเป็นช่องว่าง (ไม่ใช่ 0) · เดือนที่ขาดราคา/เรตเป็น "—"

## ทดสอบอย่างไร
`tests/unit/investGrowth.test.ts` (ช่วงเดือน วันสิ้นเดือน ลำดับหุ้น ไม่มีราคา ไม่มีหุ้น) · `tests/e2e/invest-growth.spec.ts` ที่ 360 390 1280 1440
