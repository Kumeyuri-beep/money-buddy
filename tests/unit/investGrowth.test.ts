import { describe, expect, it } from 'vitest';
import { buildGrowthView, growthRangesOf, monthsInRange } from '../../src/app/investGrowth';
import type { MonthReturn } from '../../src/domain/invest/metrics';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';

/** ข้อมูลสมมติ ห้ามใช้ข้อมูลจริง */
const mk = (id: string, ticker: string): Asset => ({ id, name: `Stock ${ticker}`, kind: 'stock', accountId: `inv-${id}`, currency: 'USD', ticker, exchange: 'NASDAQ' });
let seq = 0;
const buy = (assetId: string, date = '2026-01-10'): TradeRecord =>
  ({ id: `b${++seq}`, assetId, kind: 'buy', date, createdAt: `${date}T03:00:00.000Z`, units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 }) as TradeRecord;
function data(prices: Record<string, number | null>): InvestmentData {
  const as = [mk('a', 'AAA'), mk('b', 'BBB'), mk('c', 'CCC')];
  return {
    assets: as,
    trades: as.map((a) => buy(a.id)),
    prices: Object.entries(prices).flatMap(([assetId, p]) => (p === null ? [] : [{ assetId, date: '2026-11-12', priceMicro: p }])),
    fxRates: [{ accountId: 'usd-cash', date: '2026-01-01', rateMicro: 35_000_000 }],
  };
}

describe('monthsInRange / growthRangesOf', () => {
  const months: MonthReturn[] = [
    { month: '2024-11', bps: 120 },
    { month: '2025-12', bps: -40 },
    { month: '2026-01', bps: null, na: 'missing' },
    { month: '2026-11', bps: 300 },
  ];
  it('12m = 12 เดือนปฏิทินล่าสุดรวมเดือนนี้ · เดือนที่ไม่มีหุ้น = ช่องว่าง (none) ไม่ใช่ 0', () => {
    const r = monthsInRange(months, '12m', '2026-11-13');
    expect(r.map((m) => m.month)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(r[0]).toEqual({ month: '2025-12', kind: 'ok', bps: -40 });
    expect(r[1]).toEqual({ month: '2026-01', kind: 'na', reason: 'missing' });
    expect(r[2]).toEqual({ month: '2026-02', kind: 'none' });
  });
  it('ปี = ม.ค.-ธ.ค. ของปีนั้น (ปีนี้ถึงเดือนนี้) · all = ตั้งแต่เดือนแรกที่มีข้อมูล', () => {
    expect(monthsInRange(months, '2026', '2026-11-13')).toHaveLength(11);
    expect(monthsInRange(months, '2025', '2026-11-13')).toHaveLength(12);
    const all = monthsInRange(months, 'all', '2026-11-13');
    expect(all[0]!.month).toBe('2024-11');
    expect(all.at(-1)!.month).toBe('2026-11');
    expect(all).toHaveLength(25);
  });
  it('วันสิ้นเดือน: 31 ต.ค. ช่วง 12m เริ่ม พ.ย. ปีก่อน · ข้ามปี: 31 ม.ค. เริ่ม ก.พ. ปีก่อน', () => {
    expect(monthsInRange(months, '12m', '2026-01-31')[0]!.month).toBe('2025-02');
    expect(monthsInRange(months, '12m', '2026-10-31')[0]!.month).toBe('2025-11');
  });
  it('ไม่มีข้อมูล = ว่าง · ปุ่มช่วง: all · 12m · ปีที่มีข้อมูล (ใหม่ก่อน)', () => {
    expect(monthsInRange([], 'all', '2026-11-13')).toEqual([]);
    expect(monthsInRange([], '12m', '2026-11-13')).toEqual([]);
    expect(growthRangesOf(months)).toEqual(['all', '12m', '2026', '2025', '2024']);
    expect(growthRangesOf([])).toEqual([]);
  });
});

describe('buildGrowthView: Holdings performance (all = กำไรที่ยังไม่ขาย R24.6)', () => {
  it('เรียงจากกำไรมากไปน้อย · % ตามสกุลที่แสดง', () => {
    const v = buildGrowthView(data({ a: 130_000_000, b: 90_000_000, c: 100_000_000 }), '2026-11-13', 'USD');
    expect(v.holdings.map((h) => [h.ticker, h.bps])).toEqual([['AAA', 3_000], ['CCC', 0], ['BBB', -1_000]]);
  });
  it('ไม่มีราคา = null อยู่ท้ายรายการ (ไม่ใช้ต้นทุนแทน)', () => {
    const v = buildGrowthView(data({ a: 130_000_000, b: 90_000_000, c: null }), '2026-11-13', 'USD');
    expect(v.holdings.at(-1)).toMatchObject({ ticker: 'CCC', bps: null });
  });
  it('มุมมอง THB รวมผลค่าเงิน (R24.6): ซื้อที่เรต 35 เรตล่าสุด 31.50 ราคาเท่าเดิม = -10.00%', () => {
    const d = { ...data({ a: 100_000_000, b: 100_000_000, c: 100_000_000 }), fxRates: [{ accountId: 'usd-cash', date: '2026-11-01', rateMicro: 31_500_000 }] };
    expect(buildGrowthView(d, '2026-11-13', 'THB').holdings.map((h) => h.bps)).toEqual([-1_000, -1_000, -1_000]);
    expect(buildGrowthView(d, '2026-11-13', 'USD').holdings.map((h) => h.bps)).toEqual([0, 0, 0]);
  });
  it('bps เท่ากัน เรียงตามชื่อย่อ · ขายหมดหายจากรายการแต่เดือนเก่ายังอยู่', () => {
    const d = data({ a: 100_000_000, b: 100_000_000, c: 100_000_000 });
    expect(buildGrowthView(d, '2026-11-13', 'USD').holdings.map((h) => h.ticker)).toEqual(['AAA', 'BBB', 'CCC']);
    const sell = { id: 's1', assetId: 'c', kind: 'sell', date: '2026-03-05', createdAt: '2026-03-05T03:00:00.000Z', units: '1000000000', priceMicro: 100_000_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 } as TradeRecord;
    const v = buildGrowthView({ ...d, trades: [...d.trades, sell] }, '2026-11-13', 'USD');
    expect(v.holdings.map((h) => h.ticker)).toEqual(['AAA', 'BBB']);
    expect(v.months[0]!.month).toBe('2026-01');
  });
  it('หุ้นที่คำนวณไม่ได้ (ขายเกินที่ถือ) แสดงเป็น null ไม่หายไป · ผลตอบแทนรายเดือนบอกว่าคำนวณไม่ได้ (ไม่ใช่ว่าง)', () => {
    const d = data({ a: 100_000_000, b: 100_000_000, c: 100_000_000 });
    const over = { id: 's2', assetId: 'c', kind: 'sell', date: '2026-03-05', createdAt: '2026-03-05T03:00:00.000Z', units: '2000000000', priceMicro: 100_000_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 } as TradeRecord;
    const v = buildGrowthView({ ...d, trades: [...d.trades, over] }, '2026-11-13', 'USD');
    expect(v.holdings.at(-1)).toMatchObject({ ticker: 'CCC', bps: null });
    expect(v.returnsFailed).toBe(true);
  });
  it('ไม่มีหุ้น = ว่าง ไม่ล้ม', () => {
    const v = buildGrowthView({ assets: [], trades: [], prices: [] }, '2026-11-13', 'THB');
    expect(v.holdings).toEqual([]);
    expect(v.months).toEqual([]);
    expect(v.returnsFailed).toBe(false);
  });
});
