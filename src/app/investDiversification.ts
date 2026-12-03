/**
 * หน้า Analytics · Diversification (แบบร่าง docs/design/invest-v2/11-analytics-diversification) · ฟังก์ชันล้วน ไม่แตะ DOM/ฐานข้อมูล
 * ไม่มีสูตรเงินใหม่ (R17): มูลค่า/ต้นทุนมาจาก buildUsPortfolio · สัดส่วนจาก allocateBps · น้ำหนัก = ยอดในสกุลที่แสดง (R26: มุมมอง $ ใช้เซนต์ต้นทาง ไม่ต้องใช้เรต)
 *   สัดส่วนในมุมมอง ฿ กับ $ จึงต่างกันได้ (ต้นทุนบาทใช้เรตวันซื้อ) · ยอดของกลุ่ม = ผลบวกยอดของแต่ละแถว (R26) · เหตุผล docs/decisions/2026-12-03-diversification-weights.md
 * "Buy in" = แบ่งตามต้นทุนของที่ยังถืออยู่แทนมูลค่าตลาด · ข้อมูลไม่ครบ (ไม่มีราคา/เรต) = สัดส่วน null ห้ามใช้ต้นทุนแทนมูลค่า (R20.7)
 * Sector มาจากที่ผู้ใช้ใส่เอง (ไม่ใส่ = Not set) · ประเทศ/ภูมิภาคดูจากตลาดที่ซื้อ (NYSE/NASDAQ = สหรัฐ · อื่นๆ = Unknown)
 */
import { allocateBps } from '../domain/invest/allocation';
import type { Asset } from '../domain/invest/types';
import { safeAdd } from '../domain/money/safe';
import { stocksWithoutPrice, type UsPortfolio } from './usPortfolio';

export type DiversificationBasis = 'value' | 'cost';
export type DiversificationGroup = 'sector' | 'class' | 'currency' | 'region' | 'country';
export const DIVERSIFICATION_GROUPS: readonly { id: DiversificationGroup; label: string; title: string }[] = [
  { id: 'sector', label: 'Sectors', title: 'Economy sectors' },
  { id: 'class', label: 'Classes', title: 'Asset classes' },
  { id: 'currency', label: 'Currencies', title: 'Currencies' },
  { id: 'region', label: 'Regions', title: 'Regions' },
  { id: 'country', label: 'Countries', title: 'Countries' },
];

export interface DiversificationHolding {
  assetId: string;
  ticker: string;
  name: string;
  /** มูลค่าหรือต้นทุน (ตาม basis) ในสกุลที่แสดง · null = ไม่มีราคา/เรต */
  amount: number | null;
  bps: number | null;
}
export interface DiversificationSlice {
  key: string;
  label: string;
  amount: number | null;
  bps: number | null;
  tickers: string[];
}
export interface DiversificationView {
  basis: DiversificationBasis;
  /** เหตุผลที่ไม่ครบ · null = ครบ */
  incompleteReason: 'missing' | 'zero' | null;
  /** มีหุ้นที่ถืออยู่อย่างน้อยหนึ่งตัวที่ใส่ sector (ไม่มีเลย = หน้าเปิดแท็บ Classes ก่อน) */
  hasSector: boolean;
  /** ชื่อย่อหุ้นที่ถืออยู่แต่ไม่มีราคา (ราคา 0 = ไม่มีราคา) · ใช้บอกผู้ใช้ว่าต้องกรอกราคาตัวไหน */
  noPrice: string[];
  /** ทุกหุ้นที่ถือมีมูลค่า/ต้นทุนครบ (สัดส่วนคำนวณได้) */
  complete: boolean;
  total: number | null;
  holdings: DiversificationHolding[];
  groups: Record<DiversificationGroup, DiversificationSlice[]>;
}

const US_EXCHANGES = new Set(['NYSE', 'NASDAQ']);
const CLASS_LABEL: Record<Asset['kind'], string> = { stock: 'Stocks', fund: 'Funds', other: 'Other' };

function groupKey(group: DiversificationGroup, asset: Asset | undefined): string {
  switch (group) {
    case 'sector':
      return asset?.sector?.trim() || 'Not set';
    case 'class':
      return asset ? CLASS_LABEL[asset.kind] : 'Other';
    case 'currency':
      return 'US Dollar (USD)';
    case 'region':
      return asset?.exchange && US_EXCHANGES.has(asset.exchange) ? 'North America' : 'Unknown';
    case 'country':
      return asset?.exchange && US_EXCHANGES.has(asset.exchange) ? 'United States' : 'Unknown';
  }
}

export function buildDiversification(us: UsPortfolio, assets: readonly Asset[], currency: 'THB' | 'USD', basis: DiversificationBasis): DiversificationView {
  // แถวที่คำนวณผิดพลาด (error) อาจมี units = 0 ต้องอยู่ในรายการเพื่อทำให้ "ไม่ครบ" ไม่ใช่หายไปเงียบๆ
  const held = us.rows.filter((r) => r.units > 0n || r.error !== undefined);
  const assetOf = new Map(assets.map((a) => [a.id, a]));
  const rows = held.map((r) => {
    const ok = !r.needsRate && r.error === undefined;
    const amount = !ok ? null : basis === 'value' ? (currency === 'THB' ? r.valueThb : r.valueUsd) : currency === 'THB' ? r.costThb : r.costUsd;
    return { r, weight: amount, amount };
  });
  // รายการ USD ที่ไม่มีเรต (หุ้นนั้นอาจหลุดจากหน่วยที่ถือ) = ไม่ครบ ไม่แบ่งสัดส่วนจากส่วนที่เหลือเงียบๆ (R26)
  const priced = rows.length > 0 && us.missingRate.length === 0 && rows.every((x) => x.weight !== null && x.amount !== null);
  const shares = priced ? allocateBps(rows.map((x) => ({ key: x.r.assetId, weight: x.weight as number }))) : [];
  const complete = priced && shares.length > 0;
  const bpsOf = new Map(shares.map((s) => [s.key, s.bps]));

  const holdings: DiversificationHolding[] = rows
    .map((x) => ({ assetId: x.r.assetId, ticker: x.r.ticker, name: x.r.name, amount: x.amount, bps: complete ? (bpsOf.get(x.r.assetId) ?? 0) : null }))
    .sort((a, b) => (b.bps ?? -1) - (a.bps ?? -1) || (b.amount ?? -1) - (a.amount ?? -1) || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0));
  const total = complete ? rows.reduce((n, x) => safeAdd(n, x.amount as number), 0) : null;

  const groups = {} as Record<DiversificationGroup, DiversificationSlice[]>;
  for (const { id } of DIVERSIFICATION_GROUPS) {
    const byKey = new Map<string, { weight: number; amount: number; tickers: string[] }>();
    for (const x of rows) {
      const key = groupKey(id, assetOf.get(x.r.assetId));
      const g = byKey.get(key) ?? { weight: 0, amount: 0, tickers: [] };
      if (complete) {
        g.weight = safeAdd(g.weight, x.weight as number);
        g.amount = safeAdd(g.amount, x.amount as number);
      }
      g.tickers.push(x.r.ticker);
      byKey.set(key, g);
    }
    const gShares = complete ? new Map(allocateBps([...byKey].map(([key, g]) => ({ key, weight: g.weight }))).map((s) => [s.key, s.bps])) : null;
    groups[id] = [...byKey]
      .map(([key, g]) => ({ key, label: key, amount: complete ? g.amount : null, bps: gShares ? (gShares.get(key) ?? 0) : null, tickers: g.tickers.sort() }))
      .sort((a, b) => (b.bps ?? -1) - (a.bps ?? -1) || (a.key === 'Not set' || a.key === 'Unknown' ? 1 : 0) - (b.key === 'Not set' || b.key === 'Unknown' ? 1 : 0) || a.key.localeCompare(b.key));
  }
  const incompleteReason = complete ? null : priced ? 'zero' : 'missing';
  const hasSector = rows.some((x) => (assetOf.get(x.r.assetId)?.sector?.trim() ?? '') !== '');
  return { basis, incompleteReason, hasSector, noPrice: stocksWithoutPrice(us), complete, total, holdings, groups };
}
