import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { EntryAlreadySavedError, isNetworkError, saveNewEntry } from '../../src/app/saveEntry';
import { buildInitialLedger } from '../../src/app/setup';
import { hasCode } from '../../src/domain/errors/coded';
import { MoneyDB } from '../../src/storage/db';
import { createDexieRepository } from '../../src/storage/ledgerRepository';
import { storageErrorFrom } from '../../src/storage/supabaseRepository';

/** กันบันทึกซ้ำเมื่อลองใหม่ (ทาง ก. · docs/proposals/offline-entry.md ข้อ 3) · ข้อมูลสมมติ */
let n = 0;
async function setup() {
  const repo = createDexieRepository(new MoneyDB(`save-${++n}-${Math.random().toString(36).slice(2)}`));
  await repo.saveInitialLedger(buildInitialLedger([{ name: 'เงินสด', opening: '1000' }], '2026-11-01'));
  const { accounts } = await repo.loadLedger();
  const wallet = accounts.find((a) => a.type === 'asset')!.id;
  const food = accounts.find((a) => a.type === 'expense')!.id;
  const input = (amount = 12000, over: { memo?: string; date?: string } = {}) => ({
    id: 'e-fixed', date: '2026-11-05', memo: 'กาแฟ', ...over,
    lines: [{ accountId: food, amount }, { accountId: wallet, amount: -amount }],
  });
  const count = async () => (await repo.loadLedger()).entries.filter((e) => e.id === 'e-fixed').length;
  return { repo, input, count };
}

describe('saveNewEntry', () => {
  it('รหัสเดิม เนื้อหาเดิม = สำเร็จ และมีรายการเดียว (ลำดับบรรทัดและเวลาที่สร้างไม่มีผล)', async () => {
    const { repo, input, count } = await setup();
    const first = await saveNewEntry(repo, input());
    const again = await saveNewEntry(repo, { ...input(), lines: [...input().lines].reverse() });
    expect(again).toEqual(first);
    expect(await count()).toBe(1);
  });

  it.each([
    ['ยอด 1 สตางค์', { amount: 12001 }],
    ['หมายเหตุ', { memo: 'ชา' }],
    ['วันที่ (สิ้นเดือน)', { date: '2026-11-30' }],
  ])('รหัสเดิมแต่ต่างที่%s = ไม่เขียนทับ และโยน EntryAlreadySavedError', async (_name, change: { amount?: number; memo?: string; date?: string }) => {
    const { repo, input, count } = await setup();
    const first = await saveNewEntry(repo, input());
    const { amount, ...over } = change;
    await expect(saveNewEntry(repo, input(amount, over))).rejects.toBeInstanceOf(EntryAlreadySavedError);
    expect((await repo.loadLedger()).entries.find((e) => e.id === 'e-fixed')).toEqual(first);
    expect(await count()).toBe(1);
  });

  it('ข้อผิดพลาดอื่น (รวมรหัสซ้ำที่ไม่ใช่คีย์รายการ) ไม่ถูกนับว่าสำเร็จ', async () => {
    const { repo, input } = await setup();
    await saveNewEntry(repo, input());
    for (const error of [
      storageErrorFrom({ code: '23505', message: 'duplicate key value violates unique constraint "assets_pkey"' }),
      storageErrorFrom({ code: '23505', message: 'duplicate key value violates unique constraint "lines_pkey"' }),
      storageErrorFrom({ message: 'TypeError: Failed to fetch' }),
    ]) {
      await expect(saveNewEntry({ ...repo, appendEntry: () => Promise.reject(error) }, input())).rejects.toBe(error);
    }
  });

  it('ยอดเท่ากันแต่คนละกระเป๋า/หมวด = ไม่ถือว่าเหมือน · อ่านกลับล้ม = ไม่ถือว่าสำเร็จ', async () => {
    const { repo, input } = await setup();
    await saveNewEntry(repo, input());
    const other = { ...input(), lines: input().lines.map((l) => ({ ...l, accountId: l.accountId + '-x' })) };
    const error = storageErrorFrom({ code: '23505', message: 'duplicate key value violates unique constraint "entries_pkey"' });
    const dup = { ...repo, appendEntry: () => Promise.reject(error) };
    await expect(saveNewEntry(dup, other)).rejects.toBeInstanceOf(EntryAlreadySavedError);
    const offline = storageErrorFrom({ message: 'TypeError: Failed to fetch' });
    await expect(saveNewEntry({ ...dup, loadLedger: () => Promise.reject(offline) }, input())).rejects.toBe(offline);
  });

  it('ฐานข้อมูลบอกว่ารหัสซ้ำแต่อ่านกลับไม่เจอ = ไม่ถือว่าสำเร็จ', async () => {
    const { repo, input } = await setup();
    const error = storageErrorFrom({ code: '23505', message: 'duplicate key value violates unique constraint "entries_pkey"' });
    await expect(saveNewEntry({ ...repo, appendEntry: () => Promise.reject(error) }, input())).rejects.toBe(error);
  });
});

describe('ตัวแปลง error', () => {
  const code = (e: unknown) => (hasCode(e) ? e.code : undefined);
  it('เฉพาะ "entries_pkey" เป็น store.entryIdExists', () => {
    const of = (name: string) => code(storageErrorFrom({ code: '23505', message: `duplicate key value violates unique constraint "${name}"` }));
    expect(of('entries_pkey')).toBe('store.entryIdExists');
    expect(of('investment_entries_pkey')).toBe('store.dbDuplicate');
  });
  it('เน็ตหลุดทุกเบราว์เซอร์ (Chrome / Firefox / Safari)', () => {
    for (const message of ['TypeError: Failed to fetch', 'TypeError: NetworkError when attempting to fetch resource.', 'TypeError: Load failed']) {
      expect(isNetworkError(storageErrorFrom({ message })), message).toBe(true);
    }
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(storageErrorFrom({ code: '23514', message: 'x' }))).toBe(false);
  });
});
