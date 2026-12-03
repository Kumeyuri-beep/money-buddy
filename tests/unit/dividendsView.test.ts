import { describe, expect, it } from 'vitest';
import { buildDividendsView, dividendChangeBps, dividendMonthlyAverage } from '../../src/domain/invest/dividendsView';
import type { Asset, InvestmentData, TradeRecord } from '../../src/domain/invest/types';

// ข้อมูลสมมติทั้งหมด · เรต 1 ดอลลาร์ = 30.000000 บาท (30_000_000 micro) เพื่อคิดมือง่าย
const asset = (id: string, ticker: string): Asset => ({ id, name: `Demo ${ticker}`, kind: 'stock', accountId: 'inv-us', currency: 'USD', ticker, exchange: 'NASDAQ' }) as Asset;
let n = 0;
const trade = (assetId: string, kind: TradeRecord['kind'], date: string, amount: number, extra: Partial<TradeRecord> = {}): TradeRecord =>
  ({ id: `t${++n}`, assetId, kind, date, createdAt: `${date}T03:00:00.000Z`, units: kind === 'dividend' ? undefined : '100000000', ...(kind === 'sell' ? { priceMicro: 100_000_000 } : { amount }), fee: 0, withholding: 0, memo: '', fxRateMicro: 30_000_000, ...extra }) as TradeRecord;

function data(trades: TradeRecord[]): InvestmentData {
  return {
    assets: [asset('a', 'AAA'), asset('b', 'BBB')],
    trades,
    prices: [
      { assetId: 'a', date: '2026-11-01', priceMicro: 10_000_000 },
      { assetId: 'b', date: '2026-11-01', priceMicro: 10_000_000 },
    ] as InvestmentData['prices'],
    fxRates: [{ accountId: 'usd-cash', date: '2026-11-01', rateMicro: 30_000_000 }] as InvestmentData['fxRates'],
  };
}

describe('R25.5 ปันผลเฉลี่ยต่อเดือน', () => {
  it('ตัวอย่างในกฎ', () => {
    expect(dividendMonthlyAverage(8_148)).toBe(679);
    expect(dividendMonthlyAverage(263_995)).toBe(22_000);
    expect(dividendMonthlyAverage(6)).toBe(1);
    expect(dividendMonthlyAverage(5)).toBe(0);
    expect(dividendMonthlyAverage(0)).toBe(0);
  });
  it('ไม่ใช่จำนวนเต็มปลอดภัย = RangeError', () => {
    expect(() => dividendMonthlyAverage(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(() => dividendMonthlyAverage(-1)).toThrow(RangeError);
  });
});

describe('R25.6 เทียบ 12 เดือนก่อนหน้า', () => {
  it('ตัวอย่างในกฎ', () => {
    expect(dividendChangeBps(8_148, 7_300)).toBe(1_162);
    expect(dividendChangeBps(7_300, 8_148)).toBe(-1_041);
    expect(dividendChangeBps(20_001, 20_000)).toBe(1);
    expect(dividendChangeBps(19_999, 20_000)).toBe(-1);
  });
  it('ปีก่อนเป็น 0 = null', () => {
    expect(dividendChangeBps(500, 0)).toBeNull();
    expect(dividendChangeBps(0, 0)).toBeNull();
  });
  it('ใกล้ 2^53 / ไม่ใช่จำนวนเต็มปลอดภัย = RangeError', () => {
    expect(() => dividendChangeBps(2 ** 53, 1)).toThrow(RangeError);
    expect(() => dividendChangeBps(1, 2 ** 53)).toThrow(RangeError);
    expect(() => dividendChangeBps(1, 0.5)).toThrow(RangeError);
  });
  it('ลดลงหมด = −100%', () => expect(dividendChangeBps(0, 7_300)).toBe(-10_000));
});

describe('buildDividendsView', () => {
  const today = '2026-11-30';
  it('ยอดต่อปี เฉลี่ยต่อเดือน เทียบปีก่อน · ขอบช่วง: ขอบล่างไม่รวม ขอบบนรวม', () => {
    const d = data([
      trade('a', 'buy', '2024-01-02', 10_000),
      trade('a', 'dividend', '2025-11-30', 700), // ขอบล่างของช่วงปัจจุบัน = ช่วงก่อนหน้า (ขอบบน รวม)
      trade('a', 'dividend', '2024-11-30', 999), // ขอบล่างของช่วงก่อนหน้า (ไม่รวม)
      trade('a', 'dividend', '2026-05-15', 600),
      trade('a', 'dividend', '2026-11-30', 600), // วันนี้ (รวม)
    ]);
    const v = buildDividendsView(d, today, 'USD');
    expect(v.annual).toBe(1_200);
    expect(v.monthly).toBe(100);
    expect(v.changeBps).toBe(dividendChangeBps(1_200, 700));
    expect(v.incomplete).toBe(false);
    const thb = buildDividendsView(d, today, 'THB');
    expect(thb.annual).toBe(36_000);
    expect(thb.monthly).toBe(3_000);
  });
  it('ปีก่อนไม่มีปันผล = changeBps null', () => {
    const v = buildDividendsView(data([trade('a', 'buy', '2026-01-02', 10_000), trade('a', 'dividend', '2026-06-01', 600)]), today, 'USD');
    expect(v.changeBps).toBeNull();
  });
  it('วันสิ้นเดือน: 29 ก.พ. ปีอธิกสุรทิน', () => {
    const v = buildDividendsView(data([trade('a', 'buy', '2026-01-02', 10_000), trade('a', 'dividend', '2027-02-28', 300), trade('a', 'dividend', '2028-02-29', 600)]), '2028-02-29', 'USD');
    // ประวัติเริ่ม 2026-01-02 ก่อน addMonthsClamped(2028-02-29, −24) = 2026-02-28 จึงคำนวณได้
    // ช่วงปัจจุบัน (2027-02-28, 2028-02-29] ไม่รวม 2027-02-28 · ช่วงก่อนหน้า (2026-02-28, 2027-02-28] รวม
    expect(v.annual).toBe(600);
    expect(v.changeBps).toBe(dividendChangeBps(600, 300));
  });
  it('ปันผลไม่มีเรตในช่วงปัจจุบัน = ป้าย incomplete และ changeBps null · ปันผลไม่มีเรตในช่วงก่อนหน้า = null', () => {
    const cur = buildDividendsView(data([trade('a', 'buy', '2024-01-02', 10_000), trade('a', 'dividend', '2025-06-01', 300), trade('a', 'dividend', '2026-06-01', 600, { fxRateMicro: undefined })]), today, 'USD');
    expect(cur.incomplete).toBe(true);
    expect(cur.changeBps).toBeNull();
    const prev = buildDividendsView(data([trade('a', 'buy', '2024-01-02', 10_000), trade('a', 'dividend', '2025-06-01', 300, { fxRateMicro: undefined }), trade('a', 'dividend', '2026-06-01', 600)]), today, 'THB');
    expect(prev.changeBps).toBeNull();
    expect(prev.annual).toBe(18_000);
  });
  it('รายการซื้อที่ไม่มีเรตไม่ทำให้ changeBps null (ป้าย incomplete ของยอดต่อปียังขึ้นตามนิยามเดิม)', () => {
    const v = buildDividendsView(data([trade('a', 'buy', '2024-01-02', 10_000), trade('b', 'buy', '2024-02-02', 10_000, { fxRateMicro: undefined }), trade('a', 'dividend', '2025-06-01', 300), trade('a', 'dividend', '2026-06-01', 600)]), today, 'USD');
    expect(v.changeBps).toBe(10_000);
    expect(v.incomplete).toBe(true);
  });
  it('ประวัติไม่ถึง 24 เดือน = null · 24 เดือนพอดี = คำนวณ', () => {
    const mk = (first: string) => data([trade('a', 'buy', first, 10_000), trade('a', 'dividend', '2025-06-01', 300), trade('a', 'dividend', '2026-06-01', 600)]);
    expect(buildDividendsView(mk('2024-12-01'), today, 'USD').changeBps).toBeNull(); // หลัง 2024-11-30
    expect(buildDividendsView(mk('2024-11-30'), today, 'USD').changeBps).toBe(10_000); // วันขอบพอดี
    expect(buildDividendsView(mk('2024-12-01'), today, 'USD').historyShort).toBe(true);
  });
  it('ช่วงปัจจุบัน 0 แต่ปีก่อนมี = −10,000', () => {
    const v = buildDividendsView(data([trade('a', 'buy', '2024-01-02', 10_000), trade('a', 'dividend', '2025-06-01', 300)]), today, 'USD');
    expect(v.changeBps).toBe(-10_000);
  });
  it('รายหุ้น: ปันผล 12 เดือน yield สัดส่วนรวม 10,000 · เดือนย้อนหลัง 12 เดือนปฏิทิน', () => {
    const d = data([
      trade('a', 'buy', '2026-01-02', 10_000),
      trade('b', 'buy', '2026-01-02', 10_000),
      trade('a', 'dividend', '2026-03-10', 300),
      trade('b', 'dividend', '2026-03-20', 100),
      trade('a', 'dividend', '2026-11-05', 300),
    ]);
    const v = buildDividendsView(d, today, 'USD');
    const a = v.holdings.find((h) => h.assetId === 'a')!;
    const b = v.holdings.find((h) => h.assetId === 'b')!;
    expect(a.gross).toBe(600);
    expect(b.gross).toBe(100);
    expect(a.shareBps! + b.shareBps!).toBe(10_000);
    expect(v.holdings[0]!.assetId).toBe('a'); // เรียงจากปันผลมากไปน้อย
    expect(v.months).toHaveLength(12);
    expect(v.months[0]!.key).toBe('2025-12');
    expect(v.months[11]!.key).toBe('2026-11');
    expect(v.months.find((m) => m.key === '2026-03')!.gross).toBe(400);
    expect(v.monthsTotal).toBe(700);
  });
  it('วันสิ้นเดือน 31 มี.ค.: ปันผลตรงขอบทั้งสองวัน (ขอบล่างไม่รวม ขอบบนรวม)', () => {
    const d = data([trade('a', 'buy', '2024-01-02', 10_000), trade('a', 'dividend', '2025-03-31', 111), trade('a', 'dividend', '2026-03-31', 300), trade('a', 'dividend', '2027-03-31', 600)]);
    const v = buildDividendsView(d, '2027-03-31', 'USD');
    // ปัจจุบัน (2026-03-31, 2027-03-31] = 600 · ก่อนหน้า (2025-03-31, 2026-03-31] = 300 (2025-03-31 ไม่รวม)
    expect(v.annual).toBe(600);
    expect(v.changeBps).toBe(10_000);
  });
  it('THB: changeBps เป็นตัวเลขจากยอดที่แปลงทีละรายการ', () => {
    const d = data([trade('a', 'buy', '2024-01-02', 10_000), trade('a', 'dividend', '2025-06-01', 300, { fxRateMicro: 36_000_000 }), trade('a', 'dividend', '2026-06-01', 300, { fxRateMicro: 30_000_000 })]);
    const v = buildDividendsView(d, today, 'THB');
    expect(v.changeBps).toBe(dividendChangeBps(9_000, 10_800));
    expect(buildDividendsView(d, today, 'USD').changeBps).toBe(0);
  });
  it('ปันผลไม่มีเรตในช่วง: สัดส่วนเป็น null และกราฟรายเดือนไม่นับรายการนั้น · เหตุผล missing-rate', () => {
    const d = data([trade('a', 'buy', '2024-01-02', 10_000), trade('a', 'dividend', '2026-06-01', 600), trade('a', 'dividend', '2026-07-01', 500, { fxRateMicro: undefined })]);
    const v = buildDividendsView(d, today, 'USD');
    expect(v.holdings.every((h) => h.shareBps === null)).toBe(true);
    expect(v.months.find((m) => m.key === '2026-07')!.gross).toBe(0);
    expect(v.changeNa).toBe('missing-rate');
  });
  it('หุ้นที่ขายหมดแล้วและไม่มีปันผลใน 12 เดือนไม่อยู่ในรายการ', () => {
    const d = data([trade('a', 'buy', '2024-01-02', 10_000), trade('b', 'buy', '2024-01-02', 10_000), trade('b', 'sell', '2024-06-02', 10_000), trade('a', 'dividend', '2026-06-01', 600)]);
    expect(buildDividendsView(d, today, 'USD').holdings.map((h) => h.assetId)).toEqual(['a']);
  });
  it('ไม่มีหุ้น USD = ศูนย์ทั้งหมด ไม่ล้ม', () => {
    const v = buildDividendsView({ assets: [], trades: [], prices: [] }, today, 'USD');
    expect(v.annual).toBe(0);
    expect(v.holdings).toEqual([]);
    expect(v.changeBps).toBeNull();
  });
});

describe('การแสดงผล R25.6 (ทศนิยม 2 ตำแหน่งจาก bps ตรงๆ)', () => {
  it('+1,162 · −5 · 0', async () => {
    const { signedPercentBps } = await import('../../src/ui/invest/analysis/format');
    expect(signedPercentBps(1_162)).toBe('+11.62%');
    expect(signedPercentBps(-5)).toBe('−0.05%');
    expect(signedPercentBps(0)).toBe('0.00%');
  });
});
