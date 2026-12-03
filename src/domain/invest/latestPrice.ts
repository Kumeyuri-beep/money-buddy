/**
 * ราคาล่าสุดที่ใช้ได้ของสินทรัพย์ ณ วัน asOf (R20.7 · เจ้าของสั่ง 3 ธ.ค. 2569)
 * - เลือกราคาที่ลงวันล่าสุดซึ่งไม่เกิน asOf (ราคาที่ลงวันอนาคตไม่ถูกใช้)
 * - ถ้าราคาล่าสุดเป็น 0 หรือติดลบ = **ไม่มีราคา** (null) ห้ามย้อนไปใช้ราคาก่อนหน้า และห้ามนับเป็นมูลค่า 0
 * ฟังก์ชันล้วน ไม่แตะ DOM/ฐานข้อมูล
 */
import type { AssetPrice } from './types';

export function latestUsablePrice(prices: readonly AssetPrice[], assetId: string, asOf: string): { date: string; priceMicro: number } | null {
  let best: AssetPrice | null = null;
  for (const p of prices) if (p.assetId === assetId && p.date <= asOf && (best === null || p.date > best.date)) best = p;
  if (best === null || !(best.priceMicro > 0)) return null;
  return { date: best.date, priceMicro: best.priceMicro };
}
