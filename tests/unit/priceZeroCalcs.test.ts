import { describe, expect, it } from 'vitest';
import { computeDividendMetrics, computeIrr, computeMonthlyReturns, computeProfitSources } from '../../src/domain/invest/metrics';
import { wealthSummary } from '../../src/domain/invest/portfolioMoney';
import { buildReport } from '../../src/domain/invest/reportSeries';
import { computeMonthlyReturnsUsd, priceMicroAt } from '../../src/domain/invest/twr';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';

/**
 * ราคา 0 = ไม่มีราคา (R20.7) ในตัวคิดกำไรรายหุ้น (R24) · ความมั่งคั่งรวม · ผลตอบแทนรายเดือน/TWR (R25)
 * (เจ้าของสั่ง 3 ธ.ค. 2569: แสดง "—"/ติดธงไม่ครบเท่านั้น ห้ามนับเป็นมูลค่า 0 · ต้นทุน/ปันผล/กำไรที่ขายแล้วนับตามเดิม)
 * เดิมราคา 0 ไปโยน RangeError ที่ valueInSatang (ข้อความ "ผิดพลาด") แทน "ไม่มีราคา" · ข้อมูลสมมติ
 */
const mk = (id: string): Asset => ({ id, name: `Stock ${id.toUpperCase()}`, kind: 'stock', accountId: `inv-${id}`, currency: 'USD', ticker: id.toUpperCase(), exchange: 'NASDAQ' });
const buy = (id: string, date = '2026-09-03'): TradeRecord =>
  ({ id: `b${id}${date}`, assetId: id, kind: 'buy', date, createdAt: `${date}T03:00:00.000Z`, units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 }) as TradeRecord;
const TODAY = '2026-11-13';
const FX = [{ accountId: 'usd-cash', date: '2026-09-01', rateMicro: 35_000_000 }];
/** b: ราคาเดือน 9-10 ปกติ แล้วราคาล่าสุด (12 พ.ย.) เป็น 0 */
const DATA: InvestmentData = {
  assets: [mk('a'), mk('b')],
  trades: [buy('a'), buy('b')],
  prices: [
    { assetId: 'a', date: '2026-09-03', priceMicro: 100_000_000 },
    { assetId: 'b', date: '2026-09-03', priceMicro: 100_000_000 },
    { assetId: 'a', date: '2026-11-12', priceMicro: 110_000_000 },
    { assetId: 'b', date: '2026-11-12', priceMicro: 0 },
  ],
  fxRates: FX,
};
const NEG: InvestmentData = { ...DATA, prices: DATA.prices.map((p) => (p.priceMicro === 0 ? { ...p, priceMicro: -1 } : p)) };

describe('ราคา 0 ในตัวคิดอื่น = ไม่มีราคา', () => {
  it('priceMicroAt: ราคาล่าสุด 0/ติดลบ = null และไม่ย้อนไปใช้ราคาเก่า · ก่อนวันนั้นยังได้ราคาเดิม', () => {
    expect(priceMicroAt(DATA, 'b', TODAY)).toBeNull();
    expect(priceMicroAt(NEG, 'b', TODAY)).toBeNull();
    expect(priceMicroAt(DATA, 'b', '2026-11-11')).toBe(100_000_000);
  });

  it('กำไรรายแหล่ง (R24): ไม่โยน error · ไม่ครบ · missing บอกหุ้น b ว่าขาดราคา · ไม่มีตัวเลข', () => {
    for (const d of [DATA, NEG]) {
      const r = computeProfitSources(d, TODAY);
      expect(r.complete).toBe(false);
      expect(r.missing).toContainEqual({ kind: 'price', assetId: 'b' });
      expect([r.thb, r.usd, r.parts]).toEqual([null, null, null]);
    }
  });

  it('ความมั่งคั่งรวม: ไม่โยน error · ไม่ครบ · missing บอกหุ้น b · มูลค่าลงทุนนับเฉพาะ a (ไม่นับ b เป็น 0 แล้วบอกว่าครบ)', () => {
    for (const d of [DATA, NEG]) {
      const w = wealthSummary([], [], d, TODAY);
      expect(w.incomplete).toBe(true);
      expect(w.missing).toContainEqual(expect.objectContaining({ kind: 'price', assetId: 'b' }));
      expect(w.investmentThb).toBe(3_850_000); // a: 10 หุ้น × $110 × 35 บาท = 385,000 สตางค์ × 10
    }
  });

  it('ผลตอบแทนรายเดือนบาท (R25): เดือนที่ราคาล่าสุดเป็น 0 = null (ไม่ดิ่ง −100%) · ปีเป็น null · เดือนก่อนหน้ายังคิดได้', () => {
    const m = computeMonthlyReturns(DATA, TODAY);
    const nov = m.months.find((x) => x.month === '2026-11')!;
    expect(nov.bps).toBeNull();
    expect(m.months.find((x) => x.month === '2026-10')?.bps).toBe(0);
    expect(m.years['2026']).toBeNull();
  });

  it('TWR USD (R25): เดือนที่ราคาล่าสุดเป็น 0 = null na missing · ไม่ติดลบ', () => {
    for (const d of [DATA, NEG]) {
      const m = computeMonthlyReturnsUsd(d, TODAY);
      const nov = m.months.find((x) => x.month === '2026-11')!;
      expect(nov).toEqual({ month: '2026-11', bps: null, na: 'missing' });
      expect(m.years['2026']).toBeNull();
    }
  });

  it('รายงาน (มูลค่าตามช่วง R25.4): เดือน พ.ย. มูลค่าปลายงวด = null ติดธง price (ไม่ใช่ 0) · เดือน ต.ค. ยังมีมูลค่า · ทั้งสองสกุล', () => {
    for (const c of ['USD', 'THB'] as const) {
      const t = buildReport(DATA, TODAY, c, 'monthly', 'ytd');
      const nov = t.columns.find((x) => x.key === '2026-11')!;
      expect([nov.end, nov.missing]).toEqual([null, 'price']);
      expect(t.columns.find((x) => x.key === '2026-10')?.end).toBeGreaterThan(0);
      expect(t.missing).toContain('price');
    }
  });

  it('ผลตอบแทนรายเดือนบาท: ราคาติดลบให้ผลเหมือนราคา 0', () => {
    const m = computeMonthlyReturns(NEG, TODAY);
    expect(m.months.find((x) => x.month === '2026-11')?.bps).toBeNull();
    expect(m.years['2026']).toBeNull();
  });

  it('ราคา 0 อยู่ในอดีตแล้วมีราคาใหม่: ปัจจุบันคิดได้ · เดือนที่ราคาเป็น 0 และเดือนถัดไป (ฐานต้นเดือนไม่มีราคา) เป็น null ไม่พุ่งจากฐาน 0', () => {
    const d: InvestmentData = { ...DATA, prices: [...DATA.prices, { assetId: 'b', date: '2026-12-10', priceMicro: 120_000_000 }, { assetId: 'a', date: '2026-12-10', priceMicro: 110_000_000 }] };
    const asOf = '2026-12-15';
    expect(priceMicroAt(d, 'b', asOf)).toBe(120_000_000);
    expect(computeProfitSources(d, asOf).complete).toBe(true);
    expect(wealthSummary([], [], d, asOf).incomplete).toBe(false);
    for (const m of [computeMonthlyReturns(d, asOf), computeMonthlyReturnsUsd(d, asOf)]) {
      expect(m.months.find((x) => x.month === '2026-11')?.bps).toBeNull();
      expect(m.months.find((x) => x.month === '2026-12')?.bps).toBeNull();
    }
  });

  it('หุ้นที่ราคา 0 แต่ขายหมดแล้ว (หน่วย 0): ไม่ทำให้ไม่ครบ', () => {
    const sell = { id: 'sb', assetId: 'b', kind: 'sell', date: '2026-10-05', createdAt: '2026-10-05T03:00:00.000Z', units: '1000000000', priceMicro: 100_000_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 } as TradeRecord;
    const d: InvestmentData = { ...DATA, trades: [...DATA.trades, sell] };
    expect(computeProfitSources(d, TODAY).complete).toBe(true);
    expect(wealthSummary([], [], d, TODAY).incomplete).toBe(false);
    expect(computeMonthlyReturnsUsd(d, TODAY).months.find((x) => x.month === '2026-11')?.bps).not.toBeNull();
  });

  it('IRR และ Yield: ราคา 0 = คำนวณไม่ได้ (na / null) ไม่โยน error ไม่นับมูลค่าเป็น 0', () => {
    for (const d of [DATA, NEG]) {
      expect(computeIrr(d, TODAY)).toEqual({ kind: 'na', reason: 'missing' });
      expect(computeDividendMetrics(d, TODAY).yieldBps).toBeNull();
    }
  });
});
