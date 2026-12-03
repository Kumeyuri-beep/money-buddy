import { describe, expect, it } from 'vitest';
import { buildPortfolio } from '../../src/app/portfolio';
import { buildAllocationModel } from '../../src/app/allocationView';
import { retirementAssetOptions, summarizeRetirementPortfolio } from '../../src/app/retirementPortfolio';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';

/**
 * buildPortfolio (หน้าพอร์ตเดิม · สัดส่วน · ตัวเลือกเงินเกษียณ): ราคาล่าสุด 0/ติดลบ = ไม่มีราคา (R20.7 · เจ้าของสั่ง 3 ธ.ค. 2569)
 * ต้นทุน/กำไรที่ขายแล้ว/ปันผลยังนับในยอดรวม · มูลค่า/กำไรยังไม่ขาย = ไม่มี + นับใน unpriced (ไม่ข้ามเงียบ ไม่นับเป็น 0)
 * เดิมราคา 0 โยน RangeError แถวกลายเป็นผิดพลาด และต้นทุนหลุดจากยอดรวม · ข้อมูลสมมติ (สินทรัพย์บาท)
 */
const TODAY = '2026-11-20';
const fund = (id: string): Asset => ({ id, name: `Fund ${id}`, kind: 'fund', accountId: `inv-${id}` }) as Asset;
const tr = (o: Partial<TradeRecord> & Pick<TradeRecord, 'id' | 'assetId' | 'kind' | 'date'>): TradeRecord =>
  ({ createdAt: `${o.date}T03:00:00.000Z`, units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 0, withholding: 0, memo: '', ...o }) as TradeRecord;
const data = (bPrice: number | null): InvestmentData => ({
  assets: [fund('a'), fund('b')],
  trades: [
    tr({ id: 'ba', assetId: 'a', kind: 'buy', date: '2026-10-01' }),
    tr({ id: 'bb', assetId: 'b', kind: 'buy', date: '2026-10-01', units: '2000000000', amount: 200_000 }),
    tr({ id: 'sb', assetId: 'b', kind: 'sell', date: '2026-10-15', units: '1000000000', priceMicro: 120_000_000, amount: 120_000 }),
    tr({ id: 'db', assetId: 'b', kind: 'dividend', date: '2026-11-01', units: undefined, priceMicro: undefined, amount: 5_000, withholding: 500 } as never),
  ],
  prices: [
    { assetId: 'a', date: '2026-11-19', priceMicro: 110_000_000 },
    { assetId: 'b', date: '2026-11-10', priceMicro: 90_000_000 },
    ...(bPrice === null ? [] : [{ assetId: 'b', date: '2026-11-19', priceMicro: bPrice }]),
  ],
});

describe('buildPortfolio: ราคา 0 = ไม่มีราคา', () => {
  it('ราคา 0 และติดลบ: แถวไม่ผิดพลาด · ไม่ย้อนใช้ราคาเก่า · ต้นทุน/ขายแล้ว/ปันผลนับเหมือนตอนมีราคา · มูลค่านับเฉพาะ a · unpriced 1', () => {
    const priced = buildPortfolio(data(95_000_000), TODAY);
    for (const p of [0, -1]) {
      const pf = buildPortfolio(data(p), TODAY);
      const b = pf.rows.find((r) => r.asset.id === 'b')!;
      expect(b.error).toBeUndefined();
      expect([b.latestPrice, b.market, b.priceStale]).toEqual([null, null, false]);
      expect(b.position.units).toBe(1_000_000_000n);
      expect(b.realizedGain).toBe(priced.rows.find((r) => r.asset.id === 'b')!.realizedGain);
      expect(pf.totals.cost).toBe(priced.totals.cost);
      expect(pf.totals.realized).toBe(priced.totals.realized);
      expect(pf.totals.dividends).toBe(priced.totals.dividends);
      expect(pf.totals.realized).not.toBe(0);
      expect(pf.totals.value).toBe(priced.rows.find((r) => r.asset.id === 'a')!.market!.value);
      expect(pf.totals.unpriced).toBe(1);
    }
  });
  it('ผลเหมือนกรณีไม่มีราคาเลย (ทางเดิมของ "ยังไม่มีราคา")', () => {
    const zero = buildPortfolio(data(0), TODAY);
    const none = buildPortfolio({ ...data(null), prices: data(null).prices.filter((p) => p.assetId !== 'b') }, TODAY);
    expect(zero.totals).toEqual(none.totals);
  });
  it('ตัวเลือกเงินเกษียณ: ราคา 0 = ยังไม่มีราคา (ไม่ใช่ข้อผิดพลาด) · สรุปนับเป็น unpriced', () => {
    const opts = retirementAssetOptions(data(0), TODAY);
    const b = opts.find((o) => o.assetId === 'b')!;
    expect(b.error).toBeUndefined();
    expect([b.valueSatang, b.priceDate]).toEqual([null, null]);
    expect(summarizeRetirementPortfolio(data(0), TODAY, new Set(['a', 'b']), []).unpricedCount).toBe(1);
  });

  it('แผงสัดส่วน: มีราคา 0 = คิดตามต้นทุนทั้งชุด (ไม่ผสมมูลค่ากับต้นทุน) และไม่ตัดตัวไหนทิ้ง', () => {
    const m = buildAllocationModel(buildPortfolio(data(0), TODAY))!;
    expect(m.basis).toBe('cost');
    expect(m.excluded).toBe(0);
  });
  it('ขายหมดแล้ว (หน่วย 0) แต่ราคาล่าสุด 0: unpriced ไม่เพิ่ม · กำไรที่ขายแล้วยังนับ', () => {
    const d = data(0);
    const sellAll = tr({ id: 'sb2', assetId: 'b', kind: 'sell', date: '2026-11-05', units: '1000000000', priceMicro: 100_000_000, amount: 100_000 });
    const pf = buildPortfolio({ ...d, trades: [...d.trades, sellAll] }, TODAY);
    expect(pf.totals.unpriced).toBe(0);
    expect(pf.rows.find((r) => r.asset.id === 'b')!.error).toBeUndefined();
    expect(pf.totals.realized).not.toBe(0);
  });
  it('ราคา 0 อยู่ก่อนราคาบวกที่ใหม่กว่า: ใช้ราคาบวก', () => {
    const d = data(null);
    const pf = buildPortfolio({ ...d, prices: [...d.prices.filter((p) => p.assetId !== 'b'), { assetId: 'b', date: '2026-11-05', priceMicro: 0 }, { assetId: 'b', date: '2026-11-18', priceMicro: 95_000_000 }] }, TODAY);
    const b = pf.rows.find((r) => r.asset.id === 'b')!;
    expect(b.latestPrice).toEqual({ date: '2026-11-18', priceMicro: 95_000_000 });
    expect(pf.totals.unpriced).toBe(0);
  });
  it('unusablePrice: true เมื่อมีราคาแต่ราคาล่าสุดเป็น 0/ติดลบ · false เมื่อไม่เคยกรอกหรือมีราคาใช้ได้ (หน้าจอบอกสาเหตุให้ตรง)', () => {
    for (const p of [0, -1]) expect(buildPortfolio(data(p), TODAY).rows.find((r) => r.asset.id === 'b')?.unusablePrice).toBe(true);
    expect(buildPortfolio(data(95_000_000), TODAY).rows.find((r) => r.asset.id === 'b')?.unusablePrice).toBe(false);
    // ราคาเสีย (NaN) = ใช้ไม่ได้ · มูลค่าไม่นับ
    const nan = buildPortfolio(data(Number.NaN), TODAY).rows.find((r) => r.asset.id === 'b')!;
    expect([nan.unusablePrice, nan.latestPrice, nan.market]).toEqual([true, null, null]);
    const none = { ...data(null), prices: data(null).prices.filter((p) => p.assetId !== 'b') };
    expect(buildPortfolio(none, TODAY).rows.find((r) => r.asset.id === 'b')?.unusablePrice).toBe(false);
    // ราคา 0 ที่ลงวันอนาคต ไม่นับ (ยังไม่ถึงวัน)
    const future = { ...none, prices: [...none.prices, { assetId: 'b', date: '2026-12-31', priceMicro: 0 }] };
    expect(buildPortfolio(future, TODAY).rows.find((r) => r.asset.id === 'b')?.unusablePrice).toBe(false);
  });
});
