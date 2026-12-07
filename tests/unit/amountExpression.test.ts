import { describe, expect, it } from 'vitest';
import { AmountExpressionError, evaluateAmount, previewAmount } from '../../src/domain/money/amountExpression';
import { parseBahtToSatang } from '../../src/domain/money/satang';

const message = (text: string) => {
  try {
    evaluateAmount(text);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};
const UNREADABLE = 'อ่านสูตรไม่ได้ ตรวจตัวเลข เครื่องหมาย และวงเล็บ';

describe('R32 ตัวอย่างในข้อเสนอ', () => {
  it.each([
    ['120+35', 15_500],
    ['120+35=', 15_500],
    ['1,234.50-34.50', 120_000],
    ['3×45.25', 13_575],
    ['100÷3', 3_333],
    ['200÷3', 6_667],
    ['0.01÷2', 1],
    ['100÷3×3', 10_000],
    ['1.005+1.005', 201],
    ['(1,000+250)×2÷4', 62_500],
    ['50-80+100', 7_000],
    ['2+3×4', 1_400],
    ['-20+50', 3_000],
    ['0.01÷3', 0],
    ['10-20', -1_000],
    ['90,071,992,547,409.91+0', Number.MAX_SAFE_INTEGER],
  ])('%s', (text, expected) => {
    expect(evaluateAmount(text)).toBe(expected);
  });

  it.each([
    ['5÷(2-2)', 'หารด้วยศูนย์ไม่ได้'],
    ['90,071,992,547,409.91+0.01', 'จำนวนเงินใหญ่เกินไป'],
    ['12+', UNREADABLE],
    ['(12+3', UNREADABLE],
    ['12+3)', UNREADABLE],
    ['2(3)', UNREADABLE],
    ['1,00+5', UNREADABLE],
    ['5×-2', UNREADABLE],
    ['--5', UNREADABLE],
    ['12 34+1', UNREADABLE],
    ['120=+35', UNREADABLE],
    ['120+35==', UNREADABLE],
    ['10%+1', UNREADABLE],
    ['1.2.3+1', UNREADABLE],
    ['=1+1', UNREADABLE],
  ])('ผิด: %s', (text, expected) => {
    expect(message(text)).toBe(expected);
  });

  it('เครื่องหมายแบบพิมพ์จากแป้นคอม · ช่องว่างและ ฿ ข้ามได้', () => {
    expect(evaluateAmount(' ฿120 + 3 * 5 - 10 / 2 ')).toBe(13_000);
    expect(evaluateAmount('2x3X4−1')).toBe(2_300);
    expect(evaluateAmount('(-5)+10 =')).toBe(500);
  });
  it('ผลติดลบครึ่งสตางค์ปัดออกจากศูนย์', () => {
    expect(evaluateAmount('0-0.01÷2')).toBe(-1);
  });
  it('ยาว 100 ตัวอักษรผ่าน · 101 ยาวเกิน', () => {
    const hundred = `10${'+1'.repeat(49)}`;
    expect(hundred).toHaveLength(100);
    expect(evaluateAmount(hundred)).toBe(5_900);
    expect(message(`${hundred} `)).toBe('สูตรยาวเกินไป');
  });
  it('วงเล็บ 10 ชั้นผ่าน · 11 ชั้นไม่ผ่าน', () => {
    expect(evaluateAmount(`${'('.repeat(10)}1+1${')'.repeat(10)}`)).toBe(200);
    expect(message(`${'('.repeat(11)}1+1${')'.repeat(11)}`)).toBe(UNREADABLE);
  });
  it('ข้อผิดพลาดของสูตรเป็น AmountExpressionError', () => {
    expect(() => evaluateAmount('1÷0')).toThrow(AmountExpressionError);
  });
});

describe('R32.3 ตัวเลขเดี่ยว', () => {
  it.each(['65', '65.5', '1,234.50', '-65', '+65', '฿65', '1.005', '.5', '5.', '0', ' 65 ', '- 65', '90,071,992,547,409.91'])('%s ได้เท่าตัวอ่านเดิม', (text) => {
    expect(evaluateAmount(text)).toBe(parseBahtToSatang(text));
  });
  it('"=" ท้ายตัวเลขเดี่ยวถูกข้าม', () => {
    expect(evaluateAmount('120=')).toBe(12_000);
  });
  it.each(['12 34', '1 000', '12฿34', '', '=', '120==', 'abc', '1.2.3'])('"%s" อ่านไม่ได้', (text) => {
    expect(() => evaluateAmount(text)).toThrow(SyntaxError);
  });
  it('ใหญ่เกิน = RangeError เหมือนเดิม', () => {
    expect(() => evaluateAmount('999999999999999999')).toThrow(RangeError);
  });
});

describe('R32.6 ตัวอย่างผลระหว่างพิมพ์', () => {
  it('แสดงเมื่อมีเครื่องหมายและคิดได้มากกว่า 0', () => {
    expect(previewAmount('120+35')).toBe(15_500);
    expect(previewAmount('(65)')).toBe(6_500);
  });
  it.each(['65', '120=', '12+', '1÷0', '10-20', '5-5', '', 'abc'])('"%s" ไม่แสดง', (text) => {
    expect(previewAmount(text)).toBeNull();
  });
});
