import { describe, expect, it } from 'vitest';
import { checkSourceImage, cropSquare, encodeWithin, fromBase64, MAX_IMAGE_FILE_BYTES, MAX_OUTPUT_BYTES, storedImageBytes, toBase64 } from '../../src/app/userImage';

// ไฟล์สังเคราะห์: มีแค่หัวไฟล์ที่บอกขนาด ไม่ใช่รูปจริง
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}
function webp(width: number, height: number, extra = 0): Uint8Array {
  const b = new Uint8Array(30 + extra);
  b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  b.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
  const put = (at: number, v: number) => b.set([v & 255, (v >> 8) & 255, (v >> 16) & 255], at);
  put(24, width - 1);
  put(27, height - 1);
  return b;
}

describe('ตรวจไฟล์ต้นทางก่อนถอดรหัส', () => {
  it('รับ PNG และ WebP ที่ขนาดพอดีเพดาน', () => {
    expect(checkSourceImage(100, png(8000, 5000))).toEqual({ ok: true });
    expect(checkSourceImage(MAX_IMAGE_FILE_BYTES, webp(1, 1))).toEqual({ ok: true });
  });
  it('ไฟล์ว่างหรือเกิน 10 MB = ปฏิเสธ', () => {
    expect(checkSourceImage(0, png(10, 10)).ok).toBe(false);
    expect(checkSourceImage(MAX_IMAGE_FILE_BYTES + 1, png(10, 10)).ok).toBe(false);
  });
  it('ไม่รับ SVG/GIF หรือไฟล์ที่เปลี่ยนนามสกุล', () => {
    for (const text of ['<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'GIF89a......................', 'hello']) {
      expect(checkSourceImage(50, new TextEncoder().encode(text)).ok, text).toBe(false);
    }
  });
  it('พิกเซลมหาศาล (รูปบอมบ์) ปฏิเสธจากหัวไฟล์', () => {
    expect(checkSourceImage(100, png(8001, 10)).ok).toBe(false);
    expect(checkSourceImage(100, png(10, 8001)).ok).toBe(false);
    expect(checkSourceImage(100, png(7000, 7000)).ok).toBe(false);
    expect(checkSourceImage(100, png(0, 10)).ok).toBe(false);
  });
});

describe('ครอปจัตุรัสกลางภาพ', () => {
  it('แนวนอน แนวตั้ง และรูปเล็กกว่า 256 (ไม่ขยาย)', () => {
    expect(cropSquare(1000, 400)).toEqual({ sx: 300, sy: 0, side: 400, out: 256 });
    expect(cropSquare(401, 1000)).toEqual({ sx: 0, sy: 299, side: 401, out: 256 });
    expect(cropSquare(1, 9)).toEqual({ sx: 0, sy: 4, side: 1, out: 1 });
  });
});

describe('เข้ารหัสให้ไม่เกินเพดาน', () => {
  const blob = (size: number, type: string) => new Blob([new Uint8Array(size)], { type });
  it('ลดคุณภาพจนไม่เกินเพดาน', async () => {
    const asked: number[] = [];
    const out = await encodeWithin(async (type, q) => (asked.push(q), blob(q > 0.6 ? MAX_OUTPUT_BYTES + 1 : MAX_OUTPUT_BYTES, type)));
    expect(out?.mime).toBe('image/webp');
    expect(asked.length).toBe(3);
  });
  it('เบราว์เซอร์คืน PNG เมื่อขอ WebP = เปลี่ยนเป็น JPEG', async () => {
    const out = await encodeWithin(async (type) => blob(10, type === 'image/webp' ? 'image/png' : type));
    expect(out?.mime).toBe('image/jpeg');
  });
  it('ทำไม่ได้เลย = null', async () => {
    expect(await encodeWithin(async () => null)).toBeNull();
    expect(await encodeWithin(async (type) => blob(MAX_OUTPUT_BYTES + 1, type))).toBeNull();
  });
});

describe('รูปจากฐานข้อมูล: ตรวจซ้ำก่อนถอดรหัสภาพ', () => {
  it('base64 ไปกลับได้ครบ', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
  it('รับเฉพาะชนิดตรงไบต์และไม่เกิน 256×256', () => {
    expect(storedImageBytes({ mime: 'image/webp', data: toBase64(webp(256, 256)) })).toBeDefined();
    expect(storedImageBytes({ mime: 'image/webp', data: toBase64(webp(257, 10)) })).toBeUndefined();
    expect(storedImageBytes({ mime: 'image/webp', data: toBase64(webp(16000, 16000)) })).toBeUndefined();
    expect(storedImageBytes({ mime: 'image/jpeg', data: toBase64(webp(10, 10)) })).toBeUndefined();
    expect(storedImageBytes({ mime: 'image/webp', data: toBase64(webp(10, 10, MAX_OUTPUT_BYTES)) })).toBeUndefined();
    expect(storedImageBytes({ mime: 'image/webp', data: '!!ไม่ใช่ base64' })).toBeUndefined();
  });
});
