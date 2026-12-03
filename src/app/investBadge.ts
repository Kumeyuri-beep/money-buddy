/**
 * ป้ายที่หัวโหมดพอร์ต: "อัปเดต <วัน> · อัตรา <฿/$>" (ขั้น 1) · ฟังก์ชันล้วน ไม่มีสูตรเงิน
 * วันที่อัปเดต = วันล่าสุดของราคาที่ใช้อยู่จริง (latestUsablePrice ของแต่ละสินทรัพย์) หรืออัตรา (ก่อนหรือเท่าวันนี้) · อัตราที่แสดง = อัตราล่าสุดตามกติกา latestFxRate (R20.7)
 * ไม่มีราคา/อัตราเลย = บอกตรงๆ ไม่เดา · ราคาอัตโนมัติ (เฟส B) จะมีเวลาละเอียดกว่านี้
 */
import { latestUsablePrice } from '../domain/invest/latestPrice';
import { latestFxRate } from '../domain/invest/portfolioMoney';
import type { InvestmentData } from '../domain/invest/types';
import { formatMicro } from '../domain/money/micro';

export interface InvestBadge {
  /** วันที่ล่าสุดที่กรอกราคาหรืออัตรา (YYYY-MM-DD) · null = ยังไม่มี */
  updatedOn: string | null;
  /** อัตราล่าสุดที่กรอก (บาทต่อ 1 ดอลลาร์ x 10^6) · null = ยังไม่มี */
  rateMicro: number | null;
  /** ข้อความอัตรา เช่น "35.00 ฿/$" หรือ null */
  rateText: string | null;
}

export function buildInvestBadge(data: InvestmentData | null, today: string): InvestBadge {
  if (data === null) return { updatedOn: null, rateMicro: null, rateText: null };
  const fx = latestFxRate(data.fxRates ?? [], today);
  let latest: string | null = fx ? fx.date : null;
  // วันที่ของราคาที่ใช้อยู่จริงของแต่ละสินทรัพย์ (ตัวหาราคากลาง) · ราคาล่าสุด 0/ติดลบ = ไม่มีราคา (R20.7) จึงไม่นับ และไม่ย้อนนับวันที่ราคาเก่าของตัวนั้น
  for (const id of new Set(data.prices.map((p) => p.assetId))) {
    const p = latestUsablePrice(data.prices, id, today);
    if (p !== null && (latest === null || p.date > latest)) latest = p.date;
  }
  let rateText: string | null = null;
  if (fx) {
    const [whole = '0', frac = ''] = formatMicro(fx.rateMicro).split('.');
    rateText = `${whole}.${frac.padEnd(2, '0')} ฿/$`;
  }
  return { updatedOn: latest, rateMicro: fx ? fx.rateMicro : null, rateText };
}
