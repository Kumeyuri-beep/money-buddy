import { describe, expect, it } from 'vitest';
import { buildInitialLedger } from '../../src/app/setup';
import { voiceToDraft, VOICE_HINT_NONE } from '../../src/app/voiceText';

/** พูดจด (R34): จากประโยคที่ได้ยินเป็นร่างฟอร์ม · ข้อมูลสมมติ */
const { accounts } = buildInitialLedger([{ name: 'CashFlow', opening: '' }, { name: 'Mainframe', opening: '' }], '2026-11-01');
const ctx = { accounts, today: '2026-11-01' };
const draft = (t: string) => {
  const r = voiceToDraft(t, ctx);
  if (!r.ok) throw new Error(`ควรอ่านได้: ${t} -> ${r.message}`);
  return r.draft;
};

describe('voiceToDraft', () => {
  it('"กาแฟ หกสิบห้า" = รายจ่าย 65.00 หมวดอาหาร ยอดมาจากเสียง', () => {
    const d = draft('กาแฟ หกสิบห้า');
    expect(d.form).toMatchObject({ kind: 'expense', amount: '65.00', counterId: 'expense-food', memo: 'กาแฟ' });
    expect(d.amountStatus).toBe('ok');
  });
  it('มี "บาท" ต่อท้าย และตัวเลขกลางประโยค', () => {
    expect(draft('กาแฟ หกสิบห้า บาท').form.amount).toBe('65.00');
    expect(draft('ข้าวมันไก่ สองร้อยห้าสิบบาทห้าสิบสตางค์').form.amount).toBe('250.50');
    expect(draft('เมื่อวาน กาแฟ พันห้า').form).toMatchObject({ amount: '1,500.00', date: '2026-10-31' });
  });
  it('เงินเดือน = รายรับ', () => {
    expect(draft('เงินเดือน สองหมื่นสาม').form).toMatchObject({ kind: 'income', amount: '23,000.00' });
  });
  it('ตัวเลขอารบิกยังใช้ได้', () => {
    expect(draft('กาแฟ 65').form.amount).toBe('65.00');
  });
  it('กำกวม ("สองร้อยห้า") = ยอดว่าง แต่ยังเติมหมวด/ข้อความให้', () => {
    const d = draft('กาแฟ สองร้อยห้า');
    expect(d.form).toMatchObject({ amount: '', kind: 'expense', counterId: 'expense-food', memo: 'กาแฟ' });
    expect(d.amountStatus).toBe('blank');
  });
  it('ตัวเลขหลายชุด = ยอดว่าง', () => {
    expect(draft('กาแฟ หกสิบ ข้าว ห้าสิบ').amountStatus).toBe('blank');
    expect(draft('กาแฟ หกสิบ ข้าว ห้าสิบ').form.amount).toBe('');
  });
  it('เกินเพดาน = ยอดว่าง', () => {
    expect(draft('บ้าน ห้าสิบล้าน').form.amount).toBe('');
  });
  it('ไม่ได้ยินจำนวนเงินเลข = ยอดว่าง สถานะ none', () => {
    const d = draft('กาแฟ');
    expect(d.amountStatus).toBe('none');
    expect(d.form.amount).toBe('');
    expect(d.form.memo).toBe('กาแฟ');
    expect(VOICE_HINT_NONE).toContain('ไม่ได้ยิน');
  });
  it('ข้อความว่าง = อ่านไม่ได้', () => {
    expect(voiceToDraft('  ', ctx).ok).toBe(false);
  });
  it('ย้ายเงิน', () => {
    const d = draft('ย้ายเงิน ห้าร้อย ไป Mainframe');
    expect(d.form).toMatchObject({ kind: 'transfer', amount: '500.00' });
  });
});
