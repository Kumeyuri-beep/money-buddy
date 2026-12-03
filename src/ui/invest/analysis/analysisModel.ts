/**
 * โมเดลของแท็บ "วิเคราะห์" · ประกอบผลจากฟังก์ชัน domain เท่านั้น ไม่มีสูตรเงินใหม่ (R24/R25/R17/R20.7)
 *   ตารางถือครอง: buildUsPortfolio · สัดส่วนต่อหุ้น: buildDiversification (ตามสกุลที่แสดง · ตัวเดียวกับแดชบอร์ด) · ผลตอบแทนรายเดือน: computeMonthlyReturns
 *   ปันผล: computeDividendMetrics · แหล่งกำไร: computeProfitSources · เงินสด USD เป็นบาท: convertMinor ที่อัตราล่าสุดที่กรอก
 * ข้อมูลไม่ครบ = null (หน้าจอแสดง "—" หรือการ์ดไม่พร้อม) ห้ามใช้ต้นทุนแทนมูลค่าตลาดและห้ามเดา
 */
import { buildUsPortfolio, type UsPortfolio, type UsStockRow } from '../../../app/usPortfolio';
import { computeDividendMetrics, computeMonthlyReturns, computeProfitSources, type DividendMetrics, type MonthReturn, type ProfitResult } from '../../../domain/invest/metrics';
import type { InvestmentData } from '../../../domain/invest/types';
import type { Account, Entry } from '../../../domain/ledger/types';
import { safeAdd } from '../../../domain/money/safe';
import { buildDashboardView, type DonutSlice } from '../dashboard/dashboardView';
import { buildDiversification } from '../../../app/investDiversification';

export interface AnalysisRow {
  row: UsStockRow;
  /** สัดส่วนตามมูลค่าในสกุลที่แสดง (bps · ตัวเดียวกับการ์ด Portfolio ของแดชบอร์ด) · null = ไม่ได้ถือแล้ว หรือพอร์ตไม่ครบ (ไม่มีราคา/เรต · มีหุ้นผิดพลาด) จึงไม่แบ่งทุกแถว */
  shareBps: number | null;
  /** ลำดับสีของแถบสี 0-6 (ตามลำดับแถว) */
  colorIndex: number;
}

export type MonthCell = { kind: 'none' } | { kind: 'ok'; bps: number } | { kind: 'na'; reason: 'missing' | 'zero-base' };

export interface MonthlyYearRow {
  year: string;
  /** 12 ช่อง ม.ค.-ธ.ค. */
  cells: MonthCell[];
  /** ผลตอบแทนทั้งปี (bps) · null = มีเดือนที่คำนวณไม่ได้ */
  total: number | null;
}

export type CurrencyShares =
  | { kind: 'ok'; shares: DonutSlice[] }
  | { kind: 'none' } // ไม่มีสินทรัพย์ดอลลาร์
  | { kind: 'incomplete' }; // ข้อมูลไม่ครบ (ไม่มีราคา/อัตรา) หรือเงินสดติดลบ จึงแบ่งไม่ได้

export interface AnalysisModel {
  hasStocks: boolean;
  us: UsPortfolio;
  rows: AnalysisRow[];
  /** แถวใหม่สุดก่อน (ปีล่าสุดอยู่บน) */
  monthly: MonthlyYearRow[];
  dividend: DividendMetrics;
  profit: ProfitResult;
  /** ปันผลสะสมสุทธิรวมทุกหุ้น (เซนต์ USD) · ผลบวกของค่าที่ buildUsPortfolio คำนวณแล้ว */
  dividendNetUsdTotal: number | null;
  /** สัดส่วน USD เทียบบาท (มูลค่าตลาด) */
  currencyShares: CurrencyShares;
}

export function buildAnalysisModel(accounts: readonly Account[], entries: readonly Entry[], data: InvestmentData, today: string, currency: 'THB' | 'USD' = 'THB'): AnalysisModel {
  const us = buildUsPortfolio(accounts, entries, data, today);
  const hasStocks = us.rows.length > 0;

  // สัดส่วนตามสกุลที่แสดง ใช้ตัวเดียวกับการ์ด Portfolio ของแดชบอร์ดและหน้า Diversification (เจ้าของสั่ง 3 ธ.ค. 2569)
  //   ไม่ครบ (ไม่มีราคา · ไม่มีเรต · หุ้นผิดพลาด · มูลค่ารวม 0) = ไม่แบ่งทุกแถว ห้ามแบ่งเฉพาะตัวที่มีมูลค่า
  const shareOf = new Map<string, number>();
  try {
    const div = buildDiversification(us, [], currency, 'value');
    if (div.complete) for (const h of div.holdings) if (h.bps !== null) shareOf.set(h.assetId, h.bps);
  } catch {
    shareOf.clear(); // ตัวเลขนอกช่วงปลอดภัย: ไม่แสดงสัดส่วน (ไม่ทำให้หน้าล้ม)
  }
  const rows: AnalysisRow[] = us.rows.map((row, i) => ({ row, shareBps: row.units > 0n ? (shareOf.get(row.assetId) ?? null) : null, colorIndex: i % 7 }));

  const mr = guard(() => computeMonthlyReturns(data, today), { months: [], years: {} });
  const monthly = monthlyRowsOf(mr);
  return {
    hasStocks,
    us,
    rows,
    monthly,
    dividend: guard(() => computeDividendMetrics(data, today), { fromExclusive: today, toInclusive: today, grossThb: 0, netThb: 0, grossUsd: 0, netUsd: 0, yieldBps: null, yieldOnCostBps: null, incomplete: true, loadError: true }),
    profit: guard(() => computeProfitSources(data, today, { strictRate: true }), { complete: false, missing: [], thb: null, usd: null, parts: null, known: null }),
    dividendNetUsdTotal: guard<number | null>(() => us.rows.reduce((n, r) => (r.needsRate || r.error !== undefined ? n : safeAdd(n, r.dividendNetUsd)), 0), null),
    currencyShares: currencySharesOf(accounts, entries, data, today, hasStocks),
  };
}

/** สัดส่วนสกุลเงิน USD เทียบบาท ใช้นิยามเดียวกับแดชบอร์ด (buildDashboardView: เงินสด USD ติดลบหักออกตามเครื่องหมาย wealthSummary) */
function currencySharesOf(accounts: readonly Account[], entries: readonly Entry[], data: InvestmentData, today: string, hasRows: boolean): CurrencyShares {
  if (!hasRows) return { kind: 'none' };
  const slices = guard(() => buildDashboardView(accounts, entries, data, today).currencySlices, null);
  return slices === null ? { kind: 'incomplete' } : { kind: 'ok', shares: slices };
}

/** ตัวเลขใหญ่เกินช่วงปลอดภัย (RangeError) ในส่วนใดส่วนหนึ่ง = ส่วนนั้นใช้ค่าสำรอง ไม่ทำให้ทั้งหน้าล้ม */
function guard<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof RangeError) return fallback;
    throw e;
  }
}

/** ตารางผลตอบแทนรายเดือน (R25.4): แถว = ปี (ใหม่ก่อน) ช่อง ม.ค.-ธ.ค. + ทั้งปี · ใช้ทั้งหน้า Common เดิมและหน้า Growth */
export function monthlyRowsOf(mr: { months: readonly MonthReturn[]; years: Record<string, number | null> }): MonthlyYearRow[] {
  const byYear = new Map<string, MonthCell[]>();
  for (const m of mr.months) {
    const y = m.month.slice(0, 4);
    const cells = byYear.get(y) ?? Array.from({ length: 12 }, (): MonthCell => ({ kind: 'none' }));
    const idx = Number(m.month.slice(5, 7)) - 1;
    cells[idx] = m.bps === null ? { kind: 'na', reason: m.na ?? 'missing' } : { kind: 'ok', bps: m.bps };
    byYear.set(y, cells);
  }
  return [...byYear.keys()]
    .sort()
    .reverse()
    .map((year) => ({ year, cells: byYear.get(year)!, total: mr.years[year] ?? null }));
}
