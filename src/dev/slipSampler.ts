/**
 * เครื่องมือเก็บตัวอย่างสลิป (ใช้ในเครื่องเจ้าของผ่าน `npm run dev` แล้วเปิด /slip-sampler.html · ไม่ถูก build ขึ้นเว็บ)
 * รูป → readSlipImage (OCR 2 รอบเดิม) → maskSlipText → เขียน slip-NNN.txt ลงโฟลเดอร์ที่เลือก
 * ไม่เขียนข้อความดิบ ไม่เขียนชื่อไฟล์รูป ไม่ส่งอะไรออกเครื่อง
 */
import { readSlipImage } from '../ocr/readSlip';
import { maskSlipText } from '../app/slipSampleMask';

declare global {
  interface Window {
    showDirectoryPicker?: (opts?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pick = $<HTMLInputElement>('pick');
const outBtn = $<HTMLButtonElement>('out');
const outName = $('outName');
const run = $<HTMLButtonElement>('run');
const log = $('log');
let outDir: FileSystemDirectoryHandle | undefined;

const say = (t: string) => {
  log.textContent = t;
};
const refresh = () => {
  run.disabled = !(pick.files && pick.files.length > 0 && outDir);
};
pick.addEventListener('change', refresh);

if (!window.showDirectoryPicker) {
  outBtn.disabled = true;
  say('เบราว์เซอร์นี้เลือกโฟลเดอร์ปลายทางไม่ได้ ใช้ Chrome หรือ Edge บนคอม');
}
outBtn.addEventListener('click', async () => {
  try {
    outDir = await window.showDirectoryPicker!({ mode: 'readwrite' });
    outName.textContent = ` ✓ ${outDir.name}`;
  } catch {
    // ผู้ใช้ยกเลิก
  }
  refresh();
});

run.addEventListener('click', async () => {
  const files = [...(pick.files ?? [])].filter((f) => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name));
  if (!outDir || files.length === 0) return;
  run.disabled = true;
  let ok = 0;
  let fail = 0;
  for (let i = 0; i < files.length; i += 1) {
    const n = String(i + 1).padStart(3, '0');
    say(`กำลังอ่านใบที่ ${i + 1}/${files.length} … (สำเร็จ ${ok} · อ่านไม่ได้ ${fail})`);
    try {
      const rounds = await readSlipImage(files[i]!);
      const body = rounds.map((t, k) => `=== รอบ ${k === 0 ? 'A' : 'B'} ===\n${maskSlipText(t)}`).join('\n\n');
      const h = await outDir.getFileHandle(`slip-${n}.txt`, { create: true });
      const w = await h.createWritable();
      await w.write(body + '\n');
      await w.close();
      ok += 1;
    } catch {
      fail += 1; // ไม่บันทึกข้อความผิดพลาดที่อาจมีรายละเอียด
    }
  }
  say(`เสร็จ: บันทึก ${ok} ไฟล์ · อ่านไม่ได้ ${fail} ใบ\nเปิดไฟล์ .txt ดูก่อนส่ง ถ้ายังเห็นชื่อหรือเลขจริง ให้แก้เป็นข้อมูลปลอมเองหรือบอกผม`);
  run.disabled = false;
});
