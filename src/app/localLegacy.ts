import type { Bill } from '../domain/bills/types';
import type { Account, Entry } from '../domain/ledger/types';
import type { MoneyDB } from '../storage/db';
import { getLocalOwner } from '../storage/localOwner';
import { exportSnapshot, resetAll } from '../storage/repository';
import { thaiIsoDate } from './dates';

/**
 * ข้อมูลเก่าในเบราว์เซอร์นี้ (Dexie) ที่ผู้ใช้สั่งลบเอง (docs/proposals/delete-local-legacy-data.md · ทาง ค.)
 * ไม่มีการลบอัตโนมัติ · ไม่แตะข้อมูลบนเว็บ
 */
export interface LegacyData {
  accounts: Account[];
  entries: Entry[];
  bills: Bill[];
}

const PRE_UPGRADE_KEY = 'snapshot:v1';

/** ไม่มีเจ้าของ หรือเจ้าของคือผู้ใช้คนนี้ · ของบัญชีอื่นห้ามเห็นและห้ามลบ */
export function canSeeLegacy(owner: string | null, userId: string): boolean {
  return owner === null || owner === userId;
}

/** null = ไม่มีข้อมูลเก่า หรือเป็นของบัญชีอื่น (ไม่ต้องแสดงอะไร) */
export async function readLegacy(db: MoneyDB, userId: string): Promise<LegacyData | null> {
  if (!canSeeLegacy(await getLocalOwner(db), userId)) return null;
  const [accounts, entries, bills, copy] = await Promise.all([db.accounts.toArray(), db.entries.toArray(), db.bills.toArray(), db.meta.get(PRE_UPGRADE_KEY)]);
  if (accounts.length === 0 && entries.length === 0 && bills.length === 0 && !copy) return null;
  return { accounts, entries, bills };
}

export interface LegacyComparison {
  accounts: { local: number; web: number };
  entries: { local: number; web: number };
  bills: { local: number; web: number };
  /** รายการในเครื่องที่ไม่พบรหัสนี้บนเว็บ */
  missing: number;
  /** พบรหัส แต่วันที่ หมายเหตุ หรือบรรทัดเงินไม่ตรง */
  different: number;
}

const contentKey = (e: Entry): string => JSON.stringify([e.date, e.memo, e.lines.map((l) => `${l.accountId}:${l.amount}`).sort()]);

export function compareLegacy(local: LegacyData, web: LegacyData): LegacyComparison {
  const onWeb = new Map(web.entries.map((e) => [e.id, e] as const));
  let missing = 0;
  let different = 0;
  for (const e of local.entries) {
    const other = onWeb.get(e.id);
    if (!other) missing++;
    else if (contentKey(other) !== contentKey(e)) different++;
  }
  return {
    accounts: { local: local.accounts.length, web: web.accounts.length },
    entries: { local: local.entries.length, web: web.entries.length },
    bills: { local: local.bills.length, web: web.bills.length },
    missing,
    different,
  };
}

/** บังคับดาวน์โหลดสำรองก่อนลบทุกครั้ง (เจ้าของสั่ง 8 ธ.ค. 2569) */
export function deleteReady(state: { compared: boolean; downloaded: boolean; acknowledged: boolean }): boolean {
  return state.compared && state.downloaded && state.acknowledged;
}

/** ไฟล์สำรองของข้อมูลที่จะถูกลบ (นำเข้ากลับได้) · สำเนาก่อนอัปเกรดแนบในช่อง preUpgradeCopy (ตัวนำเข้าข้ามช่องนี้) */
export async function legacyBackup(db: MoneyDB, now: Date = new Date()): Promise<{ filename: string; json: string; fingerprint: string }> {
  const fingerprint = await fingerprintOf(db); // จดก่อนอ่านไฟล์: เขียนแทรกระหว่างนี้จะทำให้ไม่ตรงและไม่ลบ
  const snapshot = await exportSnapshot(db, now);
  const [copy, settings] = await Promise.all([db.meta.get(PRE_UPGRADE_KEY), db.meta.get('settings')]);
  return {
    filename: `money-buddy-backup-${thaiIsoDate(now)}.json`,
    // ช่องที่เกินมา (ตัวนำเข้าข้าม): ค่าตั้งค่าดิบ และสำเนาก่อนอัปเกรด
    json: JSON.stringify({ ...snapshot, ...(settings ? { rawSettings: settings.value } : {}), ...(copy ? { preUpgradeCopy: copy.value } : {}) }, null, 2),
    fingerprint,
  };
}

const fingerprintOf = async (db: MoneyDB): Promise<string> =>
  JSON.stringify(await Promise.all([db.accounts.toArray(), db.entries.toArray(), db.bills.toArray(), db.meta.toArray()]));

export class LegacyChangedError extends Error {}

/** ล้างทุกตารางของฐานในเครื่อง · ตรวจเจ้าของ ตรวจว่ายังตรงกับไฟล์สำรอง และล้าง อยู่ในธุรกรรมเดียว (ล้ม = ไม่มีอะไรหาย) */
export async function deleteLegacyData(db: MoneyDB, userId: string, backupFingerprint: string): Promise<void> {
  await db.transaction('rw', db.accounts, db.entries, db.bills, db.meta, async () => {
    if (!canSeeLegacy(await getLocalOwner(db), userId)) throw new Error('ข้อมูลที่เก็บในเครื่องนี้เป็นของบัญชีอื่น');
    if ((await fingerprintOf(db)) !== backupFingerprint) throw new LegacyChangedError('ข้อมูลในเครื่องเปลี่ยนหลังดาวน์โหลดสำรอง');
    await resetAll(db);
  });
}
