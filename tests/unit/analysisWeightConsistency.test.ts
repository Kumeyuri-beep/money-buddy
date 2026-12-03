import { describe, expect, it } from 'vitest';
import { buildHoldingRows } from '../../src/app/investPortfolioView';
import { buildUsPortfolio } from '../../src/app/usPortfolio';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';
import { buildAnalysisModel } from '../../src/ui/invest/analysis/analysisModel';

/** หน้า Analytics → Common: คอลัมน์ Weight ต้องเท่ากับการ์ด Portfolio ของแดชบอร์ด (เจ้าของสั่ง 3 ธ.ค. 2569) · ข้อมูลสมมติ */
const mk = (id: string, ticker: string): Asset => ({ id, name: `Stock ${ticker}`, kind: 'stock', accountId: `inv-${id}`, currency: 'USD', ticker, exchange: 'NASDAQ' });
let seq = 0;
const buy = (assetId: string, over: Partial<TradeRecord> = {}): TradeRecord =>
  ({ id: `b${++seq}`, assetId, kind: 'buy', date: '2026-11-03', createdAt: '2026-11-03T03:00:00.000Z', units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000, ...over }) as TradeRecord;
const sell = (assetId: string, units: string): TradeRecord =>
  ({ id: `s${++seq}`, assetId, kind: 'sell', date: '2026-11-05', createdAt: '2026-11-05T03:00:00.000Z', units, priceMicro: 100_000_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000 }) as TradeRecord;
const TODAY = '2026-11-13';
function data(prices: Record<string, number | null>, extra: TradeRecord[] = []): InvestmentData {
  const assets = [mk('a', 'AAA'), mk('b', 'BBB'), mk('c', 'CCC')];
  return {
    assets,
    trades: [...assets.map((x) => buy(x.id)), ...extra],
    prices: Object.entries(prices).flatMap(([assetId, p]) => (p === null ? [] : [{ assetId, date: '2026-11-12', priceMicro: p }])),
    fxRates: [{ accountId: 'usd-cash', date: '2026-11-12', rateMicro: 35_000_000 }],
  };
}
const PRICES = { a: 200_000_000, b: 100_000_000, c: 50_000_000 };

function both(d: InvestmentData, c: 'THB' | 'USD') {
  const common = new Map(buildAnalysisModel([], [], d, TODAY, c).rows.filter((r) => r.row.units > 0n).map((r) => [r.row.assetId, r.shareBps]));
  const dash = new Map(buildHoldingRows(buildUsPortfolio([], [], d, TODAY), c).map((r) => [r.assetId, r.bps]));
  return { common, dash };
}

describe('Analytics → Common: Weight เท่ากับการ์ด Portfolio ของแดชบอร์ด', () => {
  it('ข้อมูลครบ ทั้งสองสกุล', () => {
    for (const c of ['THB', 'USD'] as const) {
      const { common, dash } = both(data(PRICES), c);
      expect(common).toEqual(dash);
      expect([...common.values()]).toEqual([5_714, 2_857, 1_429]);
    }
  });
  it('มูลค่าเท่ากันสามตัว (ต้องแจกเศษ): 3,334/3,333/3,333 ตรงกับแดชบอร์ด · ราคา 0 ทุกตัว (มูลค่ารวม 0) = null', () => {
    for (const c of ['THB', 'USD'] as const) {
      const eq = both(data({ a: 100_000_000, b: 100_000_000, c: 100_000_000 }), c);
      expect(eq.common).toEqual(eq.dash);
      expect([...eq.common.values()].sort()).toEqual([3_333, 3_333, 3_334]);
      const zero = both(data({ a: 0, b: 0, c: 0 }), c);
      expect([...zero.common.values()].every((v) => v === null)).toBe(true);
      expect(zero.common).toEqual(zero.dash);
    }
  });
  it('หุ้นตัวเดียว: 10,000 ตรงกับแดชบอร์ด', () => {
    const d0 = data(PRICES);
    const d = { ...d0, assets: d0.assets.slice(0, 1), trades: d0.trades.filter((t) => t.assetId === 'a') };
    for (const c of ['THB', 'USD'] as const) {
      const { common, dash } = both(d, c);
      expect([...common.values()]).toEqual([10_000]);
      expect(common).toEqual(dash);
    }
  });
  it('หุ้นตัวหนึ่งไม่มีราคา: "—" ทุกแถว (เดิมตัวที่เหลือแบ่งกันเอง 100%)', () => {
    for (const c of ['THB', 'USD'] as const) {
      const { common, dash } = both(data({ a: 200_000_000, b: 100_000_000, c: null }), c);
      expect([...common.values()].every((v) => v === null)).toBe(true);
      expect(common).toEqual(dash);
    }
  });
  it('หุ้นคำนวณผิดพลาด (ขายเกินที่ถือ): "—" ทุกแถว', () => {
    const d = data(PRICES, [sell('c', '2000000000')]);
    for (const c of ['THB', 'USD'] as const) {
      const { common, dash } = both(d, c);
      expect([...common.values()].every((v) => v === null)).toBe(true);
      expect(common).toEqual(dash);
    }
  });
  it('ไม่มีเรตล่าสุด: $ แบ่งได้ ฿ "—" · ตรงกับแดชบอร์ด', () => {
    const d = { ...data(PRICES), fxRates: [] };
    expect(both(d, 'USD').common).toEqual(both(d, 'USD').dash);
    expect([...both(d, 'USD').common.values()]).toEqual([5_714, 2_857, 1_429]);
    expect([...both(d, 'THB').common.values()].every((v) => v === null)).toBe(true);
  });
  it('หุ้นที่ขายหมดแล้ว: ไม่มีสัดส่วน (null) · ที่เหลือแบ่งตรงกับแดชบอร์ด', () => {
    const d = data(PRICES, [sell('c', '1000000000')]);
    for (const c of ['THB', 'USD'] as const) {
      const m = buildAnalysisModel([], [], d, TODAY, c);
      expect(m.rows.find((r) => r.row.assetId === 'c')?.shareBps).toBeNull();
      const { common, dash } = both(d, c);
      expect(common).toEqual(dash);
    }
  });
});
