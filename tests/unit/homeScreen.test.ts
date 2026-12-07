import { describe, expect, it } from 'vitest';

/** "เพิ่มลงหน้าจอโฮม" (เจ้าของสั่ง 13 พ.ย. 2569): manifest + ไอคอน + theme color · ห้ามมี service worker ที่แคชข้อมูลการเงิน · CSP ไม่หลวม */
const raws = import.meta.glob(['/index.html', '/vercel.json', '/package.json', '/public/manifest.webmanifest', '/public/favicon.svg', '/src/ui/styles.css', '/src/**/*.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const publicScripts = import.meta.glob('/public/**/*.{js,mjs}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const pngs = import.meta.glob('/public/*.png', { query: '?inline', import: 'default', eager: true }) as Record<string, string>;
const icos = import.meta.glob('/public/favicon.ico', { query: '?inline', import: 'default', eager: true }) as Record<string, string>;
const read = (p: string): string => raws['/' + p] ?? '';
const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
  name: string; short_name: string; lang: string; start_url: string; scope: string; display: string; background_color: string; theme_color: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
};
const indexHtml = read('index.html');
const vercel = JSON.parse(read('vercel.json')) as { headers: { headers: { key: string; value: string }[] }[] };
const csp = vercel.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')?.value ?? '';

/** อ่านส่วนหัว PNG จากไฟล์จริง (vite คืนเป็น data URI) */
function pngInfo(path: string): { width: number; height: number; bitDepth: number; colorType: number } {
  const uri = pngs['/' + path];
  expect(uri, path + ' ต้องมีไฟล์').toBeTruthy();
  const bin = atob(String(uri).split(',')[1] ?? '');
  const b = (i: number): number => bin.charCodeAt(i);
  const u32 = (i: number): number => ((b(i) << 24) | (b(i + 1) << 16) | (b(i + 2) << 8) | b(i + 3)) >>> 0;
  expect([0, 1, 2, 3, 4, 5, 6, 7].map(b), path).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(bin.slice(12, 16), path).toBe('IHDR');
  return { width: u32(16), height: u32(20), bitDepth: b(24), colorType: b(25) };
}

describe('web app manifest', () => {
  it('ชื่อแอป Money Buddy · ภาษาไทย · เปิดแบบแอป (standalone) · ขอบเขตทั้งเว็บ', () => {
    expect(manifest.name).toBe('Money Buddy');
    expect(manifest.short_name).toBe('Money Buddy');
    expect(manifest.lang).toBe('th');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
  });
  it('สีพื้นและสีแถบของแอปที่ติดตั้ง = พื้นธีมมืด v2 (#0B0A12) · meta theme-color ยังตรง --bg พื้นฐาน (แถบมือถือ ไม่เปลี่ยน)', () => {
    expect(read('src/ui/styles.css')).toContain(":root[data-theme='dark'] { --bg: #0B0A12;");
    expect(manifest.background_color).toBe('#0B0A12');
    expect(manifest.theme_color).toBe('#0B0A12');
    const bg = /--bg:\s*(#[0-9a-fA-F]{6})/.exec(read('src/ui/styles.css'))?.[1]?.toLowerCase();
    expect(indexHtml).toContain(`<meta name="theme-color" content="${bg}" />`);
  });
  it('ไอคอน 192 + 512 (any) และ 512 (maskable) · ไฟล์มีจริง เป็น PNG ขนาดตรงกับที่ประกาศ', () => {
    const bySize = (purpose: string) => manifest.icons.filter((i) => (i.purpose ?? 'any') === purpose).map((i) => i.sizes).sort();
    expect(bySize('any')).toEqual(['192x192', '512x512']);
    expect(bySize('maskable')).toEqual(['512x512']);
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png');
      expect(icon.src.startsWith('/'), icon.src).toBe(true);
      const info = pngInfo('public' + icon.src);
      expect(`${info.width}x${info.height}`, icon.src).toBe(icon.sizes);
    }
  });
  it('apple-touch-icon 180x180 เป็น PNG ทึบ (ไม่มีช่องโปร่งใส: iPhone จะเติมพื้นดำให้ถ้าโปร่งใส)', () => {
    const info = pngInfo('public/apple-touch-icon.png');
    expect(info).toMatchObject({ width: 180, height: 180, bitDepth: 8, colorType: 2 });
  });
});

describe('index.html', () => {
  it('ลิงก์ manifest, apple-touch-icon, ชื่อแอปบนหน้าจอโฮม และโหมดเปิดแบบแอป', () => {
    expect(indexHtml).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(indexHtml).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    expect(indexHtml).toContain('<meta name="apple-mobile-web-app-title" content="Money Buddy" />');
    expect(indexHtml).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
    expect(indexHtml).toContain('<meta name="mobile-web-app-capable" content="yes" />');
  });
  it('ไฟล์ที่ index.html ชี้ถึงมีอยู่จริงใน public/', () => {
    expect(read('public/manifest.webmanifest').length).toBeGreaterThan(50);
    for (const name of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) expect(pngs['/public/' + name], name).toBeTruthy();
  });
});

describe('ไม่มี service worker (ห้ามแคชข้อมูลการเงิน)', () => {
  it('ไม่มีการลงทะเบียน service worker ในซอร์ส (ts/tsx/js/mjs) และ index.html', () => {
    const files = Object.keys(raws).filter((k) => k.startsWith('/src/') && /\.(ts|tsx)$/.test(k));
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) expect(raws[file], file).not.toMatch(/serviceWorker|workbox|registerSW/);
    expect(indexHtml).not.toMatch(/serviceWorker/);
  });
  it('ไม่มีไฟล์ service worker/workbox ใน public/ ทุกระดับโฟลเดอร์ (ชื่อไฟล์ และการเรียก serviceWorker.register ในเนื้อหา)', () => {
    const scripts = Object.entries(publicScripts);
    // หมายเหตุ: public/ocr/ ไม่อยู่ใน git (คัดลอกจาก node_modules ตอน dev/build) ใน CI จึงอาจไม่มีไฟล์ในชุดนี้เลย · ไม่บังคับว่าต้องมี
    for (const [path, text] of scripts) {
      expect(path, path).not.toMatch(/(^|\/)(sw|service-?worker|workbox)[^/]*\.m?js$/i);
      expect(text, path).not.toMatch(/serviceWorker\s*\.\s*register|importScripts\([^)]*workbox|workbox-/);
    }
  });
  it('ไม่มีปลั๊กอิน PWA ใน dependencies', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
    expect(names.filter((n) => /workbox|vite-plugin-pwa|next-pwa|sw-precache/i.test(n))).toEqual([]);
  });
});

describe('CSP ยังไม่หลวมหลังเพิ่ม manifest', () => {
  it("เพิ่มเฉพาะ manifest-src 'self' · default-src 'none' และคำสั่งอื่นเดิมครบ", () => {
    const parts = csp.split(';').map((p) => p.trim()).filter(Boolean);
    expect(parts).toContain("manifest-src 'self'");
    expect(parts).toContain("default-src 'none'");
    expect(parts).toContain("img-src 'self'");
    expect(parts).toContain("connect-src 'self' https://otndefvbosbunonmmuwn.supabase.co");
    expect(parts).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(parts).toContain("worker-src 'self'");
    expect(csp).not.toMatch(/'unsafe-inline'|'unsafe-eval'|\*|data:|blob:|http:/);
  });
});

describe('favicon และภาพ Open Graph', () => {
  it('favicon.ico มีขนาด 16, 32, 48 · favicon.svg ใช้สีม่วง #8B5CF6 · index.html ชี้ทั้งสองไฟล์', () => {
    const bin = atob(String(Object.values(icos)[0] ?? '').split(',')[1] ?? '');
    const b = (i: number): number => bin.charCodeAt(i);
    expect([b(0), b(1), b(2), b(3), b(4)]).toEqual([0, 0, 1, 0, 3]);
    expect([0, 1, 2].map((n) => b(6 + n * 16))).toEqual([16, 32, 48]);
    expect(read('public/favicon.svg')).toContain('#8B5CF6');
    expect(indexHtml).toContain('<link rel="icon" href="/favicon.ico" sizes="48x48" />');
    expect(indexHtml).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />');
  });
  it('og-image.png 1200x630 และ meta og:title / og:description / og:image (URL เต็ม https)', () => {
    expect(pngInfo('public/og-image.png')).toMatchObject({ width: 1200, height: 630 });
    expect(indexHtml).toContain('<meta property="og:title" content="Money Buddy" />');
    expect(indexHtml).toMatch(/<meta property="og:description" content="[^"]{20,}" \/>/);
    expect(indexHtml).toContain('<meta property="og:image" content="https://money-buddy-phi.vercel.app/og-image.png" />');
  });
});
