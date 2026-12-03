import { describe, expect, it } from 'vitest';
import { buildDiversification } from '../../src/app/investDiversification';
import { buildHoldingRows } from '../../src/app/investPortfolioView';
import { buildUsPortfolio } from '../../src/app/usPortfolio';
import { buildHoldingsCsv } from '../../src/domain/invest/holdingsCsv';
import { buildHoldingsView, DEFAULT_HOLDINGS_QUERY, filterAndSort, totalsOf } from '../../src/domain/invest/holdingsView';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';

/**
 * สัดส่วนรายหุ้นของหน้า Portfolio → Holdings (และ CSV ที่ส่งออก) ต้องเท่ากับการ์ด Portfolio ของแดชบอร์ดและหน้า Diversification
 * (เจ้าของสั่ง 3 ธ.ค. 2569: ไม่ข้ามหุ้นที่คำนวณผิดพลาดไปเงียบๆ) · ข้อมูลสมมติ ห้ามข้อมูลจริง
 */
const mk = (id: string, ticker: string): Asset => ({ id, name: `Stock ${ticker}`, kind: 'stock', accountId: `inv-${id}`, currency: 'USD', ticker, exchange: 'NASDAQ' });
let seq = 0;
const buy = (assetId: string, over: Partial<TradeRecord> = {}): TradeRecord =>
  ({ id: `b${++seq}`, assetId, kind: 'buy', date: '2026-11-03', createdAt: '2026-11-03T03:00:00.000Z', units: '1000000000', priceMicro: 100_000_000, amount: 100_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000, ...over }) as TradeRecord;
const sell = (assetId: string, units: string, over: Partial<TradeRecord> = {}): TradeRecord =>
  ({ id: `s${++seq}`, assetId, kind: 'sell', date: '2026-11-05', createdAt: '2026-11-05T03:00:00.000Z', units, priceMicro: 100_000_000, fee: 0, withholding: 0, memo: '', fxRateMicro: 35_000_000, ...over }) as TradeRecord;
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

/** สัดส่วนของสามที่ (แถวที่ถืออยู่) · null = ไม่แบ่ง */
function threeWays(d: InvestmentData, c: 'THB' | 'USD') {
  const us = buildUsPortfolio([], [], d, TODAY);
  const page = new Map(buildHoldingsView(d, TODAY, c).rows.filter((r) => r.units > 0n).map((r) => [r.assetId, r.weightBps]));
  const dash = new Map(buildHoldingRows(us, c).map((r) => [r.assetId, r.bps]));
  const div = buildDiversification(us, d.assets, c, 'value');
  const divMap = new Map(div.holdings.filter((h) => dash.has(h.assetId)).map((h) => [h.assetId, h.bps]));
  return { page, dash, div: divMap };
}

describe('Portfolio → Holdings: สัดส่วนเท่ากับแดชบอร์ดและ Diversification', () => {
  it('ข้อมูลครบ ทั้งสองสกุล: bps เท่ากันทุกแถว', () => {
    for (const c of ['THB', 'USD'] as const) {
      const { page, dash, div } = threeWays(data(PRICES), c);
      expect(page).toEqual(dash);
      expect(page).toEqual(div);
      expect([...page.values()]).toEqual([5_714, 2_857, 1_429]);
    }
  });
  it('หุ้นคำนวณผิดพลาด (ขายเกินที่ถือ หน่วยเป็น 0): null ทุกแถว ทั้งสองสกุล ไม่ข้ามไปเงียบๆ', () => {
    const d = data(PRICES, [sell('c', '2000000000')]);
    for (const c of ['THB', 'USD'] as const) {
      const { page, dash } = threeWays(d, c);
      expect([...page.values()].every((v) => v === null)).toBe(true);
      expect(page).toEqual(dash);
      expect(page).toEqual(threeWays(d, c).div);
    }
  });
  it('หุ้นที่ขายหมดแล้วมีรายการไม่มีเรตวันรายการ: null ทุกแถว ทั้งสองสกุล (เหมือนแดชบอร์ด)', () => {
    const noRate = sell('c', '1000000000');
    delete (noRate as { fxRateMicro?: number }).fxRateMicro;
    const d = data(PRICES, [noRate]);
    for (const c of ['THB', 'USD'] as const) {
      const { page, dash } = threeWays(d, c);
      expect([...page.values()].every((v) => v === null)).toBe(true);
      expect(page).toEqual(dash);
    }
  });
  it('ปันผลที่ไม่มีเรตวันรายการ: หน้า Holdings กับแดชบอร์ดให้ผลเดียวกันทั้งสองสกุล', () => {
    const div = { id: 'dv1', assetId: 'a', kind: 'dividend', date: '2026-11-10', createdAt: '2026-11-10T03:00:00.000Z', amount: 1_000, fee: 0, withholding: 150, memo: '' } as TradeRecord;
    const d = data(PRICES, [div]);
    for (const c of ['THB', 'USD'] as const) {
      const { page, dash, div } = threeWays(d, c);
      expect([...page.values()].every((v) => v === null)).toBe(true);
      expect(page).toEqual(dash);
      expect(page).toEqual(div);
    }
  });
  it('หุ้นที่มีแต่ปันผลที่ไม่มีเรต (ไม่มีรายการซื้อ): null ทุกแถว ทั้งสามที่', () => {
    const d0 = data(PRICES);
    const d = { ...d0, assets: [...d0.assets, mk('x', 'XXX')], trades: [...d0.trades, { id: 'dvx', assetId: 'x', kind: 'dividend', date: '2026-11-10', createdAt: '2026-11-10T03:00:00.000Z', amount: 500, fee: 0, withholding: 0, memo: '' } as TradeRecord] };
    for (const c of ['THB', 'USD'] as const) {
      const { page, dash } = threeWays(d, c);
      expect([...page.values()].every((v) => v === null)).toBe(true);
      expect(page).toEqual(dash);
    }
  });
  it('หุ้นที่ไม่มีรายการเลย และรายการไม่มีเรตที่ลงวันหลังวันนี้: ไม่กระทบ แบ่งครบตรงกัน', () => {
    const d0 = data(PRICES);
    const future = buy('c', { date: '2026-12-01', createdAt: '2026-12-01T03:00:00.000Z' });
    delete (future as { fxRateMicro?: number }).fxRateMicro;
    const d = { ...d0, assets: [...d0.assets, mk('e', 'EEE')], trades: [...d0.trades, future] };
    for (const c of ['THB', 'USD'] as const) {
      const { page, dash, div } = threeWays(d, c);
      expect([...page.values()]).toEqual([5_714, 2_857, 1_429]);
      expect(page).toEqual(dash);
      expect(page).toEqual(div);
    }
  });
  it('ราคา 0 ทุกตัว: ไม่มีตัวเลขสัดส่วนทั้งสองที่ (หน้า Holdings นับราคา 0 เป็นแถวผิดพลาด · แดชบอร์ดนับเป็นไม่มีราคา · ผลสัดส่วนเหมือนกันคือ "—")', () => {
    const d = data({ a: 0, b: 0, c: 0 });
    for (const c of ['THB', 'USD'] as const) {
      const all = buildHoldingsView(d, TODAY, c).rows;
      expect(all.every((r) => r.weightBps === null)).toBe(true);
      expect(buildHoldingRows(buildUsPortfolio([], [], d, TODAY), c).every((r) => r.bps === null)).toBe(true);
    }
  });
  it('หุ้นที่ขายหมดแล้วตามปกติ: ไม่กระทบ สองที่ที่เหลือแบ่งตรงกัน', () => {
    const d = data(PRICES, [sell('c', '1000000000')]);
    for (const c of ['THB', 'USD'] as const) {
      const { page, dash } = threeWays(d, c);
      expect(page).toEqual(dash);
      expect([...page.values()]).toEqual([6_667, 3_333]);
    }
  });
  it('ไม่มีเรตล่าสุด: USD ยังแบ่งได้ · THB null ทุกแถว · ตรงกับแดชบอร์ด', () => {
    const d = { ...data(PRICES), fxRates: [] };
    expect(threeWays(d, 'USD').page).toEqual(threeWays(d, 'USD').dash);
    expect([...threeWays(d, 'THB').page.values()].every((v) => v === null)).toBe(true);
  });
  it('CSV แท็บ general: หุ้นผิดพลาด = ช่องสัดส่วนว่าง ไม่มีตัวเลข 100% ปลอม', () => {
    const d = data(PRICES, [sell('c', '2000000000')]);
    const view = buildHoldingsView(d, TODAY, 'USD');
    const rows = filterAndSort(view.rows, DEFAULT_HOLDINGS_QUERY);
    const text = buildHoldingsCsv({ rows, tab: 'general', currency: 'USD', totals: totalsOf(rows, 'USD'), labelOf: (x) => x });
    const lines = text.slice(1).split('\r\n');
    const col = lines[1]!.split(',').findIndex((h) => h.replaceAll('"', '').startsWith('weight'));
    expect(col).toBeGreaterThanOrEqual(0);
    for (const line of lines.slice(2).filter((l) => /AAA|BBB/.test(l))) expect(line.split(',')[col]).toBe('');
  });
});
