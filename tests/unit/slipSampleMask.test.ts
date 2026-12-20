import { describe, expect, it } from 'vitest';
import { maskSlipText } from '../../src/app/slipSampleMask';

/** ข้อมูลสมมติทั้งหมด (ชื่อ/เลขไม่ใช่ของจริง) */
describe('maskSlipText (เครื่องมือเก็บตัวอย่างสลิป)', () => {
  it('เลขทุกตัวถูกแทน แต่คงรูปแบบ (ยอด ตัวคั่น ความยาว)', () => {
    const out = maskSlipText('จำนวน 1,234.50 บาท');
    expect(out).not.toMatch(/1,234\.50/);
    expect(out).toMatch(/^จำนวน \d,\d{3}\.\d{2} บาท$/);
  });
  it('เลขอ้างอิง/บัญชีไม่หลงเหลือเลขเดิม', () => {
    const out = maskSlipText('เลขที่รายการ 015123456789012\nxxx-x-x4821-x');
    expect(out).not.toContain('015123456789012');
    expect(out).not.toContain('4821');
    expect(out.split('\n')[0]).toMatch(/^เลขที่รายการ \d{15}$/);
  });
  it('คงปีหลังชื่อเดือน และเวลารูปแบบเดิม', () => {
    const out = maskSlipText('20 พ.ย. 2569 14:35 น.');
    expect(out).toContain('พ.ย. 2569');
    expect(out).toMatch(/\d{2}:\d{2} น\./);
    expect(out).not.toContain('14:35');
  });
  it('ชื่อหลังคำนำหน้าถูกปิดทั้งหมด (แม้ตรงคำศัพท์)', () => {
    const out = maskSlipText('นาย สมชาย ใจดี\nน.ส. สมหญิง ธนาคาร');
    expect(out).not.toMatch(/สมชาย|ใจดี|สมหญิง/);
    expect(out.split('\n')[1]).toBe('น.ส. กกกกก กกกกกก');
  });
  it('ชื่อที่ไม่มีคำนำหน้า (ไทย/อังกฤษ) ถูกปิด · ป้ายและชื่อธนาคารคงไว้', () => {
    const out = maskSlipText('ไปยัง ร้านกาแฟตัวอย่าง\nKBANK Somchai\nTo: Somying');
    expect(out).not.toMatch(/กาแฟ|ตัวอย่าง|Somchai|Somying/);
    expect(out).toContain('ไปยัง');
    expect(out).toContain('KBANK');
    expect(out).toContain('To:');
    expect(out.split('\n')[1]).toBe('KBANK Xxxxxxx');
  });
  it('เลขท้ายบัญชีที่ขึ้นต้น 20/25 ติดตัวอักษรไม่หลุด (ปีคงไว้เฉพาะหลังชื่อเดือน)', () => {
    for (const l of ['xxx-x-x2045-x', 'acct x2569', 'ref: A2569B', 'No.2031', 'KBank 2024']) {
      expect(maskSlipText(l)).not.toMatch(/2045|2569|2031|2024/);
    }
  });
  it('ชื่อที่ตรงหรือมีคำศัพท์ซ่อนอยู่ไม่หลุด · หลังป้ายผู้รับ/ผู้โอนปิดทั้งบรรทัด', () => {
    expect(maskSlipText('วรรณาถึง')).toBe('กกกกกกก');
    expect(maskSlipText('ชำระศรี')).not.toContain('ชำระ');
    const a = maskSlipText('ผู้รับ สมศรี ออมสิน');
    expect(a).toBe('ผู้รับ กกกก กกกกก');
    expect(maskSlipText('To: May Plus')).toBe('To: Xxx Xxxx');
    expect(maskSlipText('นายสมชาย ออมสิน')).toBe('นาย' + 'กกกกก' + ' กกกกก');
    expect(maskSlipText('โอนเงินสำเร็จ')).toBe('โอนเงินสำเร็จ');
  });
  it('เลขต่างระบบและอักษรนอกไทย/อังกฤษถูกปิด', () => {
    const out = maskSlipText('１２３４ १२३४ 王');
    expect(out).not.toMatch(/１２３４|१२३४|王/);
  });
  it('ป้ายติดชื่อ/โคลอน และชื่อที่ตรงคำศัพท์หลังคำที่ไม่รู้จัก ไม่หลุด', () => {
    for (const l of ['ถึงสมชาย ออมสิน', 'ผู้รับ:สมชาย ออมสิน', 'สมศรี ออมสิน', 'Payee: Somchai Next', 'To:May Plus']) {
      expect(maskSlipText(l)).not.toMatch(/ออมสิน|Next|May|Plus|สมชาย|Somchai/);
    }
    expect(maskSlipText('\u00011234')).not.toContain('1234');
  });
  it('จำนวนบรรทัดคงเดิม และข้อความว่างไม่พัง', () => {
    expect(maskSlipText('')).toBe('');
    expect(maskSlipText('a\n\nb\r\nc').split('\n')).toHaveLength(4);
  });
});
