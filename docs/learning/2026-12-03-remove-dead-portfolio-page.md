# ลบไฟล์หน้าพอร์ตเก่าที่ไม่มีทางเข้าแล้ว (3 ธ.ค. 2569)

## ทำอะไร
- ลบ `src/ui/UsOverview.tsx`, `src/ui/PortfolioPage.tsx`, `src/ui/invest/TransactionsTab.tsx`
- ลบเทสต์ 1 ข้อใน `tests/unit/needsRateComponents.test.ts` ที่ render `UsOverview` อย่างเดียว

## ตรวจก่อนลบ (เจ้าของสั่งให้ยืนยัน)
- ไม่มีไฟล์ไหนใน `src/` import สามไฟล์นี้ (ทั้ง import ปกติ, lazy และ import()) · มีแค่เทสต์ข้างบน
- เส้นทาง (`src/app/route.ts`) ไม่มีอันไหนชี้มาที่สามไฟล์นี้ · หน้า /invest แต่ละส่วนใช้ไฟล์ใน `src/ui/invest/pages/`
- เมนู Add → "Thai fund / Thai stock" (ที่ตกลงให้คงฟอร์มเดิม) เปิด `PortfolioView` **โดยตรง** จาก `src/ui/invest/pages/TransactionsPage.tsx` ไม่ผ่าน `PortfolioPage` · ไฟล์นี้ไม่ถูกลบ ยังใช้งานเหมือนเดิม
- "หน้าพอร์ต" ที่ #363 พูดถึง คือ `PortfolioView` ตัวเดียวกันนี้ (ข้อความ "N items have no price entered yet") เปิดได้จากหน้า Transactions → Add → Thai fund / Thai stock
- ของที่สามไฟล์นี้ใช้ (PortfolioView, PortfolioTransfer, UsStocksView, buildUsPortfolio ฯลฯ) ยังมีที่อื่นใช้ทุกตัว ไม่มีอะไรกลายเป็นโค้ดค้าง

## ทดสอบอย่างไร
- typecheck · `npm test` · build · e2e ทั้งชุด
