/**
 * คิดเลขในช่องจำนวนเงิน (กฎ R32) เป็นการรับข้อมูลเข้า (R2)
 * คิดด้วยเศษส่วน BigInt ไม่ปัดระหว่างทาง ปัดครั้งเดียวที่ผลสุดท้าย (R8) ห้ามใช้ eval หรือทศนิยมลอยตัว
 */
import { roundHalfUpBig } from './round';
import { parseBahtToSatang, satang, type Satang } from './satang';

export class AmountExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AmountExpressionError';
  }
}

const MAX_LENGTH = 100;
const MAX_DEPTH = 10;
const OPERATOR = /[+\-−×*xX÷/()]/;
/** ตัวเลขตัวเดียวที่มีเครื่องหมายนำหน้าได้ = ไม่ใช่สูตร (R32.3) */
const SINGLE = /^[\s฿]*[+-]?[\s฿]*[\d.,]*[\s฿]*$/;
const SEPARATED_NUMBERS = /[\d.,][\s฿]+[\d.,]/;
const NUMBER = /^(\d{1,3}(?:,\d{3})+(?!\d)|\d+)?(?:\.(\d*))?/;

/** เศษส่วนของจำนวนบาท */
type Fraction = { n: bigint; d: bigint };

const unreadable = () => new AmountExpressionError('อ่านสูตรไม่ได้ ตรวจตัวเลข เครื่องหมาย และวงเล็บ');

function calculate(source: string): Satang {
  let pos = 0;
  const peek = (): string => {
    while (/[\s฿]/.test(source[pos] ?? '')) pos++;
    return source[pos] ?? '';
  };

  const primary = (depth: number): Fraction => {
    if (peek() === '(') {
      if (depth >= MAX_DEPTH) throw unreadable();
      pos++;
      const value = sum(depth + 1);
      if (peek() !== ')') throw unreadable();
      pos++;
      return value;
    }
    const match = NUMBER.exec(source.slice(pos));
    const whole = match?.[1];
    const frac = match?.[2] ?? '';
    if (!match || (whole === undefined && frac === '')) throw unreadable();
    pos += match[0].length;
    return { n: BigInt((whole ?? '').replace(/,/g, '') + frac), d: 10n ** BigInt(frac.length) };
  };

  // เครื่องหมายนำหน้าได้เฉพาะต้นสูตรหรือหลัง "(" ซึ่งคือตัวแรกของ sum เท่านั้น
  const product = (depth: number, leading: boolean): Fraction => {
    const sign = leading ? peek() : '';
    const signed = sign === '+' || sign === '-' || sign === '−';
    if (signed) pos++;
    let value = primary(depth);
    if (signed && sign !== '+') value = { n: -value.n, d: value.d };
    for (;;) {
      const op = peek();
      if (op === '×' || op === '*' || op === 'x' || op === 'X') {
        pos++;
        const next = primary(depth);
        value = { n: value.n * next.n, d: value.d * next.d };
      } else if (op === '÷' || op === '/') {
        pos++;
        const next = primary(depth);
        if (next.n === 0n) throw new AmountExpressionError('หารด้วยศูนย์ไม่ได้');
        value = { n: value.n * next.d, d: value.d * next.n };
      } else return value;
    }
  };

  const sum = (depth: number): Fraction => {
    let value = product(depth, true);
    for (;;) {
      const op = peek();
      if (op !== '+' && op !== '-' && op !== '−') return value;
      pos++;
      const next = product(depth, false);
      const n = op === '+' ? next.n : -next.n;
      value = { n: value.n * next.d + n * value.d, d: value.d * next.d };
    }
  };

  const result = sum(0);
  if (peek() !== '') throw unreadable();
  const total = roundHalfUpBig(result.n * 100n, result.d);
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (total > max || total < -max) throw new AmountExpressionError('จำนวนเงินใหญ่เกินไป');
  return satang(Number(total));
}

/** "=" ท้ายสูตร 1 ตัวถูกข้าม (R32.2) ตัวอื่นเหลือไว้ให้อ่านไม่ได้ */
const dropTrailingEquals = (text: string): string => text.trim().replace(/=$/, '');

const isFormula = (body: string): boolean => OPERATOR.test(body) && !SINGLE.test(body);

/**
 * อ่านช่องจำนวนเงินที่รับสูตรได้ คืนสตางค์ (ติดลบหรือ 0 ได้ ผู้เรียกเป็นคนปฏิเสธ)
 * ตัวเลขเดี่ยว: โยน SyntaxError/RangeError แบบ parseBahtToSatang · สูตร: โยน AmountExpressionError พร้อมข้อความ R32.5
 */
export function evaluateAmount(text: string): Satang {
  const body = dropTrailingEquals(text);
  if (!isFormula(body)) {
    if (SEPARATED_NUMBERS.test(body)) throw new SyntaxError(`อ่านจำนวนเงินไม่ได้: "${text}"`);
    return parseBahtToSatang(body);
  }
  if (text.length > MAX_LENGTH) throw new AmountExpressionError('สูตรยาวเกินไป');
  return calculate(body);
}

/** ข้อความมีเครื่องหมายคิดเลขหรือวงเล็บ (R32.6) */
export const hasAmountOperator = (text: string): boolean => OPERATOR.test(text);

/** ผลที่แสดง "= ฿X" ระหว่างพิมพ์ (R32.6) · null = ไม่แสดง */
export function previewAmount(text: string): Satang | null {
  if (!hasAmountOperator(text)) return null;
  try {
    const value = evaluateAmount(text);
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}
