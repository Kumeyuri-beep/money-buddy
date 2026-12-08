import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { canSeeLegacy, compareLegacy, deleteLegacyData, LegacyChangedError, deleteReady, legacyBackup, readLegacy } from '../../src/app/localLegacy';
import { parseBackup } from '../../src/domain/backup/parseBackup';
import type { Account, Entry } from '../../src/domain/ledger/types';
import { MoneyDB } from '../../src/storage/db';

// ข้อมูลสมมติทั้งหมด · ใช้ฐานจำลองชื่อสุ่ม ไม่แตะฐาน 'money-buddy'
const wallet: Account = { id: 'w', type: 'asset', name: 'เงินสด', currency: 'THB' };
const food: Account = { id: 'f', type: 'expense', name: 'อาหาร', currency: 'THB' };
const entry = (id: string, over: Partial<Entry> = {}): Entry => ({
  id,
  date: '2026-11-05',
  memo: 'ข้าว',
  source: 'manual',
  lines: [{ accountId: 'f', amount: 6500 }, { accountId: 'w', amount: -6500 }],
  ...over,
});

const opened: MoneyDB[] = [];
async function simDb(entries: Entry[] = [entry('e1')], owner?: string): Promise<MoneyDB> {
  const db = new MoneyDB(`legacy-sim-${Math.random()}`);
  opened.push(db);
  await db.accounts.bulkAdd([wallet, food]);
  await db.entries.bulkAdd(entries);
  if (owner) await db.meta.put({ key: 'ownerUserId', value: owner });
  return db;
}
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.delete()));
});

describe('ใครเห็นปุ่ม (ทาง ค.)', () => {
  it('ไม่มีเจ้าของ หรือเจ้าของตรงกัน = เห็น · เจ้าของเป็นคนอื่น = ไม่เห็น', () => {
    expect(canSeeLegacy(null, 'u1')).toBe(true);
    expect(canSeeLegacy('u1', 'u1')).toBe(true);
    expect(canSeeLegacy('u2', 'u1')).toBe(false);
  });
});

describe('อ่านข้อมูลเก่า', () => {
  it('ฐานว่าง = ไม่มีอะไรให้ลบ', async () => {
    const db = new MoneyDB(`legacy-sim-${Math.random()}`);
    opened.push(db);
    expect(await readLegacy(db, 'u1')).toBeNull();
  });
  it('มีข้อมูล = คืนบัญชี รายการ บิล', async () => {
    const data = await readLegacy(await simDb(), 'u1');
    expect(data?.entries.map((e) => e.id)).toEqual(['e1']);
    expect(data?.accounts).toHaveLength(2);
  });
  it('เหลือแค่สำเนาก่อนอัปเกรด ก็ยังนับว่ามีข้อมูลเก่า', async () => {
    const db = new MoneyDB(`legacy-sim-${Math.random()}`);
    opened.push(db);
    await db.meta.put({ key: 'snapshot:v1', value: { accounts: [wallet], entries: [] } });
    expect(await readLegacy(db, 'u1')).not.toBeNull();
  });
  it('เจ้าของเป็นคนอื่น = null', async () => {
    expect(await readLegacy(await simDb([entry('e1')], 'u2'), 'u1')).toBeNull();
  });
});

describe('เทียบกับบนเว็บทีละรหัสรายการ', () => {
  const local = { accounts: [wallet, food], entries: [entry('e1'), entry('e2'), entry('e3')], bills: [] };
  it('นับรายการที่ไม่พบ และรายการที่วันที่/หมายเหตุ/บรรทัดเงินไม่ตรง', () => {
    const web = { accounts: [wallet], entries: [entry('e1'), entry('e2', { memo: 'อื่น' }), entry('x1'), entry('x2')], bills: [] };
    expect(compareLegacy(local, web)).toEqual({
      accounts: { local: 2, web: 1 },
      entries: { local: 3, web: 4 },
      bills: { local: 0, web: 0 },
      missing: 1,
      different: 1,
    });
  });
  it('สลับลำดับบรรทัดเงินไม่นับว่าไม่ตรง · ยอดต่างนับ', () => {
    const swapped = entry('e1', { lines: [...entry('e1').lines].reverse() });
    const changed = entry('e2', { lines: [{ accountId: 'f', amount: 1 }, { accountId: 'w', amount: -1 }] });
    const r = compareLegacy(local, { accounts: [], entries: [swapped, changed, entry('e3', { date: '2026-11-06' })], bills: [] });
    expect([r.missing, r.different]).toEqual([0, 2]);
  });
});

describe('ปุ่มลบกดได้เมื่อไร', () => {
  it('ต้องเทียบกับเว็บได้ + ดาวน์โหลดสำรองแล้ว + ติ๊กยืนยัน (ทุกกรณี)', () => {
    const ok = { compared: true, downloaded: true, acknowledged: true };
    expect(deleteReady(ok)).toBe(true);
    for (const key of ['compared', 'downloaded', 'acknowledged'] as const) expect(deleteReady({ ...ok, [key]: false }), key).toBe(false);
  });
});

describe('ไฟล์สำรอง', () => {
  it('แนบค่าตั้งค่าดิบ (ช่องที่แอปรุ่นนี้ไม่รู้จักไม่หายจากไฟล์)', async () => {
    const db = await simDb();
    await db.meta.put({ key: 'settings', value: { oldField: 1 } });
    expect(JSON.parse((await legacyBackup(db)).json).rawSettings).toEqual({ oldField: 1 });
  });
  it('นำเข้ากลับได้ และแนบสำเนาก่อนอัปเกรดไปด้วย', async () => {
    const db = await simDb();
    await db.meta.put({ key: 'snapshot:v1', value: { takenAt: 'x', entries: [] } });
    const file = await legacyBackup(db, new Date('2026-12-08T03:00:00Z'));
    expect(file.filename).toBe('money-buddy-backup-2026-12-08.json');
    expect(JSON.parse(file.json).preUpgradeCopy).toEqual({ takenAt: 'x', entries: [] });
    const parsed = parseBackup(file.json, '2026-12-08');
    expect(parsed.ok).toBe(true);
  });
});

describe('ลบ', () => {
  it('ล้างทุกตารางรวมสำเนาก่อนอัปเกรด', async () => {
    const db = await simDb([entry('e1')], 'u1');
    await db.meta.put({ key: 'snapshot:v1', value: {} });
    await deleteLegacyData(db, 'u1', (await legacyBackup(db)).fingerprint);
    expect([await db.accounts.count(), await db.entries.count(), await db.bills.count(), await db.meta.count()]).toEqual([0, 0, 0, 0]);
  });
  it('เจ้าของเป็นคนอื่น = ไม่ลบอะไร', async () => {
    const db = await simDb([entry('e1')], 'u2');
    await expect(deleteLegacyData(db, 'u1', 'x')).rejects.toThrow('บัญชีอื่น');
    expect(await db.entries.count()).toBe(1);
  });
  it('ข้อมูลในเครื่องเปลี่ยนหลังดาวน์โหลดสำรอง = ไม่ลบ', async () => {
    const db = await simDb();
    const file = await legacyBackup(db);
    await db.entries.add(entry('e2'));
    await expect(deleteLegacyData(db, 'u1', file.fingerprint)).rejects.toBeInstanceOf(LegacyChangedError);
    expect(await db.entries.count()).toBe(2);
  });
});
