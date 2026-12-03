# ลบ us.allocation (สัดส่วนหุ้นสหรัฐแบบเก่า) (3 ธ.ค. 2569)

## ทำอะไร
- ลบช่อง `allocation` ออกจาก `buildUsPortfolio` (`src/app/usPortfolio.ts`)
- ลบ `stockSlices` ใน `dashboardView.ts` (สร้างไว้แต่ไม่มีหน้าจอไหนอ่าน)
- ลบการ์ด "US stock allocation" ใน `UsOverview.tsx`

## ทำไม
- เจ้าของสั่ง: ลบ us.allocation ที่ไม่มีหน้าไหนใช้
- ตัวคิดนี้แบ่งสัดส่วนตามมูลค่าบาทเสมอ และข้ามหุ้นที่ไม่มีราคาไปเงียบๆ ซึ่งขัดกับ R24.6 ฉบับใหม่ (แบ่งตามสกุลที่แสดง · ขาดราคา = "—" ทุกแถว)
- สัดส่วนที่หน้าจอใช้จริงมาจากตัวคิดเดียวกันอยู่แล้ว (Holdings, การ์ด Portfolio, Diversification, Common)
- `UsOverview` ไม่มีเส้นทางไหนเปิดถึงแล้ว (ไม่มีใคร import `TransactionsTab`) การ์ดนี้จึงไม่เคยแสดงให้ผู้ใช้เห็น

## ทดสอบอย่างไร
- ลบเทสต์ที่ตรวจเฉพาะ allocation (เทสต์ความตรงกันของสัดส่วนอยู่ใน `tests/unit/holdingsWeightConsistency.test.ts`)
- `npm test` · typecheck · build ผ่าน
