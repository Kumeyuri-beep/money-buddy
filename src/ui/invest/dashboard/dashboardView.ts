/**
 * มุมมองแดชบอร์ดของโหมดพอร์ต (R17, R20, R23, R24, R25) · ฟังก์ชันล้วน ไม่แตะ DOM/ฐานข้อมูล
 * ไม่มีสูตรเงินใหม่: ทุกตัวเลขมาจาก src/domain/invest (metrics, portfolioMoney, allocation) และ src/app/usPortfolio
 * ที่เพิ่มเองมีเพียง "การรวมยอดต่อเดือน" ของปันผลที่โดเมนแปลงเป็นบาทแล้ว (convertMinor ตัวเดียวกับ metrics.ts) และตัวจัดรูปแบบข้อความจากจำนวนเต็ม
 * ข้อมูลไม่ครบ = null (ห้ามเลขปลอม/ห้ามใช้ 0 แทน)
 */
import { buildUsPortfolio, type UsPortfolio } from '../../../app/usPortfolio';
import { computeDividendMetrics, computeIrr, computeProfitSources, profitPercentBps, type DividendMetrics, type IrrResult, type ProfitResult } from '../../../domain/invest/metrics';
import { allocateBps, groupSmallShares, type AllocationShare } from '../../../domain/invest/allocation';
import { convertMinor } from '../../../domain/invest/fx';
import { wealthSummary } from '../../../domain/invest/portfolioMoney';
import { assetCurrency, type InvestmentData } from '../../../domain/invest/types';
import type { Account, Entry } from '../../../domain/ledger/types';
import { safeAdd, safeSub } from '../../../domain/money/safe';

export type DashCurrency = 'THB' | 'USD';

export interface DonutSlice {
  key: string;
  label: string;
  bps: number;
}

export interface MonthlyDividend {
  /** 1-12 */
  month: number;
  grossThb: number;
  grossUsd: number;
}

export interface SourceRow {
  key: 'priceUnrealized' | 'priceRealized' | 'options' | 'dividendGross' | 'fx' | 'feesAndTax';
  label: string;
  /** null = แสดง "—" (เช่น ค่าเงินในมุมมอง USD) */
  value: number | null;
  /** เหตุที่เป็น "—": usd = ไม่ใช้ในมุมมอง USD · price = หุ้นที่ถืออยู่ขาดราคา · rate = มุมมองบาทขาดอัตราล่าสุด (ราคาครบ) · priceRate = มุมมองบาทขาดทั้งราคาและอัตราล่าสุด */
  why?: 'usd' | 'price' | 'rate' | 'priceRate';
}

export interface DashboardView {
  /** ยังไม่มีหุ้นสหรัฐเลย → ทุกการ์ดแสดง empty state */
  empty: boolean;
  holding: boolean;
  /** มูลค่าตลาดของที่ถืออยู่ · null = ไม่ครบ (ไม่มีราคา/อัตรา) */
  valueThb: number | null;
  valueUsd: number | null;
  /** เงินลงทุน = ต้นทุนของที่ยังถืออยู่ (รวมค่าธรรมเนียม) */
  /** null = มีหุ้นที่ขาดเรต ต้นทุนไม่ครบ (ไม่รวมบางส่วน) */
  costThb: number | null;
  costUsd: number | null;
  profit: ProfitResult;
  /** กำไรรวมเป็น bps ÷ ต้นทุนที่ยังถืออยู่ (R24.5) · null = ไม่คำนวณ (ต้นทุน 0 หรือข้อมูลไม่ครบ) */
  profitPctThb: number | null;
  profitPctUsd: number | null;
  dividend: DividendMetrics;
  irr: IrrResult;
  fxText: { rateMicro: number; stale: boolean; days: number } | null;
  stockSlices: DonutSlice[];
  /** null = แบ่งตามสกุลไม่ได้ (ข้อมูลไม่ครบ) */
  currencySlices: DonutSlice[] | null;
  monthly: MonthlyDividend[];
  /** true = มีปันผล USD ที่ไม่มีเรต ไม่ถูกรวมในกราฟรายเดือน (R26) */
  monthlyIncomplete: boolean;
  /** พอร์ตหุ้นสหรัฐ (ใช้สร้างตาราง Holdings) */
  us: UsPortfolio;
  /** มูลค่ารวมเป็นสตางค์แยกส่วน USD/บาท (ใช้ในมุมมอง Currency) · null = แบ่งไม่ได้ */
  currencyParts: { usdThb: number; thbThb: number; totalThb: number } | null;
}

const LABEL_OTHER = 'Other';

function sliceLabels(us: UsPortfolio): DonutSlice[] {
  return us.allocation.map((s: AllocationShare) => ({
    key: s.key,
    label: s.key === 'other' ? LABEL_OTHER : us.rows.find((r) => r.assetId === s.key)?.ticker || s.key,
    bps: s.bps,
  }));
}

/** ปันผลรายเดือนของปีที่ today อยู่ (ก่อนภาษี · ถึงวันนี้) · อัตราวันปันผลของแต่ละรายการ (R20) */
export function monthlyDividends(data: InvestmentData, today: string): MonthlyDividend[] {
  const year = today.slice(0, 4);
  const months: MonthlyDividend[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, grossThb: 0, grossUsd: 0 }));
  const usdIds = new Set(data.assets.filter((a) => assetCurrency(a) === 'USD').map((a) => a.id));
  for (const t of data.trades) {
    if (t.kind !== 'dividend' || !usdIds.has(t.assetId) || t.fxRateMicro === undefined) continue;
    if (t.date.slice(0, 4) !== year || t.date > today) continue;
    const m = months[Number(t.date.slice(5, 7)) - 1];
    if (!m) continue;
    const gross = t.amount ?? 0;
    m.grossUsd = safeAdd(m.grossUsd, gross);
    m.grossThb = safeAdd(m.grossThb, convertMinor(gross, t.fxRateMicro));
  }
  return months;
}

export function buildDashboardView(accounts: readonly Account[], entries: readonly Entry[], data: InvestmentData, today: string): DashboardView {
  const us = buildUsPortfolio(accounts, entries, data, today);
  const held = us.rows.filter((r) => r.units > 0n);
  const holding = held.length > 0;
  const valueThb = holding ? (held.every((r) => r.valueThb !== null) ? us.totals.valueThb : null) : 0;
  const valueUsd = holding ? (held.every((r) => r.valueUsd !== null) ? us.totals.valueUsd : null) : 0;
  // มีแถวขาดเรต: ต้นทุนไม่ครบทั้งสองสกุล → null (ไม่รวมบางส่วน · R26)
  const costIncomplete = us.rows.some((r) => r.needsRate);
  const costUsd = costIncomplete ? null : us.rows.reduce((n, r) => safeAdd(n, r.costUsd), 0);
  const costThb = costIncomplete ? null : us.totals.costThb;

  let currencySlices: DonutSlice[] | null = null;
  let currencyParts: { usdThb: number; thbThb: number; totalThb: number } | null = null;
  if (us.fx !== null && us.totals.complete && us.rows.length > 0) {
    const w = wealthSummary(accounts, entries, data, today);
    if (!w.incomplete) {
      // เงินสด USD แปลงทีละบัญชี ด้วยเครื่องหมายเดียวกับ wealthSummary (ติดลบ = หักออก) เพื่อให้ USD + บาท = เงินลงทุนรวมพอดี
      let usdPart = us.totals.valueThb;
      for (const c of us.cash) {
        if (c.cents === 0) continue;
        usdPart = safeAdd(usdPart, c.cents > 0 ? convertMinor(c.cents, us.fx.rateMicro) : -convertMinor(-c.cents, us.fx.rateMicro));
      }
      const thbPart = safeSub(w.investmentThb, usdPart);
      if (usdPart >= 0 && thbPart >= 0) {
        const shares = allocateBps([
          { key: 'USD', weight: usdPart },
          { key: 'THB', weight: thbPart },
        ]);
        currencyParts = { usdThb: usdPart, thbThb: thbPart, totalThb: w.investmentThb };
        currencySlices = groupSmallShares(shares, 6).map((s) => ({ key: s.key, label: s.key === 'USD' ? 'US dollar (USD)' : 'Thai baht (THB)', bps: s.bps }));
      }
    }
  }

  const profit = computeProfitSources(data, today, { strictRate: true });
  return {
    empty: us.rows.length === 0,
    holding,
    valueThb,
    valueUsd,
    costThb,
    costUsd,
    profit,
    profitPctThb: profitPercentBps(profit.thb && costThb !== null ? profit.thb.total : null, costThb ?? 0),
    profitPctUsd: profitPercentBps(profit.usd && costUsd !== null ? profit.usd.total : null, costUsd ?? 0),
    dividend: computeDividendMetrics(data, today),
    irr: computeIrr(data, today),
    fxText: us.fx ? { rateMicro: us.fx.rateMicro, stale: us.fx.stale, days: us.fx.days } : null,
    stockSlices: sliceLabels(us),
    currencySlices,
    monthly: monthlyDividends(data, today),
    monthlyIncomplete: us.missingRate.some((m) => m.kind === 'dividend'),
    us,
    currencyParts,
  };
}

/**
 * 6 แหล่งกำไรตามสกุลที่เลือก
 * ขาดราคา/อัตราล่าสุด: แหล่งที่ไม่ใช้ราคาปัจจุบันยังแสดง (profit.known) · กำไรจากราคายังไม่ขาย/ผลค่าเงิน = null why price (เจ้าของสั่ง 3 ธ.ค. 2569)
 * null = ไม่มีตัวเลขเลย (มีรายการไม่มีเรต)
 */
export function profitSourceRows(profit: ProfitResult, currency: DashCurrency): SourceRow[] | null {
  const full = currency === 'THB' ? profit.thb : profit.usd;
  if (full === null) {
    if (profit.known === null) return null;
    const k = currency === 'THB' ? profit.known.thb : profit.known.usd;
    // มุมมองบาท: ถ้ามุมมอง USD คำนวณได้ แปลว่าราคาครบ สิ่งที่ขาดคืออัตราล่าสุด · ถ้าขาดราคาและไม่มีอัตราล่าสุดด้วย บอกทั้งสองอย่าง
    const noFx = profit.missing.some((m) => m.kind === 'fx');
    const why: SourceRow['why'] = currency !== 'THB' ? 'price' : profit.usd !== null ? 'rate' : noFx ? 'priceRate' : 'price';
    return [
      { key: 'priceUnrealized', label: 'Price gain (unsold)', value: null, why },
      { key: 'priceRealized', label: 'Price gain (sold)', value: k.priceRealized },
      { key: 'options', label: 'Options', value: k.options },
      { key: 'dividendGross', label: 'Dividends (before tax)', value: k.dividendGross },
      { key: 'fx', label: 'Currency effect', value: null, why: currency === 'THB' ? why : 'usd' },
      { key: 'feesAndTax', label: 'Fees and tax withheld', value: k.feesAndTax },
    ];
  }
  if (currency === 'THB') {
    const s = full as NonNullable<ProfitResult['thb']>;
    return [
      { key: 'priceUnrealized', label: 'Price gain (unsold)', value: s.priceUnrealized },
      { key: 'priceRealized', label: 'Price gain (sold)', value: s.priceRealized },
      { key: 'options', label: 'Options', value: s.options },
      { key: 'dividendGross', label: 'Dividends (before tax)', value: s.dividendGross },
      { key: 'fx', label: 'Currency effect', value: s.fx },
      { key: 'feesAndTax', label: 'Fees and tax withheld', value: s.feesAndTax },
    ];
  }
  const s = profit.usd;
  if (s === null) return null;
  return [
    { key: 'priceUnrealized', label: 'Price gain (unsold)', value: s.priceUnrealized },
    { key: 'priceRealized', label: 'Price gain (sold)', value: s.priceRealized },
    { key: 'options', label: 'Options', value: s.options },
    { key: 'dividendGross', label: 'Dividends (before tax)', value: s.dividendGross },
    { key: 'fx', label: 'Currency effect', value: null, why: 'usd' },
    { key: 'feesAndTax', label: 'Fees and tax withheld', value: s.feesAndTax },
  ];
}

/** ความยาวแถบเป็น % จำนวนเต็ม 0-100 เทียบค่าสัมบูรณ์สูงสุด (แสดงผลอย่างเดียว · BigInt กันเกินช่วง) */
export function barPercent(value: number, maxAbs: number): number {
  if (maxAbs <= 0) return 0;
  const p = Number((BigInt(Math.abs(value)) * 100n) / BigInt(maxAbs));
  return Math.min(100, p);
}

/** bps → "3.55%" / "-1.2%" ด้วยจำนวนเต็มล้วน (ไม่ใช้ float) · showPlus ใส่ "+" นำหน้าค่าบวก */
export function bpsText(bps: number, showPlus = false): string {
  if (!Number.isSafeInteger(bps)) throw new RangeError('bps ต้องเป็นจำนวนเต็ม');
  const neg = bps < 0;
  const abs = Math.abs(bps);
  const whole = (abs - (abs % 100)) / 100;
  const frac = abs % 100;
  const fracText = frac === 0 ? '' : `.${String(frac).padStart(2, '0').replace(/0$/, '')}`;
  return `${neg ? '−' : showPlus && abs > 0 ? '+' : ''}${whole}${fracText}%`;
}

export const THAI_MONTH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'] as const;
