import { MAX_SLIP_PIXELS, readImageSize } from './slipImage';
import type { ImageMime } from '../storage/userImages';

/** กติกาของรูปโลโก้/รูปโปรไฟล์ (docs/proposals/upload-logo-avatar.md) · ฟังก์ชันล้วน ไม่แตะ DOM */
export const MAX_IMAGE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 8000;
export const OUTPUT_SIDE = 256;
export const MAX_OUTPUT_BYTES = 65_536;

export type ImageCheck = { ok: true } | { ok: false; message: string };

const starts = (b: Uint8Array, at: number, sig: readonly number[]) => sig.every((v, i) => b[at + i] === v);

function sniff(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | undefined {
  if (starts(b, 0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (starts(b, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts(b, 0, [0x52, 0x49, 0x46, 0x46]) && starts(b, 8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  return undefined;
}

/** ตรวจไฟล์ที่ผู้ใช้เลือกจากไบต์ก่อนถอดรหัสภาพ (ไม่เชื่อนามสกุลหรือชนิดที่เบราว์เซอร์บอก) */
export function checkSourceImage(fileSize: number, bytes: Uint8Array): ImageCheck {
  if (fileSize <= 0) return { ok: false, message: 'ไฟล์ว่าง' };
  if (fileSize > MAX_IMAGE_FILE_BYTES) return { ok: false, message: 'ไฟล์ใหญ่เกิน 10 MB' };
  if (!sniff(bytes)) return { ok: false, message: 'ใช้ได้เฉพาะรูป PNG, JPG หรือ WebP' };
  const size = readImageSize(bytes);
  if (!size || !(size.width > 0) || !(size.height > 0)) return { ok: false, message: 'อ่านขนาดรูปไม่ได้ ไฟล์อาจเสียหาย' };
  if (size.width > MAX_IMAGE_SIDE || size.height > MAX_IMAGE_SIDE || size.width * size.height > MAX_SLIP_PIXELS) {
    return { ok: false, message: 'รูปมีความละเอียดใหญ่เกินไป ลองย่อรูปก่อน' };
  }
  return { ok: true };
}

/** จัตุรัสกลางภาพ และขนาดผลลัพธ์ (ไม่ขยายรูปเล็ก) */
export function cropSquare(width: number, height: number): { sx: number; sy: number; side: number; out: number } {
  const side = Math.min(width, height);
  return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side, out: Math.min(OUTPUT_SIDE, side) };
}

const QUALITIES = [0.85, 0.7, 0.55, 0.4] as const;

/** เข้ารหัสเป็น WebP (ทำไม่ได้ใช้ JPEG) ลดคุณภาพจนไม่เกินเพดาน · บางเบราว์เซอร์คืน PNG เงียบๆ จึงต้องดูชนิดของผล */
export async function encodeWithin(encode: (type: ImageMime, quality: number) => Promise<Blob | null>): Promise<{ blob: Blob; mime: ImageMime } | null> {
  for (const mime of ['image/webp', 'image/jpeg'] as const) {
    for (const quality of QUALITIES) {
      const blob = await encode(mime, quality);
      if (!blob || blob.type !== mime) break;
      if (blob.size <= MAX_OUTPUT_BYTES) return { blob, mime };
    }
  }
  return null;
}

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(data: string): Uint8Array<ArrayBuffer> {
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** ไบต์ของรูปที่โหลดมาจากฐานข้อมูล · undefined = ไม่แสดง (ใช้ตัวอักษรแทน) เพราะผู้เรียก REST เองยัดค่าอะไรก็ได้ที่ผ่าน constraint */
export function storedImageBytes(image: { mime: ImageMime; data: string }): Uint8Array<ArrayBuffer> | undefined {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64(image.data);
  } catch {
    return undefined;
  }
  if (bytes.length > MAX_OUTPUT_BYTES || sniff(bytes) !== image.mime) return undefined;
  const size = readImageSize(bytes);
  if (!size || !(size.width > 0 && size.width <= OUTPUT_SIDE && size.height > 0 && size.height <= OUTPUT_SIDE)) return undefined;
  return bytes;
}
