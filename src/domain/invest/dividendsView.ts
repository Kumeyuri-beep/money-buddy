/**
 * หน้า Analytics · Dividends (ฟังก์ชันล้วน ไม่แตะ DOM/เครือข่าย) · กฎที่ใช้:
 *   R25.1 ปันผล 12 เดือน · R25.2 yield / yield on cost · R25.5 เฉลี่ยต่อเดือน · R25.6 เทียบ 12 เดือนก่อนหน้า
 *   R26 สกุลที่แสดง (THB แปลงทีละค่าที่เรตวันปันผล ไม่แปลงซ้ำ) · R17 สัดส่วน (allocateBps)
 * ทุกค่าเป็นก่อนภาษี (ตามแบบร่าง 12-analytics-dividends) · แสดงผลเท่านั้น ไม่ลงสมุด (R16)
 */
import { roundHalfUpBig } from '../money/round';
import { safeAdd } from '../money/safe';
import { allocateBps } from './allocation';
import type { DisplayCurrency } from './displayCurrency';
import { addMonthsClamped, computeDividendMetrics, listUsdDividends, replayWithFees } from './metrics';
import { toTradesFx } from './tradesFx';
import { assetCurrency, type InvestmentData } from './types';
import { toSafeSatang } from './units';

const assertMinor = (n: number): bigint => {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`Invalid amount: ${String(n)}`);
  return BigInt(n);
};

/** R25.5 ปันผลเฉลี่ยต่อเดือน = ยอด 12 เดือน (สกุลที่แสดง) ÷ 12 ปัดครึ่งออกจากศูนย์ครั้งเดียว */
export function dividendMonthlyAverage(annualMinor: number): number {
  return toSafeSatang(roundHalfUpBig(assertMinor(annualMinor), 12n));
}

/** R25.6 เปลี่ยนแปลง (bps) = (ปัจจุบัน − ก่อนหน้า) × 10,000 ÷ ก่อนหน้า · ก่อนหน้า ≤ 0 = null */
export function dividendChangeBps(currentMinor: number, previousMinor: number): number | null {
  const cur = assertMinor(currentMinor);
  if (!Number.isSafeInteger(previousMinor)) throw new RangeError(`Invalid amount: ${String(previousMinor)}`);
  if (previousMinor <= 0) return null;
  const prev = BigInt(previousMinor);
  return toSafeSatang(roundHalfUpBig((cur - prev) * 10_000n, prev));
}

export interface DividendHoldingRow {
  assetId: string;
  ticker: string;
  name: string;
  /** ปันผล 12 เดือนก่อนภาษี (สกุลที่แสดง) */
  gross: number;
  yieldBps: number | null;
  yieldOnCostBps: number | null;
  /** สัดส่วนของรายได้ปันผล (bps) · null = ข้อมูลไม่ครบ (ปันผลบางรายการไม่มีเรต) */
  shareBps: number | null;
}

export interface DividendMonth {
  /** YYYY-MM */
  key: string;
  gross: number;
}

export interface DividendsView {
  currency: DisplayCurrency;
  fromExclusive: string;
  toInclusive: string;
  /** R25.1 ก่อนภาษี (สกุลที่แสดง) */
  annual: number;
  /** R25.5 */
  monthly: number;
  /** ป้าย Incomplete ของยอดต่อปีและ R25.5 (นิยามเดิม: มีรายการ USD ใดในพอร์ตที่ไม่มีเรต) */
  incomplete: boolean;
  /** R25.6 · null ตามเงื่อนไขในกฎ */
  changeBps: number | null;
  /** R25.6 เป็น null เพราะประวัติไม่ถึง 24 เดือน */
  historyShort: boolean;
  /** เหตุผลที่ R25.6 เป็น null (หน้าจอใช้บอกผู้ใช้) · null = คำนวณได้ */
  changeNa: 'history' | 'missing-rate' | 'no-previous' | null;
  yieldBps: number | null;
  yieldOnCostBps: number | null;
  /** หุ้น USD ที่มีปันผลใน 12 เดือน หรือถืออยู่ · เรียงปันผลมากไปน้อย */
  holdings: DividendHoldingRow[];
  /** 12 เดือนปฏิทิน (เก่า → ใหม่) สิ้นสุดเดือนของวันนี้ */
  months: DividendMonth[];
  monthsTotal: number;
}

const monthKey = (iso: string): string => iso.slice(0, 7);
function lastTwelveMonthKeys(today: string): string[] {
  const out: string[] = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < 12; i += 1) {
    out.unshift(`${String(y)}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

export function buildDividendsView(data: InvestmentData, today: string, currency: DisplayCurrency): DividendsView {
  const pick = (d: { grossUsd: number; grossThb: number }): number => (currency === 'USD' ? d.grossUsd : d.grossThb);
  const dm = computeDividendMetrics(data, today);
  const annual = currency === 'USD' ? dm.grossUsd : dm.grossThb;

  const from12 = addMonthsClamped(today, -12);
  const from24 = addMonthsClamped(today, -24);
  const { dividends, missingRateDates } = listUsdDividends(data, today);
  const inCur = (d: string) => d > from12 && d <= today;
  const inPrev = (d: string) => d > from24 && d <= from12;
  const previous = dividends.filter((d) => inPrev(d.date)).reduce((n, d) => safeAdd(n, pick(d)), 0);
  const usdIds = new Set(data.assets.filter((a) => assetCurrency(a) === 'USD').map((a) => a.id));
  const firstUsd = data.trades
    .filter((t) => usdIds.has(t.assetId) && (t.kind === 'buy' || t.kind === 'sell' || t.kind === 'dividend') && t.date <= today)
    .reduce<string | null>((min, t) => (min === null || t.date < min ? t.date : min), null);
  const historyShort = firstUsd === null || firstUsd > from24;
  const windowMissing = missingRateDates.some((d) => inCur(d) || inPrev(d));
  const changeBps = historyShort || windowMissing ? null : dividendChangeBps(annual, previous);
  const changeNa = changeBps !== null ? null : historyShort ? 'history' : windowMissing ? 'missing-rate' : 'no-previous';

  // รายหุ้น: R25.2 ของหุ้นนั้น (ข้อมูลของหุ้นนั้นเท่านั้น) · ปันผล 12 เดือนจากรายการเดียวกับยอดรวม
  const holdings: DividendHoldingRow[] = [];
  for (const asset of data.assets) {
    if (assetCurrency(asset) !== 'USD') continue;
    const gross = dividends.filter((d) => d.assetId === asset.id && inCur(d.date)).reduce((n, d) => safeAdd(n, pick(d)), 0);
    const sub: InvestmentData = {
      assets: [asset],
      trades: data.trades.filter((t) => t.assetId === asset.id),
      prices: data.prices.filter((p) => p.assetId === asset.id),
      ...(data.fxRates ? { fxRates: data.fxRates } : {}),
      ...(data.fxExchanges ? { fxExchanges: data.fxExchanges } : {}),
    };
    const m = computeDividendMetrics(sub, today);
    // ถืออยู่ ณ วันนี้ (หุ้นที่ขายหมดแล้วและไม่มีปันผลใน 12 เดือนไม่แสดง)
    const held = replayWithFees(toTradesFx(sub.trades.filter((t) => t.date <= today && t.fxRateMicro !== undefined))).position.units > 0n;
    if (gross === 0 && !held) continue;
    holdings.push({ assetId: asset.id, ticker: asset.ticker ?? '', name: asset.name, gross, yieldBps: m.yieldBps, yieldOnCostBps: m.yieldOnCostBps, shareBps: null });
  }
  const anyMissingInWindow = missingRateDates.some(inCur);
  if (!anyMissingInWindow) {
    const shares = new Map(allocateBps(holdings.map((h) => ({ key: h.assetId, weight: h.gross }))).map((s) => [s.key, s.bps]));
    for (const h of holdings) h.shareBps = shares.get(h.assetId) ?? (h.gross === 0 ? 0 : null);
  }
  holdings.sort((a, b) => b.gross - a.gross || a.ticker.localeCompare(b.ticker));

  const keys = lastTwelveMonthKeys(today);
  const byMonth = new Map(keys.map((k) => [k, 0]));
  for (const d of dividends) {
    const k = monthKey(d.date);
    if (byMonth.has(k) && d.date <= today) byMonth.set(k, safeAdd(byMonth.get(k)!, pick(d)));
  }
  const months = keys.map((key) => ({ key, gross: byMonth.get(key)! }));
  const monthsTotal = months.reduce((n, m) => safeAdd(n, m.gross), 0);

  return {
    currency,
    fromExclusive: dm.fromExclusive,
    toInclusive: dm.toInclusive,
    annual,
    monthly: dividendMonthlyAverage(annual),
    incomplete: dm.incomplete,
    changeBps,
    historyShort,
    changeNa,
    yieldBps: dm.yieldBps,
    yieldOnCostBps: dm.yieldOnCostBps,
    holdings,
    months,
    monthsTotal,
  };
}
