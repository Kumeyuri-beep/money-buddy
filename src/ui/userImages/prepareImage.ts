import { checkSourceImage, cropSquare, encodeWithin, MAX_IMAGE_FILE_BYTES, toBase64 } from '../../app/userImage';
import type { ImageMime } from '../../storage/userImages';

export type PreparedImage = { ok: true; mime: ImageMime; data: string } | { ok: false; message: string };

const UNREADABLE = 'เปิดรูปนี้ไม่ได้ ไฟล์อาจเสียหาย';

/**
 * ครอปกลางภาพเป็นจัตุรัส ย่อ แล้วเข้ารหัสใหม่ในเครื่อง · การวาดใหม่ผ่าน canvas ทำให้ข้อมูลที่ติดมากับรูป (EXIF/GPS/XMP) หายหมด
 * ไฟล์ต้นฉบับไม่ถูกส่งออกจากเครื่อง
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  // ไฟล์ใหญ่เกินเพดานไม่ต้องอ่านเข้าหน่วยความจำ
  const bytes = file.size > MAX_IMAGE_FILE_BYTES ? new Uint8Array() : new Uint8Array(await file.arrayBuffer());
  const check = checkSourceImage(file.size, bytes);
  if (!check.ok) return check;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return { ok: false, message: UNREADABLE };
  }
  try {
    const { sx, sy, side, out } = cropSquare(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, message: 'เบราว์เซอร์นี้ประมวลผลรูปไม่ได้' };
    const result = await encodeWithin((type, quality) => {
      ctx.clearRect(0, 0, out, out);
      if (type === 'image/jpeg') {
        // JPEG ไม่มีพื้นโปร่งใส ไม่เทพื้นก่อนจะกลายเป็นสีดำ
        ctx.fillStyle = 'white'; // สีของพิกเซลในไฟล์ ไม่ใช่สีของธีม
        ctx.fillRect(0, 0, out, out);
      }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);
      return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    });
    if (!result) return { ok: false, message: 'ย่อรูปนี้ให้เล็กพอไม่ได้ ลองรูปอื่น' };
    return { ok: true, mime: result.mime, data: toBase64(new Uint8Array(await result.blob.arrayBuffer())) };
  } finally {
    bitmap.close();
  }
}
