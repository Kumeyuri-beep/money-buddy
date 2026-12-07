# งานเล็กก่อนปล่อย (เจ้าของสั่ง 7 ธ.ค. 2569)
- หน้า "ไม่พบหน้านี้" + ปุ่มกลับหน้าหลัก (`isKnownPath` ใน `src/app/route.ts` · `NotFoundPage`)
- สถานะกำลังโหลดตอนเปิดเว็บ/รอข้อมูล ไม่มีจอว่าง
- meta description อันเดียว · `public/robots.txt` Disallow: / · meta robots noindex, nofollow
- ห้ามทำ: analytics, sitemap, แก้ข้อความนโยบายความเป็นส่วนตัว, แก้ CSP/Permissions-Policy
เกณฑ์เสร็จ: เทสต์หน่วย + Playwright 360/390/1280/1440 · design-critic ผ่าน
