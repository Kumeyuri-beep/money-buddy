import { describe, expect, it } from 'vitest';
import html from '../../index.html?raw';
import robots from '../../public/robots.txt?raw';

describe('ของพื้นฐานก่อนปล่อย (เจ้าของสั่ง 7 ธ.ค. 2569)', () => {
  it('meta description มีอันเดียวและไม่ว่าง', () => {
    const all = [...html.matchAll(/<meta\s+name="description"\s+content="([^"]*)"/g)];
    expect(all).toHaveLength(1);
    expect(all[0]![1]!.length).toBeGreaterThan(20);
  });
  it('ห้ามเครื่องมือค้นหาเก็บ: meta robots noindex, nofollow และ robots.txt Disallow: / (ยกเว้นบอททำภาพตัวอย่างลิงก์ Facebook/LINE)', () => {
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(robots.replace(/\r\n/g, '\n').trim()).toBe('User-agent: facebookexternalhit\nAllow: /\n\nUser-agent: *\nDisallow: /');
  });
  it('#root มีสถานะกำลังโหลดก่อนสคริปต์ทำงาน (ไม่มีจอว่าง) · ไม่ใช้ style ในหน้า (CSP)', () => {
    expect(html).toMatch(/<div id="root">\s*<p class="boot-loading" role="status">กำลังโหลด…<\/p>\s*<\/div>/);
    expect(html).not.toMatch(/<style|style="/);
  });
  it('ปิด JavaScript มีข้อความบอก', () => {
    expect(html).toContain('<noscript><p>ต้องเปิดใช้ JavaScript จึงจะใช้ Money Buddy ได้</p></noscript>');
  });
  it('ไม่มี analytics หรือสคริปต์จากภายนอก', () => {
    expect([...html.matchAll(/<script[^>]*src="([^"]*)"/g)].map((m) => m[1])).toEqual(['/theme-init.js', '/boot-check.js', '/src/main.tsx']);
  });
});
