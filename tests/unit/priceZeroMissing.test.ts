import { describe, expect, it } from 'vitest';
import { buildDiversification } from '../../src/app/investDiversification';
import { buildHoldingRows } from '../../src/app/investPortfolioView';
import { buildUsPortfolio } from '../../src/app/usPortfolio';
import { buildHoldingsView } from '../../src/domain/invest/holdingsView';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';
import { buildAnalysisModel } from '../../src/ui/invest/analysis/analysisModel';

/**
 * ราคา 0 = ไม่มีราคา (R20.7 · เจ้าของสั่ง 3 ธ.ค. 2569 ให้เป็น "—" ทุกที่ บอกว่าหุ้นตัวไหนขาดราคา และติดธงไม่ครบ)
 * เดิมราคา 0 ทำให้แถวกลายเป็น "คำนวณผิดพลาด / ตัวเลขใหญ่เกินช่วง" และหน้า Holdings แสดงหน่วยเป็น 0 · ข้อมูลสมมติ
 */
const mk = (id: string): Asset => ({ id, name: `Stock ${id.toUpperCase()}`, kind: 'stock', accountId: `inv-${id}`, currency: 'USD', ticker: id.toUpperCase(), exchange: 'NASDAQ' });
const buy = (id: string): TradeRecord =>
  ({ id: `b${id}`, assetId: id, kind: 'buy', date: '2026-11-03', createdAt: '2026-11-03T03:00:00.000Z', units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 }) as TradeRecord;
const TODAY = '2026-11-13';
const DATA: InvestmentData = {
  assets: [mk('a'), mk('b')],
  trades: [buy('a'), buy('b')],
  prices: [
    { assetId: 'a', date: '2026-11-12', priceMicro: 100_000_000 },
    { assetId: 'b', date: '2026-11-01', priceMicro: 90_000_000 }, // ราคาเก่าก่อนหน้า: ห้ามย้อนไปใช้ (ราคาล่าสุดคือ 0)
    { assetId: 'b', date: '2026-11-12', priceMicro: 0 },
  ],
  fxRates: [{ accountId: 'usd-cash', date: '2026-11-12', rateMicro: 35_000_000 }],
};

describe('ราคา 0 = ไม่มีราคา', () => {
  it('usPortfolio: แถวไม่ผิดพลาด หน่วยยังอยู่ ราคา/มูลค่าเป็น null พอร์ตไม่ครบ', () => {
    const us = buildUsPortfolio([], [], DATA, TODAY);
    const b = us.rows.find((r) => r.assetId === 'b')!;
    expect(b.error).toBeUndefined();
    expect(b.units).toBe(1_000_000_000n);
    expect([b.price, b.valueUsd, b.valueThb, b.unrealizedThb]).toEqual([null, null, null, null]);
    expect(us.totals.complete).toBe(false);
  });
  it('หน้า Holdings (และ CSV): หน่วยยังอยู่ missing = price (ไม่ใช่ error) · สัดส่วน "—" ทุกแถว', () => {
    for (const c of ['THB', 'USD'] as const) {
      const v = buildHoldingsView(DATA, TODAY, c);
      const b = v.rows.find((r) => r.assetId === 'b')!;
      expect(b.units).toBe(1_000_000_000n);
      expect(b.missing).toBe('price');
      expect([b.value, b.pricePerShare]).toEqual([null, null]);
      expect(v.rows.every((r) => r.weightBps === null)).toBe(true);
    }
  });
  it('แดชบอร์ด · Diversification · Common: "—" ทุกแถว · Diversification บอกเหตุผล missing และรู้ว่าหุ้นตัวไหนขาดราคา', () => {
    const us = buildUsPortfolio([], [], DATA, TODAY);
    for (const c of ['THB', 'USD'] as const) {
      expect(buildHoldingRows(us, c).every((r) => r.bps === null)).toBe(true);
      const div = buildDiversification(us, DATA.assets, c, 'value');
      expect(div.complete).toBe(false);
      expect(div.incompleteReason).toBe('missing');
      expect(div.holdings.find((h) => h.assetId === 'b')?.amount).toBeNull();
      expect(buildAnalysisModel([], [], DATA, TODAY, c).rows.every((r) => r.shareBps === null)).toBe(true);
    }
  });
  it('ราคาติดลบ (ข้อมูลเก่า/นำเข้า) = ไม่มีราคาเหมือนราคา 0', () => {
    const d = { ...DATA, prices: DATA.prices.map((p) => (p.priceMicro === 0 ? { ...p, priceMicro: -1 } : p)) };
    const b = buildUsPortfolio([], [], d, TODAY).rows.find((r) => r.assetId === 'b')!;
    expect([b.error, b.price]).toEqual([undefined, null]);
    expect(buildHoldingsView(d, TODAY, 'USD').rows.find((r) => r.assetId === 'b')?.missing).toBe('price');
  });
  it('มุมมอง Buy in (ต้นทุน) ไม่ต้องใช้ราคา: ยังแบ่งได้', () => {
    const div = buildDiversification(buildUsPortfolio([], [], DATA, TODAY), DATA.assets, 'USD', 'cost');
    expect(div.complete).toBe(true);
    expect(div.holdings.map((h) => h.bps)).toEqual([5_000, 5_000]);
  });
});

describe('stocksWithoutPrice: บอกว่าหุ้นตัวไหนขาดราคา', () => {
  it('ราคา 0 และไม่มีราคาเลย = อยู่ในรายการ · มีราคา/ขายหมด = ไม่อยู่', async () => {
    const { stocksWithoutPrice } = await import('../../src/app/usPortfolio');
    const d = { ...DATA, assets: [...DATA.assets, mk('c'), mk('s')], trades: [...DATA.trades, buy('c'), buy('s'), { ...buy('s'), id: 'ss', kind: 'sell', date: '2026-11-05', createdAt: '2026-11-05T03:00:00.000Z' } as TradeRecord] };
    expect(stocksWithoutPrice(buildUsPortfolio([], [], d, TODAY))).toEqual(['B', 'C']);
    expect(stocksWithoutPrice(buildUsPortfolio([], [], { ...DATA, prices: [{ assetId: 'a', date: '2026-11-12', priceMicro: 1 }, { assetId: 'b', date: '2026-11-12', priceMicro: 1 }] }, TODAY))).toEqual([]);
  });
});

describe('ราคาเสีย (NaN) = ไม่มีราคา', () => {
  it('usPortfolio และหน้า Holdings: ราคาล่าสุด NaN ไม่ถูกนำไปคำนวณมูลค่า', () => {
    const d = { ...DATA, prices: DATA.prices.map((p) => (p.priceMicro === 0 ? { ...p, priceMicro: Number.NaN } : p)) };
    const b = buildUsPortfolio([], [], d, TODAY).rows.find((r) => r.assetId === 'b')!;
    expect([b.error, b.price, b.valueUsd]).toEqual([undefined, null, null]);
    expect(buildHoldingsView(d, TODAY, 'USD').rows.find((r) => r.assetId === 'b')?.missing).toBe('price');
  });
});
