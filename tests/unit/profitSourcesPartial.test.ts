import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { computeProfitSources } from '../../src/domain/invest/metrics';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';
import { ProfitSourcesCard } from '../../src/ui/invest/analysis/ProfitSourcesCard';
import { profitSourceRows } from '../../src/ui/invest/dashboard/dashboardView';

/**
 * การ์ดกำไรแยกแหล่ง (R24) เมื่อหุ้นที่ถืออยู่ขาดราคา (เจ้าของสั่ง 3 ธ.ค. 2569):
 * แหล่งที่ไม่ใช้ราคาปัจจุบัน (ขายแล้ว · ปันผล · ค่าธรรมเนียมและภาษี · ออปชั่น) แสดงตัวเลขต่อ
 * แหล่งที่ต้องใช้ราคา (กำไรจากราคายังไม่ขาย · ผลค่าเงิน) และยอดรวม = "—" + ธงไม่ครบ · ข้อมูลสมมติ
 */
const mk = (id: string): Asset => ({ id, name: `Stock ${id.toUpperCase()}`, kind: 'stock', accountId: `inv-${id}`, currency: 'USD', ticker: id.toUpperCase(), exchange: 'NASDAQ' });
const tr = (over: Partial<TradeRecord> & Pick<TradeRecord, 'id' | 'assetId' | 'kind' | 'date'>): TradeRecord =>
  ({ createdAt: `${over.date}T03:00:00.000Z`, units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 100, withholding: 0, memo: '', fxRateMicro: 35_000_000, ...over }) as TradeRecord;
const TODAY = '2026-11-13';
const base = (bPrice: number): InvestmentData => ({
  assets: [mk('a'), mk('b'), mk('c')],
  trades: [
    tr({ id: 'ba', assetId: 'a', kind: 'buy', date: '2026-09-03' }),
    tr({ id: 'bb', assetId: 'b', kind: 'buy', date: '2026-09-03' }),
    tr({ id: 'bc', assetId: 'c', kind: 'buy', date: '2026-09-03' }),
    tr({ id: 'sc', assetId: 'c', kind: 'sell', date: '2026-10-05', priceMicro: 120_000_000, fee: 100, fxRateMicro: 36_000_000 }),
    tr({ id: 'da', assetId: 'a', kind: 'dividend', date: '2026-10-20', units: undefined, priceMicro: undefined, amount: 2_000, fee: 0, withholding: 300, fxRateMicro: 35_500_000 } as never),
  ],
  prices: [
    { assetId: 'a', date: '2026-11-12', priceMicro: 110_000_000 },
    { assetId: 'b', date: '2026-11-12', priceMicro: bPrice },
  ],
  fxRates: [{ accountId: 'usd-cash', date: '2026-11-12', rateMicro: 34_000_000 }],
});

describe('กำไรแยกแหล่ง: แสดงส่วนที่ไม่ใช้ราคาต่อเมื่อขาดราคา', () => {
  it('ราคา 0 (และไม่มีราคา): ยอดรวมเป็น null · known มีขายแล้ว/ปันผล/ค่าธรรมเนียมและภาษี เท่ากับตอนข้อมูลครบทุกค่า ทั้งสองสกุล', () => {
    const full = computeProfitSources(base(105_000_000), TODAY, { strictRate: true });
    expect(full.thb).not.toBeNull();
    for (const d of [base(0), { ...base(0), prices: base(0).prices.filter((p) => p.assetId !== 'b') }]) {
      const r = computeProfitSources(d, TODAY, { strictRate: true });
      expect([r.complete, r.thb, r.usd, r.parts]).toEqual([false, null, null, null]);
      expect(r.known).toEqual({
        thb: { priceRealized: full.thb!.priceRealized, options: 0, dividendGross: full.thb!.dividendGross, feesAndTax: full.thb!.feesAndTax },
        usd: { priceRealized: full.usd!.priceRealized, options: 0, dividendGross: full.usd!.dividendGross, feesAndTax: full.usd!.feesAndTax },
      });
      expect(r.known!.usd.priceRealized).not.toBe(0); // มีกำไรจากการขายจริง ไม่ใช่ 0 ปลอม
      expect(r.known!.usd.dividendGross).toBe(2_000);
    }
  });

  it('ข้อมูลครบ: known ตรงกับค่าในมุมมองเต็ม', () => {
    const r = computeProfitSources(base(105_000_000), TODAY, { strictRate: true });
    expect(r.known?.usd.priceRealized).toBe(r.usd!.priceRealized);
    expect(r.known?.thb.dividendGross).toBe(r.thb!.dividendGross);
  });

  it('มีรายการไม่มีเรต (strictRate): known = null (ต้นทุน/ขายแล้วยังไม่ถูกต้อง ห้ามแสดง)', () => {
    const d = base(105_000_000);
    const noRate = { ...d.trades[3]! };
    delete (noRate as { fxRateMicro?: number }).fxRateMicro;
    const r = computeProfitSources({ ...d, trades: [...d.trades.slice(0, 3), noRate, d.trades[4]!] }, TODAY, { strictRate: true });
    expect([r.thb, r.usd, r.known]).toEqual([null, null, null]);
  });

  it('profitSourceRows ตอนขาดราคา: กำไรจากราคายังไม่ขาย และผลค่าเงิน = null (why price) · ที่เหลือมีตัวเลข', () => {
    const r = computeProfitSources(base(0), TODAY, { strictRate: true });
    for (const c of ['THB', 'USD'] as const) {
      const rows = profitSourceRows(r, c)!;
      const by = new Map(rows.map((x) => [x.key, x]));
      expect(by.get('priceUnrealized')).toMatchObject({ value: null, why: 'price' });
      expect(by.get('fx')).toMatchObject({ value: null, why: c === 'THB' ? 'price' : 'usd' });
      expect(by.get('priceRealized')?.value).toBe(r.known![c === 'THB' ? 'thb' : 'usd'].priceRealized);
      expect(by.get('dividendGross')?.value).toBe(r.known![c === 'THB' ? 'thb' : 'usd'].dividendGross);
      expect(by.get('feesAndTax')?.value).toBe(r.known![c === 'THB' ? 'thb' : 'usd'].feesAndTax);
    }
  });

  it('ไม่มีหุ้นถืออยู่เลยแต่มีกำไรขายแล้ว: ครบ ไม่ต้องใช้ราคา', () => {
    const d = base(105_000_000);
    const r = computeProfitSources({ ...d, trades: d.trades.filter((t) => t.assetId === 'c') }, TODAY, { strictRate: true });
    expect(r.complete).toBe(true);
    expect(r.usd?.priceRealized).toBe(r.known?.usd.priceRealized);
  });

  it('ราคาครบแต่ไม่มีอัตราล่าสุด: thb null · usd ครบ · มุมมองบาทใช้ known.thb ค่าเท่ากับตอนมีอัตรา · เหตุผล rate', () => {
    const withFx = computeProfitSources(base(105_000_000), TODAY, { strictRate: true });
    const r = computeProfitSources({ ...base(105_000_000), fxRates: [] }, TODAY, { strictRate: true });
    expect(r.thb).toBeNull();
    expect(r.usd).toEqual(withFx.usd);
    expect(r.known).toEqual(withFx.known);
    const rows = profitSourceRows(r, 'THB')!;
    expect(rows.find((x) => x.key === 'priceUnrealized')).toMatchObject({ value: null, why: 'rate' });
    expect(rows.find((x) => x.key === 'priceRealized')?.value).toBe(withFx.thb!.priceRealized);
    expect(profitSourceRows(r, 'USD')!.find((x) => x.key === 'priceUnrealized')?.value).toBe(r.usd!.priceUnrealized);
  });

  it('ขายขาดทุนตอนขาดราคา: priceRealized ติดลบ ไม่ใช่ -0', () => {
    const d = base(0);
    const loss = { ...d, trades: d.trades.map((t) => (t.id === 'sc' ? { ...t, priceMicro: 80_000_000 } : t)) };
    const r = computeProfitSources(loss, TODAY, { strictRate: true });
    expect(r.known!.usd.priceRealized).toBeLessThan(0);
    expect(r.known!.thb.priceRealized).toBeLessThan(0);
    expect(Object.is(r.known!.usd.options, -0)).toBe(false);
  });
  it('ขาดทั้งราคาและอัตราล่าสุด: มุมมองบาทบอกเหตุผลทั้งสองอย่าง (priceRate) · มุมมอง USD บอกแค่ขาดราคา · ตัวเลขที่รู้ค่ายังแสดง', () => {
    const r = computeProfitSources({ ...base(0), fxRates: [] }, TODAY, { strictRate: true });
    expect([r.thb, r.usd]).toEqual([null, null]);
    expect(r.missing).toEqual(expect.arrayContaining([{ kind: 'price', assetId: 'b' }, { kind: 'fx' }]));
    const thb = profitSourceRows(r, 'THB')!;
    expect(thb.find((x) => x.key === 'priceUnrealized')).toMatchObject({ value: null, why: 'priceRate' });
    expect(thb.find((x) => x.key === 'fx')).toMatchObject({ value: null, why: 'priceRate' });
    expect(thb.find((x) => x.key === 'priceRealized')?.value).toBe(r.known!.thb.priceRealized);
    const usd = profitSourceRows(r, 'USD')!;
    expect(usd.find((x) => x.key === 'priceUnrealized')).toMatchObject({ value: null, why: 'price' });
    expect(usd.find((x) => x.key === 'fx')).toMatchObject({ value: null, why: 'usd' });
    const html = (c: 'THB' | 'USD') => renderToStaticMarkup(createElement(ProfitSourcesCard, { profit: r, currency: c }));
    expect(html('THB')).toContain('a stock you hold has no price and there is no latest exchange rate');
    expect(html('THB')).toContain('need current prices and the latest rate');
    expect(html('USD')).toContain('Incomplete: a stock you hold has no price.');
    expect(html('USD')).not.toContain('exchange rate');
  });
});
