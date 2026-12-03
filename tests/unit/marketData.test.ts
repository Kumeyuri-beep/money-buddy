/**
 * R30 ราคาและอัตราอัตโนมัติ (B1 ส่วนคำนวณล้วน) · ตัวอย่างมือ R30.9 และ R30.10 ทุกค่า (ข้อมูลสมมติ)
 */
import { describe, expect, it } from 'vitest';
import {
  dailyChangeBps,
  isAcceptableMarketDate,
  latestDailyMove,
  moveValueChange,
  normalizeSymbol,
  parseMarketMicro,
  resolveFxRate,
  resolvePrice,
  splitFlagMessage,
  detectSplitFlag,
  type MarketPrice,
  type SplitDismissal,
} from '../../src/domain/invest/marketData';
import { valueInSatang } from '../../src/domain/invest/units';
import { centsToSatangSigned } from '../../src/domain/invest/displayCurrency';
import { latestUsablePrice } from '../../src/domain/invest/latestPrice';
import { latestFxRate } from '../../src/domain/invest/fxRate';
import type { AssetPrice, FxRateRecord, TradeRecord } from '../../src/domain/invest/types';

const auto = (symbol: string, date: string, closeMicro: number, splitFactorMicro: number | null = null): MarketPrice => ({ symbol, date, closeMicro, splitFactorMicro });
const entered = (assetId: string, date: string, priceMicro: number): AssetPrice => ({ assetId, date, priceMicro });
const trade = (date: string, over: Partial<TradeRecord> = {}): TradeRecord => ({
  id: `t-${date}`,
  assetId: 'a1',
  kind: 'buy',
  date,
  createdAt: `${date}T03:00:00.000Z`,
  units: '1000000000',
  amount: 100_000,
  fee: 0,
  withholding: 0,
  memo: '',
  ...over,
});
const TEN = 1_000_000_000n; // 10 หุ้น (10^8)

describe('R30.4 parseMarketMicro: แปลงจากข้อความโดยตรง ไม่ผ่าน float', () => {
  it('ตัวอย่าง (ก)', () => {
    expect(parseMarketMicro('150.25')).toBe(150_250_000);
    expect(parseMarketMicro('32.1234')).toBe(32_123_400);
    expect(parseMarketMicro('32.2')).toBe(32_200_000);
    expect(parseMarketMicro('123.4567')).toBe(123_456_700);
    expect(parseMarketMicro('32.1234567')).toBe(32_123_457);
  });
  it('ทศนิยม 0, 1, 6, 7 ตำแหน่ง และปัดครึ่งขึ้นครั้งเดียว', () => {
    expect(parseMarketMicro('150')).toBe(150_000_000);
    expect(parseMarketMicro('150.5')).toBe(150_500_000);
    expect(parseMarketMicro('150.123456')).toBe(150_123_456);
    expect(parseMarketMicro('150.1234564')).toBe(150_123_456);
    expect(parseMarketMicro('150.1234565')).toBe(150_123_457);
    expect(parseMarketMicro('0.0000005')).toBe(1);
  });
  it('ค่า 0/ติดลบ/ว่าง/ไม่ใช่ตัวเลข/ปัดแล้วเป็น 0/เกิน 2^53−1 = ไม่บันทึก (null)', () => {
    for (const bad of ['0', '0.0', '-1.5', '', ' ', 'abc', 'NaN', '1e5', '1,000', '+1', '.5', '5.', '0.0000004', '9007199254.740992']) {
      expect(parseMarketMicro(bad)).toBeNull();
    }
    expect(parseMarketMicro('9007199254.740991')).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('R30.4 วันที่: ผิดรูปแบบหรืออนาคตไม่บันทึก', () => {
  it('รับเฉพาะวันที่จริง ≤ วันนี้', () => {
    expect(isAcceptableMarketDate('2026-12-04', '2026-12-04')).toBe(true);
    expect(isAcceptableMarketDate('2026-12-05', '2026-12-04')).toBe(false);
    expect(isAcceptableMarketDate('2026-02-30', '2026-12-04')).toBe(false);
    expect(isAcceptableMarketDate('2026-2-3', '2026-12-04')).toBe(false);
    expect(isAcceptableMarketDate('', '2026-12-04')).toBe(false);
    expect(isAcceptableMarketDate('2024-02-29', '2026-12-04')).toBe(true);
  });
});

describe('normalizeSymbol (แผน 2.4 ข้อ 4)', () => {
  it('trim ตัวใหญ่ . เป็น -', () => {
    expect(normalizeSymbol(' aapl ')).toBe('AAPL');
    expect(normalizeSymbol('BRK.B')).toBe('BRK-B');
  });
  it('ไม่ผ่านรูปแบบ = null', () => {
    for (const bad of [undefined, '', '1ABC', 'TOOLONGSYMBOL', 'A B', 'A/B', '__proto__']) expect(normalizeSymbol(bad)).toBeNull();
  });
});

describe('R30.6 resolvePrice: รวมราคากรอกเองกับราคาอัตโนมัติ', () => {
  const autoRows = [auto('AAA', '2026-12-23', 148_000_000), auto('AAA', '2026-12-24', 150_250_000)];
  const base = { assetId: 'a1', symbol: 'AAA', allowed: true };

  it('(ข) ณ อา. 27 ธ.ค. ราคาล่าสุด = แถว 24 ธ.ค. (25 ธ.ค. ตลาดหยุด) อัตรา = 25 ธ.ค. → 150,250 เซนต์ → 4,838,050 สตางค์', () => {
    const p = resolvePrice({ ...base, entered: [], auto: autoRows, asOf: '2026-12-27' });
    expect(p).toEqual({ date: '2026-12-24', priceMicro: 150_250_000, source: 'auto' });
    const fx = resolveFxRate({ entered: [], auto: [{ date: '2026-12-24', rateMicro: 32_100_000 }, { date: '2026-12-25', rateMicro: 32_200_000 }], asOf: '2026-12-27', allowed: true });
    expect(fx).toEqual({ date: '2026-12-25', rateMicro: 32_200_000, source: 'auto' });
    const cents = valueInSatang(TEN, p!.priceMicro);
    expect(cents).toBe(150_250);
    expect(centsToSatangSigned(cents, fx!.rateMicro)).toBe(4_838_050);
    expect(p!.date).not.toBe(fx!.date); // วันที่ไม่ตรงกัน หน้าจอต้องแสดงทั้งสองวันที่
  });

  it('(ค) 3.5 หุ้น × 123.4567 → 43,210 เซนต์ → 1,391,362 สตางค์', () => {
    const p = resolvePrice({ ...base, entered: [], auto: [auto('AAA', '2026-12-24', 123_456_700)], asOf: '2026-12-24' });
    const cents = valueInSatang(350_000_000n, p!.priceMicro);
    expect(cents).toBe(43_210);
    expect(centsToSatangSigned(cents, 32_200_000)).toBe(1_391_362);
  });

  it('(จ) ราคากรอกวันเดียวกันชนะ (151.00 → $1,510.00)', () => {
    const p = resolvePrice({ ...base, entered: [entered('a1', '2026-12-24', 151_000_000)], auto: autoRows, asOf: '2026-12-27' });
    expect(p).toEqual({ date: '2026-12-24', priceMicro: 151_000_000, source: 'entered' });
    expect(valueInSatang(TEN, p!.priceMicro)).toBe(151_000);
  });

  it('(จ) ราคากรอกวันเก่ากว่าแพ้ราคาอัตโนมัติวันใหม่กว่า → 150.25 (Auto)', () => {
    const p = resolvePrice({ ...base, entered: [entered('a1', '2026-12-20', 140_000_000)], auto: autoRows, asOf: '2026-12-27' });
    expect(p).toEqual({ date: '2026-12-24', priceMicro: 150_250_000, source: 'auto' });
  });

  it('(จ) แถววันที่ล่าสุดใช้ไม่ได้ (≤ 0) = ไม่มีราคา ไม่ย้อนไปใช้แถวก่อนหน้า', () => {
    expect(resolvePrice({ ...base, entered: [entered('a1', '2026-12-24', 0)], auto: autoRows, asOf: '2026-12-27' })).toBeNull();
    expect(resolvePrice({ ...base, entered: [], auto: [auto('AAA', '2026-12-23', 148_000_000), auto('AAA', '2026-12-24', -1)], asOf: '2026-12-27' })).toBeNull();
  });

  it('(ฉ) ผู้ใช้นอกรายชื่อ R30.8 ไม่เคยกรอกราคา = ไม่มีราคา', () => {
    expect(resolvePrice({ ...base, allowed: false, entered: [], auto: autoRows, asOf: '2026-12-27' })).toBeNull();
  });

  it('R30.8 ผู้ใช้นอกรายชื่อได้ค่าเท่าเดิม (เทียบ latestUsablePrice ทุกกรณี)', () => {
    const cases: AssetPrice[][] = [[], [entered('a1', '2026-12-20', 140_000_000)], [entered('a1', '2026-12-20', 140_000_000), entered('a1', '2026-12-26', 0)], [entered('a1', '2026-12-30', 160_000_000)]];
    for (const e of cases) {
      const r = resolvePrice({ ...base, allowed: false, entered: e, auto: autoRows, asOf: '2026-12-27' });
      const old = latestUsablePrice(e, 'a1', '2026-12-27');
      expect(r === null ? null : { date: r.date, priceMicro: r.priceMicro }).toEqual(old);
    }
  });

  it('ไม่มีแถว ≤ T เลย = null · ราคาวันอนาคตไม่ถูกใช้ · symbol อื่นไม่ปน · symbol null ใช้แค่ราคากรอก', () => {
    expect(resolvePrice({ ...base, entered: [], auto: autoRows, asOf: '2026-12-22' })).toBeNull();
    expect(resolvePrice({ ...base, entered: [], auto: [auto('BBB', '2026-12-24', 1_000_000)], asOf: '2026-12-27' })).toBeNull();
    expect(resolvePrice({ ...base, symbol: null, entered: [entered('a1', '2026-12-20', 140_000_000)], auto: autoRows, asOf: '2026-12-27' })).toEqual({ date: '2026-12-20', priceMicro: 140_000_000, source: 'entered' });
    expect(resolvePrice({ ...base, entered: [entered('a2', '2026-12-26', 1)], auto: [], asOf: '2026-12-27' })).toBeNull();
  });

  it('วันหยุดสหรัฐที่ไทยไม่หยุด และกลับกัน: ราคากับอัตราหาแยกกันอิสระ', () => {
    // 26 พ.ย. 2569 Thanksgiving สหรัฐหยุด ไทยไม่หยุด · 7 ธ.ค. 2569 (วันหยุดชดเชยวันพ่อ) ไทยหยุด สหรัฐไม่หยุด
    const prices = [auto('AAA', '2026-11-25', 100_000_000), auto('AAA', '2026-12-07', 110_000_000)];
    const rates = [{ date: '2026-11-26', rateMicro: 33_000_000 }, { date: '2026-12-04', rateMicro: 32_900_000 }];
    expect(resolvePrice({ ...base, entered: [], auto: prices, asOf: '2026-11-26' })?.date).toBe('2026-11-25');
    expect(resolveFxRate({ entered: [], auto: rates, asOf: '2026-11-26', allowed: true })?.date).toBe('2026-11-26');
    expect(resolvePrice({ ...base, entered: [], auto: prices, asOf: '2026-12-07' })?.date).toBe('2026-12-07');
    expect(resolveFxRate({ entered: [], auto: rates, asOf: '2026-12-07', allowed: true })?.date).toBe('2026-12-04');
  });

  it('ข้ามเปลี่ยนเวลาฤดูร้อนสหรัฐ (8 มี.ค. / 1 พ.ย. 2569) วันที่ของราคาไม่เลื่อน', () => {
    const rows = [auto('AAA', '2026-03-06', 1_000_000), auto('AAA', '2026-03-09', 2_000_000), auto('AAA', '2026-10-30', 3_000_000), auto('AAA', '2026-11-02', 4_000_000)];
    expect(resolvePrice({ ...base, entered: [], auto: rows, asOf: '2026-03-09' })?.priceMicro).toBe(2_000_000);
    expect(resolvePrice({ ...base, entered: [], auto: rows, asOf: '2026-03-08' })?.priceMicro).toBe(1_000_000);
    expect(resolvePrice({ ...base, entered: [], auto: rows, asOf: '2026-11-02' })?.priceMicro).toBe(4_000_000);
    expect(resolvePrice({ ...base, entered: [], auto: rows, asOf: '2026-11-01' })?.priceMicro).toBe(3_000_000);
  });
});

describe('R30.6 resolveFxRate', () => {
  const rec = (date: string, rateMicro: number, accountId = 'u1'): FxRateRecord => ({ accountId, date, rateMicro });
  it('วันเดียวกัน ค่าที่ผู้ใช้กรอกชนะ · กรอกวันเก่ากว่าแพ้อัตโนมัติวันใหม่กว่า', () => {
    expect(resolveFxRate({ entered: [rec('2026-12-25', 33_000_000)], auto: [{ date: '2026-12-25', rateMicro: 32_200_000 }], asOf: '2026-12-27', allowed: true })).toEqual({ date: '2026-12-25', rateMicro: 33_000_000, source: 'entered' });
    expect(resolveFxRate({ entered: [rec('2026-12-20', 33_000_000)], auto: [{ date: '2026-12-25', rateMicro: 32_200_000 }], asOf: '2026-12-27', allowed: true })?.source).toBe('auto');
  });
  it('ค่าที่เลือกใช้ไม่ได้ = null ไม่ย้อน · นอกรายชื่อ = เท่าเดิม · ไม่มี = null', () => {
    expect(resolveFxRate({ entered: [], auto: [{ date: '2026-12-24', rateMicro: 32_000_000 }, { date: '2026-12-25', rateMicro: 0 }], asOf: '2026-12-27', allowed: true })).toBeNull();
    expect(resolveFxRate({ entered: [rec('2026-12-20', 33_000_000)], auto: [{ date: '2026-12-25', rateMicro: 32_200_000 }], asOf: '2026-12-27', allowed: false })).toEqual({ date: '2026-12-20', rateMicro: 33_000_000, source: 'entered' });
    expect(resolveFxRate({ entered: [], auto: [{ date: '2026-12-25', rateMicro: 32_200_000 }], asOf: '2026-12-27', allowed: false })).toBeNull();
    expect(resolveFxRate({ entered: [], auto: [], asOf: '2026-12-27', allowed: true })).toBeNull();
  });
  it('R30.8 อัตรา: ผู้ใช้นอกรายชื่อได้ค่าเท่า latestFxRate เดิมทุกกรณี · ค่าไม่ใช่จำนวนเต็มใช้ไม่ได้', () => {
    const autoRates = [{ date: '2026-12-25', rateMicro: 32_200_000 }, { date: '2026-12-26', rateMicro: 32_300_000 }];
    const cases: FxRateRecord[][] = [[], [rec('2026-12-20', 33_000_000)], [rec('2026-12-26', 33_100_000, 'u1'), rec('2026-12-26', 33_200_000, 'u2')], [rec('2026-12-30', 34_000_000)]];
    for (const e of cases) {
      const r = resolveFxRate({ entered: e, auto: autoRates, asOf: '2026-12-27', allowed: false });
      const old = latestFxRate(e, '2026-12-27');
      expect(r === null ? null : { date: r.date, rateMicro: r.rateMicro }).toEqual(old);
    }
    expect(resolveFxRate({ entered: [], auto: [{ date: '2026-12-25', rateMicro: 1.5 }], asOf: '2026-12-27', allowed: true })).toBeNull();
  });
});

describe('R30.7 การเปลี่ยนแปลงรายวัน', () => {
  it('(ง) 148.00 → 150.25 = 152 bps · มูลค่า 10 หุ้น +2,250 เซนต์', () => {
    expect(dailyChangeBps(150_250_000, 148_000_000)).toBe(152);
    const m = latestDailyMove([auto('AAA', '2026-12-23', 148_000_000), auto('AAA', '2026-12-24', 150_250_000)], 'AAA', '2026-12-25', true);
    expect(m).toEqual({ date: '2026-12-24', prevDate: '2026-12-23', closeMicro: 150_250_000, prevCloseMicro: 148_000_000, bps: 152 });
    expect(moveValueChange(TEN, m!.closeMicro, m!.prevCloseMicro)).toBe(2_250);
  });
  it('(ง) 25 ธ.ค. ไม่มีแถว: แสดงของวันตลาดล่าสุด 24 ธ.ค.', () => {
    expect(latestDailyMove([auto('AAA', '2026-12-23', 148_000_000), auto('AAA', '2026-12-24', 150_250_000)], 'AAA', '2026-12-25', true)?.date).toBe('2026-12-24');
  });
  it('ปัดครึ่งออกจากศูนย์ทั้งขึ้นและลง', () => {
    expect(dailyChangeBps(121_500_000, 1_200_000_000)).toBe(-8_988); // −8,987.5
    expect(dailyChangeBps(100_005_000, 100_000_000)).toBe(1); // 0.5 → 1
    expect(dailyChangeBps(99_995_000, 100_000_000)).toBe(-1); // −0.5 → −1
    expect(dailyChangeBps(100_000_000, 100_000_000)).toBe(0);
  });
  it('R30.8 ผู้ใช้นอกรายชื่อ = ไม่แสดง movers', () => {
    expect(latestDailyMove([auto('AAA', '2026-12-23', 148_000_000), auto('AAA', '2026-12-24', 150_250_000)], 'AAA', '2026-12-25', false)).toBeNull();
  });
  it('ผลเกินช่วงจำนวนเต็มปลอดภัย = null', () => {
    expect(dailyChangeBps(Number.MAX_SAFE_INTEGER, 1)).toBeNull();
  });
  it('ไม่มี 2 แถว หรือแถวใดใช้ไม่ได้ = null', () => {
    expect(dailyChangeBps(1, 0)).toBeNull();
    expect(dailyChangeBps(0, 1)).toBeNull();
    expect(latestDailyMove([auto('AAA', '2026-12-24', 150_250_000)], 'AAA', '2026-12-25', true)).toBeNull();
    expect(latestDailyMove([auto('AAA', '2026-12-23', -1), auto('AAA', '2026-12-24', 150_250_000)], 'AAA', '2026-12-25', true)).toBeNull();
    expect(latestDailyMove([], 'AAA', '2026-12-25', true)).toBeNull();
  });
  it('มูลค่าปัดต่อวันแล้วลบ (ไม่ปัดผลต่าง) · ยอด 0 หน่วย = 0', () => {
    // 1 หน่วยย่อย (10^-8 หุ้น): 0.000001 กับ 0.0000014 เซนต์ ปัดเป็น 0 ทั้งคู่
    expect(moveValueChange(1n, 100_000_000, 140_000_000)).toBe(0);
    // 3 หน่วยย่อยที่ $166.666... ต่อวัน: ปัดแยกวัน
    expect(moveValueChange(300_000_000n, 166_666_667, 166_666_666)).toBe(valueInSatang(300_000_000n, 166_666_667) - valueInSatang(300_000_000n, 166_666_666));
    expect(moveValueChange(0n, 150_250_000, 148_000_000)).toBe(0);
  });
});

describe('R30.10 ธงแตกหุ้น', () => {
  const zRows = [auto('Z', '2026-06-09', 1_200_000_000, 1_000_000), auto('Z', '2026-06-10', 121_500_000, 10_000_000)];
  const zBase = { symbol: 'Z', units: TEN, entered: [] as AssetPrice[], auto: zRows, today: '2026-06-15', allowed: true, dismissals: [] as SplitDismissal[] };

  it('(ก) Z: ติดธงแตกหุ้น 10 มิ.ย. · ข้อความ · มูลค่า 9 มิ.ย. ใช้ได้ · ≥ 10 มิ.ย. ไม่มีราคา · movers ไม่แสดง', () => {
    const flag = detectSplitFlag({ ...zBase, trades: [trade('2026-06-03')] });
    expect(flag).toEqual({ kind: 'split', symbol: 'Z', date: '2026-06-10', bps: null, refCloseMicro: null, flaggedCloseMicro: 121_500_000 });
    expect(splitFlagMessage(flag!)).toBe('Z: อาจมีการแตกหุ้นวันที่ 10 มิ.ย. 2569 — บันทึก Corporate action');
    const p9 = resolvePrice({ assetId: 'a1', symbol: 'Z', entered: [], auto: zRows, asOf: '2026-06-09', allowed: true, flag });
    expect(valueInSatang(TEN, p9!.priceMicro)).toBe(1_200_000);
    expect(resolvePrice({ assetId: 'a1', symbol: 'Z', entered: [], auto: zRows, asOf: '2026-06-10', allowed: true, flag })).toBeNull();
    expect(resolvePrice({ assetId: 'a1', symbol: 'Z', entered: [], auto: zRows, asOf: '2026-06-12', allowed: true, flag })).toBeNull();
    expect(latestDailyMove(zRows, 'Z', '2026-06-15', true)?.bps).toBe(-8_988); // ไม่มีธงจะได้ −8,988
    expect(latestDailyMove(zRows, 'Z', '2026-06-15', true, flag)).toBeNull();
  });
  it('(ก) ราคากรอกเองหลังวันแตกไม่ทำให้มีราคาและไม่ทำให้ธงหาย', () => {
    const e = [entered('a1', '2026-06-11', 121_000_000)];
    const flag = detectSplitFlag({ ...zBase, entered: e, trades: [trade('2026-06-03')] });
    expect(flag?.date).toBe('2026-06-10');
    expect(resolvePrice({ assetId: 'a1', symbol: 'Z', entered: e, auto: zRows, asOf: '2026-06-12', allowed: true, flag })).toBeNull();
  });
  it('(ก) บันทึกรายการวันที่ 10 มิ.ย. แล้วธงหาย · รายการล่าสุด 12 มิ.ย. ไม่ติดธง · แตกวันเดียวกับรายการ = ไม่ติด', () => {
    expect(detectSplitFlag({ ...zBase, trades: [trade('2026-06-03'), trade('2026-06-10', { kind: 'dividend', units: undefined })] })).toBeNull();
    expect(detectSplitFlag({ ...zBase, trades: [trade('2026-06-03'), trade('2026-06-12')] })).toBeNull();
  });
  it('หน่วย 0 / ผู้ใช้นอกรายชื่อ = ไม่ติด · วันแตกในอนาคต = ไม่ติด', () => {
    expect(detectSplitFlag({ ...zBase, units: 0n, trades: [trade('2026-06-03')] })).toBeNull();
    expect(detectSplitFlag({ ...zBase, allowed: false, trades: [trade('2026-06-03')] })).toBeNull();
    expect(detectSplitFlag({ ...zBase, today: '2026-06-09', trades: [trade('2026-06-03')] })).toBeNull();
  });
  it('รวมหุ้น (split 0.1) และ split แบบเศษ (1.5) = ติด · split 1.0 ไม่ติดแม้ราคาร่วงแรง', () => {
    expect(detectSplitFlag({ ...zBase, auto: [auto('Z', '2026-06-10', 1_000_000_000, 100_000)], trades: [trade('2026-06-03')] })?.kind).toBe('split');
    expect(detectSplitFlag({ ...zBase, auto: [auto('Z', '2026-06-10', 80_000_000, 1_500_000)], trades: [trade('2026-06-03')] })?.kind).toBe('split');
    expect(detectSplitFlag({ ...zBase, auto: [auto('Z', '2026-06-09', 100_000_000, 1_000_000), auto('Z', '2026-06-10', 10_000_000, 1_000_000)], trades: [trade('2026-06-03')] })).toBeNull();
  });
  it('กด "ไม่ใช่" ไม่ทำให้ธงแตกหุ้นจากข้อมูล split หาย', () => {
    const d: SplitDismissal = { symbol: 'Z', splitDate: '2026-06-10', refCloseMicro: 1_200_000_000, flaggedCloseMicro: 121_500_000 };
    expect(detectSplitFlag({ ...zBase, dismissals: [d], trades: [trade('2026-06-03')] })?.kind).toBe('split');
  });
});

describe('R30.10 ธงสงสัยแตกหุ้น (แหล่งไม่มีข้อมูล split)', () => {
  const wRows = [auto('W', '2026-07-02', 300_000_000), auto('W', '2026-07-06', 101_000_000)];
  const wBuy = trade('2026-07-01', { priceMicro: 295_000_000, units: '2000000000' });
  const wBase = { symbol: 'W', units: 2_000_000_000n, entered: [] as AssetPrice[], auto: wRows, today: '2026-07-08', allowed: true, dismissals: [] as SplitDismissal[], trades: [wBuy] };
  const wDismiss: SplitDismissal = { symbol: 'W', splitDate: '2026-07-06', refCloseMicro: 300_000_000, flaggedCloseMicro: 101_000_000 };

  it('(ข) W: 300.00 → 101.00 = −6,633 bps ติดธงสงสัย 6 ก.ค. · ข้อความ · ไม่มีราคาตั้งแต่ 6 ก.ค.', () => {
    const flag = detectSplitFlag(wBase);
    expect(flag).toEqual({ kind: 'suspected', symbol: 'W', date: '2026-07-06', bps: -6_633, refCloseMicro: 300_000_000, flaggedCloseMicro: 101_000_000 });
    expect(splitFlagMessage(flag!)).toBe('W: ราคาเปลี่ยน −66.33% ในวันเดียว (6 ก.ค. 2569) อาจมีการแตกหุ้น — บันทึก Corporate action หรือยืนยันว่าไม่ใช่');
    expect(resolvePrice({ assetId: 'a1', symbol: 'W', entered: [], auto: wRows, asOf: '2026-07-06', allowed: true, flag })).toBeNull();
    expect(resolvePrice({ assetId: 'a1', symbol: 'W', entered: [], auto: wRows, asOf: '2026-07-03', allowed: true, flag })?.priceMicro).toBe(300_000_000);
  });
  it('(ข) V: 300.00 → 240.00 = −2,000 bps ไม่ติด', () => {
    expect(detectSplitFlag({ ...wBase, auto: [auto('W', '2026-07-02', 300_000_000), auto('W', '2026-07-06', 240_000_000)] })).toBeNull();
  });
  it('(ข) ขอบเกณฑ์ −2,500 ติด / −2,499 ไม่ติด / +5,000 ติด / +4,999 ไม่ติด', () => {
    const at = (close: number) => detectSplitFlag({ ...wBase, trades: [trade('2026-07-01', { priceMicro: 100_000_000 })], auto: [auto('W', '2026-07-02', close)] });
    expect(at(75_000_000)?.bps).toBe(-2_500);
    expect(at(75_010_000)).toBeNull();
    expect(at(150_000_000)?.bps).toBe(5_000);
    expect(at(149_990_000)).toBeNull();
  });
  it('(ข) กด "ไม่ใช่" ของ W 6 ก.ค. แล้วใช้ 101.00 ได้ · วันอื่นเกินเกณฑ์อีก ติดธงใหม่ได้', () => {
    expect(detectSplitFlag({ ...wBase, dismissals: [wDismiss] })).toBeNull();
    expect(resolvePrice({ assetId: 'a1', symbol: 'W', entered: [], auto: wRows, asOf: '2026-07-07', allowed: true, flag: null })?.priceMicro).toBe(101_000_000);
    const again = detectSplitFlag({ ...wBase, dismissals: [wDismiss], auto: [...wRows, auto('W', '2026-07-07', 40_000_000)] });
    expect(again).toMatchObject({ kind: 'suspected', date: '2026-07-07', refCloseMicro: 101_000_000, bps: -6_040 });
  });
  it('กด "ไม่ใช่" แล้วราคาอ้างอิงหรือราคาวันแตกเปลี่ยนภายหลัง = ธงกลับมา', () => {
    // ผู้ใช้กรอกราคา 5 ก.ค. 290.00 → ราคาอ้างอิงเปลี่ยนจาก 300 เป็น 290
    expect(detectSplitFlag({ ...wBase, dismissals: [wDismiss], entered: [entered('a1', '2026-07-05', 290_000_000)] })).toMatchObject({ date: '2026-07-06', refCloseMicro: 290_000_000 });
    // ราคาวันแตกถูกแก้เป็น 100.00
    expect(detectSplitFlag({ ...wBase, dismissals: [wDismiss], auto: [auto('W', '2026-07-02', 300_000_000), auto('W', '2026-07-06', 100_000_000)] })).toMatchObject({ date: '2026-07-06', flaggedCloseMicro: 100_000_000 });
    // กด "ไม่ใช่" ของหุ้นอื่นไม่มีผล
    expect(detectSplitFlag({ ...wBase, dismissals: [{ ...wDismiss, symbol: 'X' }] })?.date).toBe('2026-07-06');
  });
  it('ราคาอ้างอิง: ราคาที่ผู้ใช้กรอก / ราคารายการ / ราคาอัตโนมัติ · วันเดียวกันใช้ราคารายการ', () => {
    // กรอกเอง 5 ก.ค. 101.50 ใหม่กว่า auto 2 ก.ค. → อ้างอิง 101.50 → ไม่ติด
    expect(detectSplitFlag({ ...wBase, entered: [entered('a1', '2026-07-05', 101_500_000)] })).toBeNull();
    // ราคารายการ (ไม่มีแถวก่อนวัน D อื่น) → อ้างอิง 295.00
    expect(detectSplitFlag({ ...wBase, auto: [auto('W', '2026-07-06', 101_000_000)] })).toMatchObject({ refCloseMicro: 295_000_000, bps: -6_576 });
    // วันเดียวกัน: ราคารายการ 100.00 ชนะราคากรอก 300.00
    expect(detectSplitFlag({ ...wBase, trades: [trade('2026-07-01', { priceMicro: 100_000_000 })], entered: [entered('a1', '2026-07-01', 300_000_000)], auto: [auto('W', '2026-07-06', 101_000_000)] })).toBeNull();
  });
  it('ไม่มีราคาอ้างอิงเลย = ไม่ติด (ไม่เดา)', () => {
    expect(detectSplitFlag({ ...wBase, trades: [trade('2026-07-01')], auto: [auto('W', '2026-07-06', 101_000_000)] })).toBeNull();
  });
  it('ราคาอ้างอิงที่ใช้ไม่ได้ (≤ 0) ไม่นับเป็นอ้างอิง = ไม่ติด', () => {
    expect(detectSplitFlag({ ...wBase, trades: [trade('2026-07-01')], entered: [entered('a1', '2026-07-03', 0)], auto: [auto('W', '2026-07-06', 101_000_000)] })).toBeNull();
    // แถวล่าสุดก่อน D เป็นราคากรอก 0 → ไม่ย้อนไปใช้ auto 2 ก.ค. 300.00 (R30.6)
    expect(detectSplitFlag({ ...wBase, trades: [trade('2026-07-01')], entered: [entered('a1', '2026-07-05', 0)] })).toBeNull();
    // แถว R30.6 ล่าสุดก่อน D ใช้ไม่ได้ → เหลือราคารายการ 295.00 เป็นอ้างอิง (ราคารายการเป็นแหล่งแยกตาม R30.10)
    expect(detectSplitFlag({ ...wBase, auto: [auto('W', '2026-07-06', 101_000_000)], entered: [entered('a1', '2026-07-05', 0)] })).toMatchObject({ refCloseMicro: 295_000_000, bps: -6_576 });
  });
  it('ธงสงสัย: บันทึกรายการ ≥ วันแตกแล้วธงหาย · ราคากรอกเอง ≥ วันแตกไม่ทำให้ธงหาย', () => {
    expect(detectSplitFlag({ ...wBase, trades: [wBuy, trade('2026-07-06', { kind: 'dividend', units: undefined })] })).toBeNull();
    expect(detectSplitFlag({ ...wBase, trades: [wBuy, trade('2026-07-07', { kind: 'dividend', units: undefined })] })).toBeNull();
    expect(detectSplitFlag({ ...wBase, entered: [entered('a1', '2026-07-06', 101_000_000), entered('a1', '2026-07-07', 102_000_000)] })?.date).toBe('2026-07-06');
  });
  it('รวมหุ้นแบบไม่มีข้อมูล split: ราคาขึ้น ≥ 50% = ติด', () => {
    expect(detectSplitFlag({ ...wBase, auto: [auto('W', '2026-07-02', 300_000_000), auto('W', '2026-07-06', 3_000_000_000)] })).toMatchObject({ kind: 'suspected', bps: 90_000 });
    expect(splitFlagMessage({ kind: 'suspected', symbol: 'W', date: '2026-07-06', bps: 90_000, refCloseMicro: 1, flaggedCloseMicro: 1 })).toContain('+900.00%');
  });
});
