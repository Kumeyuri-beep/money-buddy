import { useRef, useState, type Ref } from 'react';
import type { ImageMime } from '../../storage/userImages';
import { prepareImage } from './prepareImage';

interface Props {
  label: string;
  /** ชื่อที่โปรแกรมอ่านจอได้ยิน (บอกว่าเป็นรูปของอะไร) */
  ariaLabel: string;
  busy?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  onPicked: (image: { mime: ImageMime; data: string }) => void;
  onProblem: (message: string) => void;
  /** กำลังเตรียมรูป: ผู้เรียกต้องกันไม่ให้กดบันทึกระหว่างนี้ */
  onWorking?: (working: boolean) => void;
}

/** ปุ่มเลือกไฟล์รูป: ย่อ/ครอปในเครื่องแล้วส่งผลให้ผู้เรียก (ยังไม่บันทึก) */
export function ImageFileButton({ label, ariaLabel, busy, buttonRef, onPicked, onProblem, onWorking }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const pick = async (file: File) => {
    setWorking(true);
    onWorking?.(true);
    onProblem('');
    const result = await prepareImage(file).catch(() => ({ ok: false as const, message: 'ประมวลผลรูปไม่สำเร็จ ลองอีกครั้ง' }));
    setWorking(false);
    onWorking?.(false);
    if (result.ok) onPicked({ mime: result.mime, data: result.data });
    else onProblem(result.message);
  };
  const off = busy || working;
  return (
    <>
      <button ref={buttonRef} type="button" className="btn" aria-label={working ? 'กำลังเตรียมรูป…' : ariaLabel} aria-disabled={off || undefined} onClick={() => { if (!off) input.current?.click(); }}>
        {working ? 'กำลังเตรียมรูป…' : label}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // เลือกไฟล์เดิมซ้ำได้
          if (file) void pick(file);
        }}
      />
    </>
  );
}
