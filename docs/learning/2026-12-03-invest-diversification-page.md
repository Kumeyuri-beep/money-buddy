# หน้า Analytics · Diversification (แผน Analytics 2/3)

## ทำอะไร
หน้าใหม่ตามแบบร่าง `docs/design/invest-v2/11-analytics-diversification`:
- **All holdings:** สัดส่วนของหุ้นแต่ละตัวตามมูลค่าตลาด · ติ๊ก **Buy in** = แบ่งตามต้นทุนของที่ยังถืออยู่
- **กลุ่ม 5 แบบ:** Sectors (ที่ผู้ใช้เลือกตอนเพิ่มหุ้น · ไม่ได้เลือก = Not set) · Classes (หุ้น/กองทุน/อื่นๆ) · Currencies (หน้านี้มีแต่หุ้นสหรัฐ จึงเป็น USD ทั้งหมด) · Regions / Countries (ดูจากตลาดที่ซื้อ NYSE/NASDAQ = สหรัฐ · อื่นๆ = Unknown)
- **Show holdings:** แสดงชื่อย่อหุ้นในแต่ละกลุ่ม
- **X-Ray Funds:** Soon (ต้องใช้ข้อมูลตลาดเฟส B)

## ไม่มีสูตรเงินใหม่
สัดส่วนใช้ `allocateBps` (R17) น้ำหนักเป็นยอดในสกุลที่แสดง (R26: มุมมอง $ ไม่ต้องใช้เรต · เหตุผล `docs/decisions/2026-12-03-diversification-weights.md`) · ไม่มีราคา/เรต = ไม่แสดงสัดส่วน ห้ามใช้ต้นทุนแทนมูลค่า (R20.7)

## ทดสอบอย่างไร
`tests/unit/investDiversification.test.ts` · `tests/e2e/invest-diversification.spec.ts` ที่ 360 390 1280 1440
