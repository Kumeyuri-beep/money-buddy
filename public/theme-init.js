/* ตั้งธีมก่อนวาดหน้า (กันจอกะพริบมืด→สว่าง) · ไฟล์แยกเพราะ CSP ไม่อนุญาตสคริปต์ในหน้า
   ทำงานเดียวกับ applyTheme ใน src/app/theme.ts (มีเทสต์ล็อกให้ตรงกัน) · ไม่แตะข้อมูลการเงิน */
(function () {
  try {
    var choice = null;
    try {
      choice = window.localStorage.getItem('mb.theme');
    } catch (e) {}
    var root = document.documentElement;
    // คอม (≥1024px): ไม่เคยเลือก = มืด (home v2 · 4 ธ.ค. 2569) · มือถือยังตามเครื่อง
    var desktop = !!(window.matchMedia && window.matchMedia('(min-width: 1024px)').matches);
    if (choice === 'dark' || choice === 'light') root.setAttribute('data-theme', choice);
    else if (desktop) root.setAttribute('data-theme', 'dark');
    var light = choice === 'light' || (choice !== 'dark' && !desktop && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', light ? '#eef1f8' : '#07080d');
  } catch (e) {}
})();
