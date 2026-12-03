import { describe, expect, it } from 'vitest';
import { buildDiversification } from '../../src/app/investDiversification';
import { buildUsPortfolio } from '../../src/app/usPortfolio';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';

/** ข้อมูลสมมติ: ซื้อ 10 หุ้นเท่ากันทุกตัว (ต้นทุนเท่ากัน) ราคาต่างกัน อัตรา 35.00 · ห้ามใช้ข้อมูลจริง */
const mk = (id: string, ticker: string, extra: Partial<Asset> = {}): Asset => ({ id, name: `Stock ${ticker}`, kind: 'stock', accountId: `inv-${id}`, currency: 'USD', ticker, exchange: 'NASDAQ', ...extra });
let seq = 0;
const buy = (assetId: string, fxRateMicro: number | null = 35_000_000): TradeRecord =>
  ({ id: `b${++seq}`, assetId, kind: 'buy', date: '2026-11-03', createdAt: '2026-11-03T03:00:00.000Z', units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 0, withholding: 0, memo: '', ...(fxRateMicro === null ? {} : { fxRateMicro }) }) as TradeRecord;
function data(prices: Record<string, number | null>, assets?: Asset[], trades?: TradeRecord[]): InvestmentData {
  const as = assets ?? [mk('a', 'AAA', { sector: 'Information Technology' }), mk('b', 'BBB', { sector: 'Health Care', exchange: 'NYSE' }), mk('c', 'CCC', { kind: 'fund', exchange: 'OTHER' })];
  return {
    assets: as,
    trades: trades ?? as.map((a) => buy(a.id)),
    prices: Object.entries(prices).flatMap(([assetId, p]) => (p === null ? [] : [{ assetId, date: '2026-11-12', priceMicro: p }])),
    fxRates: [{ accountId: 'usd-cash', date: '2026-11-12', rateMicro: 35_000_000 }],
  };
}
const build = (d: InvestmentData, currency: 'THB' | 'USD', basis: 'value' | 'cost') => buildDiversification(buildUsPortfolio([], [], d, '2026-11-13'), d.assets, currency, basis);

describe('buildDiversification', () => {
  const d = data({ a: 200_000_000, b: 100_000_000, c: 50_000_000 });
  it('All holdings ตามมูลค่า: สัดส่วนรวม 10,000 เท่ากับการ์ด Portfolio ของแดชบอร์ด · ยอดเป็นสกุลที่แสดง', () => {
    const v = build(d, 'USD', 'value');
    expect(v.complete).toBe(true);
    expect(v.holdings.map((h) => [h.ticker, h.bps])).toEqual([['AAA', 5_714], ['BBB', 2_857], ['CCC', 1_429]]);
    expect(v.holdings.map((h) => h.amount)).toEqual([200_000, 100_000, 50_000]);
    expect(v.total).toBe(350_000);
  });
  it('Buy in (ต้นทุน): ต้นทุนเท่ากันทุกตัว = สัดส่วนเท่ากัน (แจกเศษรวม 10,000)', () => {
    const v = build(d, 'THB', 'cost');
    expect(v.holdings.reduce((n, h) => n + (h.bps ?? 0), 0)).toBe(10_000);
    expect(new Set(v.holdings.map((h) => h.amount)).size).toBe(1);
  });
  it('กลุ่ม: Sector ที่ไม่ได้ใส่ = Not set · ประเภท · สกุล · ภูมิภาค/ประเทศจากตลาด (OTHER = Unknown)', () => {
    const v = build(d, 'USD', 'value');
    expect(v.groups.sector.map((s) => [s.label, s.bps])).toEqual([['Information Technology', 5_714], ['Health Care', 2_857], ['Not set', 1_429]]);
    expect(v.groups.class.map((s) => [s.label, s.bps])).toEqual([['Stocks', 8_571], ['Funds', 1_429]]);
    expect(v.groups.currency.map((s) => [s.label, s.bps])).toEqual([['US Dollar (USD)', 10_000]]);
    expect(v.groups.country.map((s) => [s.label, s.bps])).toEqual([['United States', 8_571], ['Unknown', 1_429]]);
    expect(v.groups.region.map((s) => [s.label, s.bps])).toEqual([['North America', 8_571], ['Unknown', 1_429]]);
    expect(v.groups.class[0]!.amount).toBe(300_000);
    expect(v.groups.class[0]!.tickers).toEqual(['AAA', 'BBB']);
  });
  it('ไม่มีราคาของหุ้นที่ถือตัวใด: มูลค่าไม่ครบ สัดส่วนเป็น null ทั้งหมด (ห้ามใช้ต้นทุนแทน) · Buy in ยังคำนวณได้', () => {
    const missing = data({ a: 200_000_000, b: 100_000_000, c: null });
    const v = build(missing, 'USD', 'value');
    expect(v.complete).toBe(false);
    expect(v.holdings.every((h) => h.bps === null)).toBe(true);
    expect(v.groups.sector.every((s) => s.bps === null)).toBe(true);
    expect(v.total).toBeNull();
    expect(build(missing, 'USD', 'cost').complete).toBe(true);
  });
  it('รายการไม่มีเรต: ทั้งสองแบบไม่ครบ', () => {
    const as = [mk('a', 'AAA'), mk('b', 'BBB')];
    const noRate = data({ a: 100_000_000, b: 100_000_000 }, as, [buy('a'), buy('b', null)]);
    expect(build(noRate, 'THB', 'value').complete).toBe(false);
    expect(build(noRate, 'THB', 'cost').complete).toBe(false);
  });
  it('ราคา 0 (ระบบถือว่าราคาไม่ถูกต้อง แถวนั้นคำนวณไม่ได้) = ไม่ครบ ไม่ล้ม ไม่แบ่งสัดส่วนจากที่เหลือ', () => {
    expect(build(data({ a: 0, b: 0, c: 0 }), 'USD', 'value').complete).toBe(false);
    const someZero = build(data({ a: 200_000_000, b: 100_000_000, c: 0 }), 'USD', 'value');
    expect(someZero.complete).toBe(false);
    expect(someZero.holdings.every((h) => h.bps === null)).toBe(true);
  });
  it('ขายหมดแล้ว: ไม่อยู่ในรายการ และไม่ทำให้ไม่ครบ', () => {
    const as = [mk('a', 'AAA'), mk('b', 'BBB')];
    const sell = { id: 's1', assetId: 'b', kind: 'sell', date: '2026-11-05', createdAt: '2026-11-05T03:00:00.000Z', units: '1000000000', priceMicro: 100_000_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 } as TradeRecord;
    const v = build(data({ a: 100_000_000, b: 100_000_000 }, as, [buy('a'), buy('b'), sell]), 'USD', 'value');
    expect(v.complete).toBe(true);
    expect(v.holdings.map((h) => h.ticker)).toEqual(['AAA']);
  });
  it('คำนวณหุ้นตัวหนึ่งไม่ได้ (ขายเกินที่ถือ) = ไม่ครบ ไม่แบ่งสัดส่วนจากที่เหลือเงียบๆ', () => {
    const as = [mk('a', 'AAA'), mk('b', 'BBB')];
    const oversell = { id: 's2', assetId: 'b', kind: 'sell', date: '2026-11-05', createdAt: '2026-11-05T03:00:00.000Z', units: '2000000000', priceMicro: 100_000_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 } as TradeRecord;
    const v = build(data({ a: 100_000_000, b: 100_000_000 }, as, [buy('a'), buy('b'), oversell]), 'USD', 'value');
    expect(v.complete).toBe(false);
  });
  it('Buy in มุมมอง USD ใช้เซนต์ต้นทาง (R26): ซื้อ $ เท่ากันที่เรตต่างกัน = สัดส่วนเท่ากัน · มุมมอง ฿ ต่างกันตามเรตวันซื้อ', () => {
    const as = [mk('a', 'AAA'), mk('b', 'BBB')];
    const d2 = data({ a: 100_000_000, b: 100_000_000 }, as, [buy('a', 30_000_000), buy('b', 40_000_000)]);
    expect(build(d2, 'USD', 'cost').holdings.map((h) => h.bps)).toEqual([5_000, 5_000]);
    expect(build(d2, 'THB', 'cost').holdings.map((h) => h.bps)).toEqual([5_714, 4_286]);
  });
  it('ไม่มีเรตล่าสุดแต่มีราคา: มุมมอง USD คำนวณได้ (ไม่ต้องใช้เรต) · มุมมอง ฿ ไม่ครบ', () => {
    const d2 = { ...data({ a: 100_000_000, b: 100_000_000, c: 100_000_000 }), fxRates: [] };
    expect(build(d2, 'USD', 'value').complete).toBe(true);
    expect(build(d2, 'THB', 'value').complete).toBe(false);
  });
  it('ทุกกลุ่มรวมได้ 10,000 พอดี · ยอดมุมมอง ฿ = ผลบวกยอดแถว', () => {
    const v = build(d, 'THB', 'value');
    for (const g of Object.values(v.groups)) expect(g.reduce((n, sl) => n + (sl.bps ?? 0), 0)).toBe(10_000);
    expect(v.total).toBe(v.holdings.reduce((n, h) => n + (h.amount ?? 0), 0));
  });
  it('hasSector: มีหุ้นที่ถืออย่างน้อยหนึ่งตัวใส่ sector (ใช้เลือกแท็บเริ่มต้น) · sector ว่าง/ช่องว่าง = ไม่มี', () => {
    expect(build(d, 'USD', 'value').hasSector).toBe(true);
    const none = data({ a: 100_000_000, b: 100_000_000 }, [mk('a', 'AAA'), mk('b', 'BBB', { sector: '  ' })]);
    expect(build(none, 'USD', 'value').hasSector).toBe(false);
  });
  it('ไม่มีหุ้นที่ถือ: ว่าง ไม่ล้ม', () => {
    const v = build({ assets: [], trades: [], prices: [] }, 'USD', 'value');
    expect(v.holdings).toEqual([]);
    expect(v.groups.sector).toEqual([]);
  });
});
