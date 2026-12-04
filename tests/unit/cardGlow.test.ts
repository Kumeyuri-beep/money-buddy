import { describe, expect, it } from 'vitest';
import { MAX_TILT_DEG, tiltFor } from '../../src/ui/useCardGlow';

/** home v2: เอียงการ์ดสูงสุด 4° · กลางการ์ดไม่เอียง · ค่านอกช่วงถูกจำกัด */
describe('tiltFor', () => {
  it('กลางการ์ด = 0 · มุมการ์ด = ±4°', () => {
    expect(MAX_TILT_DEG).toBe(4);
    expect(tiltFor(0.5, 0.5)).toEqual({ rx: 0, ry: 0 });
    expect(tiltFor(0, 0)).toEqual({ rx: 4, ry: -4 });
    expect(tiltFor(1, 1)).toEqual({ rx: -4, ry: 4 });
  });
  it('ไม่เกิน 4° แม้เมาส์อยู่นอกการ์ด · ค่าแปลก = ไม่เอียง', () => {
    expect(tiltFor(3, -2)).toEqual({ rx: 4, ry: 4 });
    expect(tiltFor(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({ rx: 0, ry: 0 });
  });
  it('ค่ากลางทาง: ปัด 2 ตำแหน่ง', () => {
    expect(tiltFor(0.75, 0.25)).toEqual({ rx: 2, ry: 2 });
    expect(tiltFor(0.6, 0.5)).toEqual({ rx: 0, ry: 0.8 });
  });
});
