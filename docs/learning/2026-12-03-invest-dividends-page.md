# หน้า Analytics · Dividends (หน้าแรกของแผน Analytics ไม่ใช้ราคาตลาด)

## ทำอะไร
หน้าใหม่ตามแบบร่าง `docs/design/invest-v2/12-analytics-dividends` ทุกค่าก่อนภาษี:
- **Yield** (R25.2) และ yield on cost
- **Dividends:** ยอด 12 เดือน (R25.1) · เฉลี่ยต่อเดือน (R25.5 · ค่าเฉลี่ยย้อนหลัง ไม่ใช่ประมาณการ) · เทียบ 12 เดือนก่อนหน้า (R25.6 · ทศนิยม 2 ตำแหน่ง · ฿ มี tooltip ว่ารวมผลค่าเงิน · "—" ถ้าประวัติไม่ถึง 2 ปี)
- **Yield/Payout** รายหุ้น · **Passive income diversification** (สัดส่วนรายได้ปันผล R17) · **Dividends received** 12 เดือนปฏิทิน · **Dividends received by holding**
- **Dividend rating · Average annual growth · Future payments** เป็นการ์ด "ยังไม่พร้อม" (ต้องใช้ข้อมูลตลาดเฟส B)

## ทำไม
เป็นหน้าที่ได้ประโยชน์มากที่สุดจากข้อมูลที่ผู้ใช้บันทึกเองอยู่แล้ว

## ทดสอบอย่างไร
- `tests/unit/dividendsView.test.ts` ตัวอย่างในกฎทุกค่า (679 / 22,000 / 1,162 / −1,041 / ±1) ขอบช่วงวันที่ 29 ก.พ. ปันผลไม่มีเรต ประวัติ 24 เดือน
- `tests/e2e/invest-dividends.spec.ts` ที่ 360 390 1280 1440
- ตัวเลขทั้งหมดมาจาก `src/domain/invest/dividendsView.ts` ไม่มีสูตรเงินในหน้าจอ
