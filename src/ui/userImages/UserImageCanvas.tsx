import { useEffect, useRef, useState, type ReactNode } from 'react';
import { storedImageBytes } from '../../app/userImage';
import type { UserImage } from '../../storage/userImages';

/** ขนาดพิกเซลของ canvas (คมพอสำหรับวงกลม 28–96px บนจอความละเอียดสูง) */
const BACKING = 192;

/**
 * แสดงรูปด้วย canvas (ไม่ใช้แท็กรูปภาพ จึงไม่ต้องเปิด img-src ใน CSP) · เป็นของตกแต่ง ชื่อที่อ่านได้อยู่ข้างๆ อยู่แล้ว
 * ยังโหลด/ไม่มีรูป/รูปเสีย = แสดง fallback (ตัวอักษรเดิม)
 */
export function UserImageCanvas({ image, fallback }: { image: UserImage | undefined; fallback: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState<UserImage | null>(null);

  useEffect(() => {
    let cancelled = false;
    const bytes = image && storedImageBytes(image);
    if (!image || !bytes) {
      setDrawn(null);
      return;
    }
    createImageBitmap(new Blob([bytes], { type: image.mime }))
      .then((bitmap) => {
        const ctx = ref.current?.getContext('2d');
        if (cancelled || !ctx) return bitmap.close();
        ctx.clearRect(0, 0, BACKING, BACKING);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, BACKING, BACKING);
        bitmap.close();
        setDrawn(image);
      })
      .catch(() => !cancelled && setDrawn(null));
    return () => {
      cancelled = true;
    };
  }, [image]);

  const ready = image !== undefined && drawn === image;
  return (
    <>
      {ready ? null : fallback}
      {image ? <canvas ref={ref} className="user-image" width={BACKING} height={BACKING} hidden={!ready} aria-hidden="true" /> : null}
    </>
  );
}
