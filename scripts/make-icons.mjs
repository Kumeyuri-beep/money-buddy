// สร้างไอคอนแอป favicon และภาพ Open Graph: node scripts/make-icons.mjs
// ธีม v2: พื้นม่วง #8B5CF6 + ตัว ฿ สีขาว (วาดเป็นเส้น SVG เอง ไม่พึ่งฟอนต์) · เรนเดอร์ด้วย Chromium ของ Playwright
// ผลลัพธ์ถูก commit ไว้ใน public/ (ไม่ต้องรันตอน build) · ไม่แตะเครือข่าย ไม่อ่านไฟล์ลับ ไม่มีตัวเลขการเงิน
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = (name) => resolve(root, 'public', name);
const PURPLE = '#8B5CF6';
const BG = '#0B0A12';

/** scale = ขนาด ฿ เทียบกับกรอบ 100 · radius = มุมมนของพื้น (0 = เต็มกรอบ ให้ระบบตัดมุมเอง) */
const iconSvg = (scale, radius, stroke = 8) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Money Buddy">
  <rect width="100" height="100" rx="${radius}" fill="${PURPLE}"/>
  <g transform="translate(50 50) scale(${scale}) translate(-51.5 -50)" fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">
    <path d="M36 28H54a11 11 0 0 1 0 22H36M54 50h2a11 11 0 0 1 0 22H36V28"/>
    <path d="M47 18V82"/>
  </g>
</svg>
`;

const font = (subset, weight) => {
  const file = resolve(root, `node_modules/@fontsource/ibm-plex-sans-thai/files/ibm-plex-sans-thai-${subset}-${weight}-normal.woff2`);
  const range = subset === 'thai' ? 'U+0E00-0E7F' : 'U+0000-00FF';
  return `@font-face{font-family:Plex;font-weight:${weight};unicode-range:${range};src:url(data:font/woff2;base64,${readFileSync(file).toString('base64')})}`;
};

const ogHtml = `<!doctype html><meta charset="utf-8"><style>
${['thai', 'latin'].flatMap((s) => [font(s, 400), font(s, 700)]).join('\n')}
body{margin:0;width:1200px;height:630px;font-family:Plex;color:#F4F2FA;display:flex;align-items:center;gap:64px;padding:0 96px;box-sizing:border-box;
  background:radial-gradient(900px 600px at 12% 40%,rgba(139,92,246,.34),transparent 70%),${BG}}
svg{width:296px;height:296px;flex:none}
h1{font-size:96px;line-height:1.15;margin:0 0 20px;font-weight:700;white-space:nowrap}
p{font-size:40px;line-height:1.5;margin:0;color:#A9A5BC;font-weight:400}
</style>${iconSvg(1, 22)}<div><h1>Money Buddy</h1><p>จดรายรับรายจ่าย บิล และเป้าหมาย<br>แอปจัดการเงินส่วนตัวภาษาไทย</p></div>`;

const browser = await chromium.launch();
const page = await browser.newPage();

async function shot(html, width, height, transparent = false) {
  await page.setViewportSize({ width, height });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ omitBackground: transparent });
}
const iconHtml = (svg) => `<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`;

/** [ชื่อไฟล์, ขนาด, ขนาด ฿] · maskable ย่อ ฿ ให้อยู่ในวงกลมปลอดภัย 80% */
for (const [name, size, scale] of [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.85],
  ['apple-touch-icon.png', 180, 0.95],
]) {
  writeFileSync(out(name), await shot(iconHtml(iconSvg(scale, 0)), size, size));
}

// favicon: มุมมน ฿ ใหญ่และเส้นหนาขึ้นให้อ่านออกที่ 16px
const favicon = iconSvg(1.15, 22, 9);
writeFileSync(out('favicon.svg'), favicon);
const sizes = [16, 32, 48];
const images = [];
for (const size of sizes) images.push(await shot(iconHtml(favicon), size, size, true));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  head[at] = size;
  head[at + 1] = size;
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(images[i].length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += images[i].length;
});
writeFileSync(out('favicon.ico'), Buffer.concat([head, ...images]));

writeFileSync(out('og-image.png'), await shot(ogHtml, 1200, 630));
await browser.close();
console.log('เขียนไอคอน favicon และ og-image ลง public/ แล้ว');
