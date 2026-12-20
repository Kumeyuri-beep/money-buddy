/**
 * พูดจด (R34): จากข้อความที่ได้ยินเป็นร่างฟอร์ม (ยังไม่บันทึก) · ฟังก์ชันล้วน
 *
 * 1) หาวลีตัวเลขที่พูดและแปลงเป็นสตางค์ (src/domain/money/spokenAmount.ts)
 * 2) แทนวลีนั้นด้วยจำนวนเงินเป็นตัวเลข แล้วส่งให้ parseQuickText (ตัวเดิมของ "เพิ่มด่วน") เดาประเภท/กระเป๋า/หมวด/วันที่
 * 3) อ่านยอดไม่ได้หรือกำกวม: ยอดว่าง (ผู้ใช้กรอกเอง) แต่ยังเติมส่วนอื่นให้ · ไม่เดายอด
 * ไม่เก็บและไม่เขียนข้อความที่ได้ยินลงที่ใด (R34.7)
 */

import { toBahtString } from '../domain/money/satang';
import { extractSpokenAmount } from '../domain/money/spokenAmount';
import { parseQuickText, type Missing, type QuickContext } from './quickText';
import type { EntryForm } from './entryForm';

export type VoiceAmountStatus = 'ok' | 'none' | 'blank';

export interface VoiceDraft {
  form: EntryForm;
  missing: Missing[];
  /** ok = ได้ยอดจากเสียง (ยังไม่ยืนยัน) · none = ไม่ได้ยินจำนวนเงิน · blank = ฟังตัวเลขไม่ชัด (กำกวม/อ่านไม่ได้/หลายชุด/เกินเพดาน) */
  amountStatus: VoiceAmountStatus;
}

export type VoiceResult = { ok: true; draft: VoiceDraft } | { ok: false; message: string };

export const VOICE_HINT_UNCLEAR = 'ฟังตัวเลขไม่ชัด พิมพ์จำนวนเงินเอง หรือพูดใหม่';
export const VOICE_HINT_NONE = 'ไม่ได้ยินจำนวนเงิน พิมพ์จำนวนเงินเอง หรือพูดใหม่';

/** ตัวเลขแทนที่ชั่วคราวเมื่อยอดว่าง เพื่อให้ตัวอ่านข้อความเดิมเดาส่วนอื่นได้ (ไม่ถูกส่งต่อ ยอดจะถูกล้างเป็นว่าง) */
const PLACEHOLDER = '1';

export function voiceToDraft(utterance: string, ctx: QuickContext): VoiceResult {
  const text = utterance.trim();
  if (text === '') return { ok: false, message: 'ไม่ได้ยินอะไร ลองพูดใหม่หรือพิมพ์เอง' };
  const ex = extractSpokenAmount(text);
  const { result, words, runs, usedRun } = ex;

  if (result.kind === 'ok' && usedRun) {
    const first = usedRun[0] ?? 0;
    const replaced = [...words.slice(0, first), toBahtString(result.satang), ...words.slice(first).filter((_, i) => !usedRun.includes(first + i))];
    const parsed = parseQuickText(replaced.join(' '), ctx);
    if (!parsed.ok) return { ok: false, message: parsed.message || 'อ่านไม่ออก ลองพูดใหม่หรือพิมพ์เอง' };
    return { ok: true, draft: { ...parsed.draft, amountStatus: 'ok' } };
  }

  // ไม่มีวลีตัวเลข: ให้ตัวอ่านข้อความเดิมลองก่อน (เช่น ตัวเลขอารบิกแบบพิเศษที่มันรู้จัก)
  if (result.kind === 'none') {
    const direct = parseQuickText(text, ctx);
    if (direct.ok) return { ok: true, draft: { ...direct.draft, amountStatus: 'ok' } };
  }

  // ยอดว่าง: ตัดวลีตัวเลขทุกชุดออก ใส่ตัวเลขแทนชั่วคราวชุดเดียว แล้วล้างยอด
  const drop = new Set(runs.flat());
  const firstDrop = drop.size > 0 ? Math.min(...drop) : words.length;
  const out: string[] = [];
  words.forEach((w, i) => {
    if (i === firstDrop) out.push(PLACEHOLDER);
    if (!drop.has(i)) out.push(w);
  });
  if (drop.size === 0) out.push(PLACEHOLDER);
  const parsed = parseQuickText(out.join(' '), ctx);
  if (!parsed.ok) return { ok: false, message: parsed.message || 'อ่านไม่ออก ลองพูดใหม่หรือพิมพ์เอง' };
  return {
    ok: true,
    draft: { form: { ...parsed.draft.form, amount: '' }, missing: parsed.draft.missing, amountStatus: result.kind === 'none' ? 'none' : 'blank' },
  };
}
