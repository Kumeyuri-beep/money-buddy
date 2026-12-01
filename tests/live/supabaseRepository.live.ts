import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { buildInitialLedger } from '../../src/app/setup';
import { PRIVACY_POLICY_VERSION } from '../../src/domain/privacy/policy';
import { SettingsConflictError, StorageError } from '../../src/storage/repository';
import { accountRpc } from '../../src/storage/expectedUser';
import { createSupabaseRepository } from '../../src/storage/supabaseRepository';
import { AccountChangedError, type LedgerRepository } from '../../src/storage/ledgerRepository';
import { deleteMyAccount } from '../../src/app/account';
import { describeRepositoryContract } from '../unit/repositoryContract';
import { loadAdmin } from '../../scripts/lib/admin.mjs';
import { asWebClient, authErrorText, liveClientOptions, liveOptionsFor, wipeUserTables } from './liveHelpers';

/**
 * M2-C2/M2-F: เทสต์สัญญาชุดเดียวกับ Dexie รันกับ Supabase จริง + เทสต์แยกข้อมูลระหว่างผู้ใช้ 2 คน (RLS)
 * รัน: npm run admin:live-contract (เครื่องเจ้าของ) · ผู้ใช้ทดสอบถูกสร้างและลบอัตโนมัติ
 */
const live = inject('liveUsers');
const sessions = new Map<string, { client: SupabaseClient; id: string }>();

async function signedIn(index: number): Promise<{ client: SupabaseClient; id: string }> {
  const user = live.users[index]!;
  const cached = sessions.get(user.email);
  if (cached) return cached;
  const client = createClient(live.url, live.anonKey, liveOptionsFor(user.id));
  const { data, error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error || !data.user) throw new Error('ล็อกอินผู้ใช้ทดสอบไม่สำเร็จ: ' + authErrorText(error));
  const session = { client, id: data.user.id };
  sessions.set(user.email, session);
  return session;
}

// ล้างข้อมูลของผู้ใช้ทดสอบด้วยสิทธิ์ผู้ดูแล (เฉพาะในชุดทดสอบนี้) เพื่อไม่ให้ชน rate limit ของ reset_my_ledger (5 ครั้ง/15 นาที)
// rate limit ของ production ไม่ถูกลด · ชุดนี้เรียก resetAll จริงแค่ 2 ครั้งต่อรอบ เพื่อทดสอบเส้นทางนั้นเอง
const admin = loadAdmin().client;
async function wipe(index: number): Promise<void> {
  const { id } = await signedIn(index);
  await wipeUserTables(admin, id, ['entries', 'bills', 'accounts', 'settings']);
}

async function repoFor(index: number): Promise<LedgerRepository> {
  const { client, id } = await signedIn(index);
  return createSupabaseRepository(asWebClient(client), id, { getPasswordForReset: async () => live.users[index]!.password });
}

// ผู้ใช้ A: ทุกเทสต์เริ่มจากสมุดว่าง
describeRepositoryContract('Supabase (จริง)', async () => {
  const repo = await repoFor(0);
  await wipe(0);
  return repo;
});

describe('PDPA (M2-E): ยอมรับนโยบาย · ลบบัญชีและข้อมูลทั้งหมด', () => {
  it('ยอมรับนโยบาย: เวลาตั้งที่เซิร์ฟเวอร์ เรียกซ้ำไม่เปลี่ยนเวลาเดิม · ผู้ใช้อ่านได้ แก้ตรงๆ ไม่ได้', async () => {
    const { client, id } = await signedIn(2);
    const before = await client.from('profiles').select('consented_at').eq('user_id', id).maybeSingle();
    expect(before.data?.consented_at ?? null).toBeNull();
    const first = await client.rpc('record_consent', { p_version: PRIVACY_POLICY_VERSION });
    expect(first.error).toBeNull();
    const a1 = await client.from('profiles').select('consented_at').eq('user_id', id).maybeSingle();
    expect(typeof a1.data?.consented_at).toBe('string');
    await client.rpc('record_consent', { p_version: PRIVACY_POLICY_VERSION });
    const bogus = await client.rpc('record_consent', { p_version: '2099-01-01' });
    expect(bogus.error).not.toBeNull(); // รับเฉพาะเวอร์ชันในรายการอนุญาต
    const noVersion = await client.rpc('record_consent');
    expect(noVersion.error).not.toBeNull(); // ฟังก์ชันแบบไม่มีเวอร์ชันถูกถอดแล้ว
    const a2 = await client.from('profiles').select('consented_at').eq('user_id', id).maybeSingle();
    expect(a2.data?.consented_at).toBe(a1.data?.consented_at);
    const forge = await client.from('profiles').update({ consented_at: '2000-01-01T00:00:00Z' }).eq('user_id', id);
    expect(forge.error !== null || (forge.count ?? 0) === 0).toBe(true);
    const a3 = await client.from('profiles').select('consented_at').eq('user_id', id).maybeSingle();
    expect(a3.data?.consented_at).toBe(a1.data?.consented_at);
  });

  it('ลบบัญชี: รหัสผิดไม่ลบ · รหัสถูกลบข้อมูลทุกตารางหมด เข้าสู่ระบบอีกไม่ได้ · ของผู้ใช้อื่นไม่ถูกแตะ', async () => {
    const { client, id } = await signedIn(2);
    const repo = createSupabaseRepository(asWebClient(client), id);
    await repo.saveInitialLedger(buildInitialLedger([{ name: 'ของ C', opening: '10' }], '2026-11-01'));
    await repo.addBill({ id: 'bill-c', name: 'บิล C', amount: 1, dueDay: 1 }, '2026-11-04');
    await repo.saveSettings({ payDay: 5 });
    // ข้อมูลลงทุนของ C (พิสูจน์ว่าลบบัญชีตาม PDPA ลบตารางลงทุนด้วย)
    await repo.addAsset({ id: 'asset-c', name: 'กองทุน C', kind: 'fund' });
    const wallet = (await repo.loadLedger()).accounts.find((x) => x.type === 'asset' && x.kind !== 'investment')!.id;
    await repo.recordTrade({ walletId: wallet, trade: { id: 'trade-c', assetId: 'asset-c', kind: 'buy', date: '2026-11-05', createdAt: '2026-11-05T03:00:00.000Z', units: '100000000', amount: 1000, fee: 0, withholding: 0, memo: '' } });
    await repo.savePrice({ assetId: 'asset-c', date: '2026-11-10', priceMicro: 1_000_000 });
    for (const table of ['assets', 'trades', 'asset_prices']) {
      const before = await admin.from(table).select('*', { count: 'exact', head: true }).eq('user_id', id);
      expect(before.count, table).toBeGreaterThan(0);
    }
    const aBefore = (await (await repoFor(0)).loadLedger()).entries.length;
    // cooldown 24 ชม. หลังเปลี่ยนรหัส (M2-F): แม้รหัสถูก ลบบัญชี/ล้างข้อมูลไม่ได้ จนกว่าจะพ้นเวลา
    const cooling = await client.rpc('delete_my_account_step_as', { p_expected_user: id, p_password: live.users[2]!.password });
    expect(cooling.error?.message ?? '').toMatch(/24 ชั่วโมง/);
    expect(await repo.isEmpty()).toBe(false);
    const aged = await admin.from('profiles').update({ password_changed_at: new Date(Date.now() - 2 * 86_400_000).toISOString() }).eq('user_id', id);
    expect(aged.error).toBeNull();
    const wrong = await client.rpc('delete_my_account_step_as', { p_expected_user: id, p_password: 'definitely-wrong-1A' });
    expect(wrong.error).toBeNull();
    expect(wrong.data).toBe('wrong');
    expect(await repo.isEmpty()).toBe(false);
    // ลบจริงด้วยทางที่เว็บใช้ (delete_my_account_step_as พร้อมผู้ใช้ของหน้าจอ)
    expect(await deleteMyAccount(accountRpc(asWebClient(client)), id, live.users[2]!.password)).toEqual({ ok: true });
    for (const table of ['accounts', 'entries', 'lines', 'bills', 'settings', 'profiles', 'assets', 'trades', 'asset_prices']) {
      const left = await admin.from(table).select('*', { count: 'exact', head: true }).eq('user_id', id);
      expect(left.error, table).toBeNull();
      expect(left.count, table).toBe(0);
    }
    const again = createClient(live.url, live.anonKey, liveClientOptions);
    const login = await again.auth.signInWithPassword({ email: live.users[2]!.email, password: live.users[2]!.password });
    expect(login.error).not.toBeNull();
    expect((await (await repoFor(0)).loadLedger()).entries.length).toBe(aBefore);
  });
});

describe('แยกข้อมูลระหว่างผู้ใช้ (RLS) ผ่าน repository', () => {
  let a: LedgerRepository;
  let b: LedgerRepository;
  beforeAll(async () => {
    a = await repoFor(0);
    b = await repoFor(1);
    await wipe(0);
    await wipe(1);
    await a.saveInitialLedger(buildInitialLedger([{ name: 'ของ A', opening: '1000' }], '2026-11-01'));
  });

  it('B มองไม่เห็นข้อมูลของ A และสมุดของ B ว่างจริง', async () => {
    expect(await b.isEmpty()).toBe(true);
    expect((await b.loadLedger()).entries).toHaveLength(0);
    expect(await a.isEmpty()).toBe(false);
  });

  it('B แก้/ลบรายการของ A ด้วยรหัสจริงไม่ได้ (เห็นเป็นไม่พบ)', async () => {
    const aEntries = (await a.loadLedger()).entries;
    const id = aEntries[0]!.id;
    await expect(b.deleteEntry(id)).rejects.toThrow(StorageError);
    await expect(b.updateEntry(id, { id, date: '2026-11-02', memo: 'x', lines: [] })).rejects.toThrow();
    expect((await a.loadLedger()).entries).toHaveLength(aEntries.length);
  });

  it('B ตั้งต้นสมุดของตัวเองได้โดยไม่กระทบ A · ล้างของ B ไม่กระทบ A', async () => {
    const before = (await a.loadLedger()).entries.length;
    await b.saveInitialLedger(buildInitialLedger([{ name: 'ของ B', opening: '5' }], '2026-11-01'));
    expect((await a.loadLedger()).accounts.some((x) => x.name === 'ของ B')).toBe(false);
    await b.resetAll();
    expect((await a.loadLedger()).entries).toHaveLength(before);
  });

  it('B จ่ายบิลของ A ไม่ได้ (ไม่พบบิล)', async () => {
    const accounts = (await a.loadLedger()).accounts;
    const wallet = accounts.find((x) => x.type === 'asset')!;
    const category = accounts.find((x) => x.type === 'expense')!;
    await a.addBill({ id: 'bill-a', name: 'บิล A', amount: 100, dueDay: 5, walletId: wallet.id, categoryId: category.id }, '2026-11-04');
    await expect(b.payBill('bill-a', { today: '2026-11-04', entryId: 'x' })).rejects.toThrow(StorageError);
    await expect(b.deleteBill('bill-a')).rejects.toThrow(StorageError);
    expect((await a.loadBills()).map((x) => x.id)).toEqual(['bill-a']);
  });

  it('ค่าตั้งค่าแยกกัน', async () => {
    await a.saveSettings({ payDay: 10 });
    await b.saveSettings({ payDay: 20 });
    expect(await a.loadSettings()).toEqual({ payDay: 10 });
    expect(await b.loadSettings()).toEqual({ payDay: 20 });
  });

  it('นำเข้าข้อมูลเสียที่ส่งตรงเข้า RPC (ข้ามการตรวจฝั่งเว็บ) ถูกฐานข้อมูลปฏิเสธทั้งก้อน ไม่เหลือแถวค้าง · นำเข้าซ้ำถูกปฏิเสธ', async () => {
    await wipe(1);
    const { client, id } = await signedIn(1);
    const accounts = [
      { id: 'w1', type: 'asset', name: 'w1', currency: 'THB' },
      { id: 'open', type: 'equity', name: 'open', currency: 'THB' },
    ];
    const bad = await client.rpc('import_ledger_as', { p_expected_user: id,
      p_data: { accounts, bills: [], entries: [{ id: 'x', date: '2026-11-01', memo: '', source: 'manual', lines: [{ accountId: 'w1', amount: 100 }, { accountId: 'open', amount: -99 }] }] },
    });
    expect(bad.error).not.toBeNull();
    expect(await b.isEmpty()).toBe(true);
    const good = await client.rpc('import_ledger_as', { p_expected_user: id,
      p_data: { accounts, bills: [], entries: [{ id: 'x', date: '2026-11-01', memo: '', source: 'system', lines: [{ accountId: 'w1', amount: 100 }, { accountId: 'open', amount: -100 }] }] },
    });
    expect(good.error).toBeNull();
    const again = await client.rpc('import_ledger_as', { p_expected_user: id, p_data: { accounts, bills: [], entries: [] } });
    expect(again.error?.message ?? '').toMatch(/มีข้อมูลอยู่แล้ว/);
    // GUC ของการนำเข้าไม่ค้างหลังจบ: สร้างรายการ system ด้วย create_entry ต้องถูกปฏิเสธ
    const sys = await client.rpc('create_entry', {
      p_entry: { id: 'sys2', date: '2026-11-02', memo: '', source: 'system', lines: [{ accountId: 'w1', amount: 1 }, { accountId: 'open', amount: -1 }] },
    });
    expect(sys.error).not.toBeNull();
    expect((await b.loadLedger()).entries).toHaveLength(1);
  });

  it('payload ที่ใส่ user_id ของคนอื่นมา ถูกมองข้าม แถวเป็นของผู้เรียกเสมอ · อ้างบัญชีของอีกคนไม่ได้', async () => {
    await wipe(1);
    const { client, id } = await signedIn(1);
    const other = live.users[0]!;
    const ok = await client.rpc('import_ledger_as', { p_expected_user: id,
      p_data: {
        accounts: [
          { id: 'w1', type: 'asset', name: 'w1', currency: 'THB', user_id: other.id },
          { id: 'open', type: 'equity', name: 'open', currency: 'THB', user_id: other.id },
        ],
        bills: [],
        entries: [{ id: 'u1', date: '2026-11-01', memo: '', source: 'system', user_id: other.id, lines: [{ accountId: 'w1', amount: 5 }, { accountId: 'open', amount: -5 }] }],
      },
    });
    expect(ok.error).toBeNull();
    expect((await a.loadLedger()).accounts.some((x) => x.id === 'w1' && x.name === 'w1')).toBe(false);
    expect((await b.loadLedger()).entries.map((e) => e.id)).toEqual(['u1']);
    await wipe(1);
    const cross = await client.rpc('import_ledger_as', { p_expected_user: id,
      p_data: { accounts: [], bills: [], entries: [{ id: 'z', date: '2026-11-01', memo: '', source: 'manual', lines: [{ accountId: 'wallet-of-A', amount: 1 }, { accountId: 'x', amount: -1 }] }] },
    });
    expect(cross.error).not.toBeNull();
  });

  it('M2-G: สถานะจ่ายของบิลแก้ตรงๆ ผ่าน REST ไม่ได้ · จ่าย/ยกเลิก/เลิกทำการลบบิลยังใช้ได้ (R15)', async () => {
    const { client } = await signedIn(0);
    const accounts = (await a.loadLedger()).accounts;
    const wallet = accounts.find((x) => x.type === 'asset')!;
    const category = accounts.find((x) => x.type === 'expense')!;
    await a.addBill({ id: 'bill-lock', name: 'ล็อก', amount: 100, dueDay: 5, walletId: wallet.id, categoryId: category.id }, '2026-11-04');
    const direct = await client.from('bills').update({ last_paid_month: '2026-11' }).eq('id', 'bill-lock');
    expect(direct.error).not.toBeNull();
    const forged = await client.from('bills').insert({ id: 'bill-forged', name: 'x', amount: 1, due_day: 1, last_paid_month: '2026-11' });
    expect(forged.error).not.toBeNull();
    await a.payBill('bill-lock', { today: '2026-11-04', entryId: 'lock-pay' });
    const lastPaid = async () => (await a.loadBills()).find((x) => x.id === 'bill-lock')?.lastPaidMonth;
    expect(await lastPaid()).toBe('2026-11');
    const clear = await client.from('bills').update({ last_paid_month: null }).eq('id', 'bill-lock');
    expect(clear.error).not.toBeNull();
    expect(await lastPaid()).toBe('2026-11');
    // เลิกทำการลบบิล: ใส่บิลกลับพร้อมสถานะเดิม ผ่านเพราะมีรายการจ่ายรองรับ
    const removed = await a.deleteBill('bill-lock');
    await a.addBill(removed, '2026-11-09');
    expect(await lastPaid()).toBe('2026-11');
    await a.cancelLatestBillPayment('bill-lock');
    expect(await lastPaid()).toBeUndefined();
  });

  it('M2-F: ผู้ใช้ B ใช้ REST/RPC ตรงๆ กับรหัสและ user_id ของ A อ่าน/แก้/ลบ/เขียนแทนไม่ได้', async () => {
    await wipe(0);
    await wipe(1);
    await a.saveInitialLedger(buildInitialLedger([{ name: 'ของ A', opening: '1000' }], '2026-11-01'));
    await a.saveSettings({ payDay: 11 });
    const aLedger = await a.loadLedger();
    const wallet = aLedger.accounts.find((x) => x.type === 'asset')!;
    const category = aLedger.accounts.find((x) => x.type === 'expense')!;
    await a.addBill({ id: 'iso-bill', name: 'บิล A', amount: 100, dueDay: 5, walletId: wallet.id, categoryId: category.id }, '2026-11-04');
    const aEntry = aLedger.entries[0]!;
    const aId = (await signedIn(0)).id;
    const { client: bc, id: bId } = await signedIn(1);
    // อ่าน: ไม่เห็นแถวของ A แม้ระบุ user_id หรือ id ตรงๆ
    for (const table of ['accounts', 'entries', 'lines', 'bills', 'settings', 'profiles', 'assets', 'trades', 'asset_prices']) {
      const byUser = await bc.from(table).select('*').eq('user_id', aId);
      expect(byUser.error, table).toBeNull();
      expect(byUser.data ?? [], table).toHaveLength(0);
    }
    const byId = await bc.from('entries').select('id').eq('id', aEntry.id);
    expect(byId.data ?? []).toHaveLength(0);
    // เขียนแทน A: ใส่ user_id ของ A ใน insert/upsert ถูกปฏิเสธ
    const forgeEntry = await bc.from('entries').insert({ user_id: aId, id: 'forged', date: '2026-11-01', memo: '' });
    expect(forgeEntry.error).not.toBeNull();
    const forgeAccount = await bc.from('accounts').insert({ user_id: aId, id: 'forged', type: 'asset', name: 'x', currency: 'THB' });
    expect(forgeAccount.error).not.toBeNull();
    const forgeSettings = await bc.from('settings').upsert({ user_id: aId, value: { payDay: 1 } }, { onConflict: 'user_id' });
    expect(forgeSettings.error).not.toBeNull();
    // แก้/ลบแถวของ A ด้วย id ตรงๆ: ไม่มีแถวใดถูกแตะ
    await bc.from('bills').update({ name: 'ถูกแก้' }).eq('id', 'iso-bill');
    await bc.from('bills').delete().eq('id', 'iso-bill');
    await bc.from('entries').delete().eq('id', aEntry.id);
    await bc.from('entries').update({ memo: 'ถูกแก้' }).eq('id', aEntry.id);
    // RPC ด้วยรหัสรายการของ A: update_entry ไม่พบ · create_entry ด้วยรหัสเดียวกันสร้างในพื้นที่ของ B เท่านั้น (ไม่ทับของ A)
    const upd = await bc.rpc('update_entry', { p_entry: { id: aEntry.id, date: '2026-11-02', memo: 'x', lines: [] } });
    expect(upd.error).not.toBeNull();
    const cross = await bc.rpc('create_entry', {
      p_entry: { id: 'x1', date: '2026-11-02', memo: 'x', source: 'manual', lines: [{ accountId: wallet.id, amount: 1 }, { accountId: category.id, amount: -1 }] },
    });
    expect(cross.error).not.toBeNull(); // บัญชีของ A ไม่มีในพื้นที่ของ B
    // ซ่อนหมวดของ A ผ่าน RPC set_category_archived (ฟีดแบ็ก 14 พ.ย. 2569): B ทำไม่ได้ (หาไม่เจอในพื้นที่ของ B) และหมวดของ A ไม่เปลี่ยน
    const crossHide = await bc.rpc('set_category_archived', { p_id: category.id, p_archived: true });
    expect(crossHide.error?.code).toBe('P0002'); // หาไม่เจอในพื้นที่ของ B (ถ้ารั่วไปถึงแถวของ A จะได้รหัสอื่นหรือสำเร็จ)
    expect((await a.loadLedger()).accounts.find((x) => x.id === category.id)?.archived).not.toBe(true);
    // หลังทั้งหมด ข้อมูลของ A ครบเหมือนเดิม
    const after = await a.loadLedger();
    expect(after.entries).toHaveLength(aLedger.entries.length);
    expect(after.entries.find((e) => e.id === aEntry.id)?.memo).toBe(aEntry.memo);
    expect((await a.loadBills())[0]).toMatchObject({ id: 'iso-bill', name: 'บิล A' });
    expect(await a.loadSettings()).toEqual({ payDay: 11 });
    expect(await b.isEmpty()).toBe(true);
    expect(bId).not.toBe(aId);
  });

  it('M2-F: สมัครเอง / เข้าสู่ระบบแบบไม่ระบุตัวตน ถูกปฏิเสธ (ปิดที่เซิร์ฟเวอร์ ไม่ใช่แค่ซ่อนปุ่ม)', async () => {
    const anon = createClient(live.url, live.anonKey, liveClientOptions);
    const email = `signup-probe-${Math.random().toString(36).slice(2)}@users.money-buddy.internal`;
    const signUp = await anon.auth.signUp({ email, password: 'Probe-Password-1x' });
    expect(signUp.error).not.toBeNull();
    expect(signUp.data.session).toBeNull();
    const guest = await anon.auth.signInAnonymously();
    expect(guest.error).not.toBeNull();
    const found = await admin.from('profiles').select('user_id', { count: 'exact', head: true }).eq('user_id', signUp.data.user?.id ?? '00000000-0000-0000-0000-000000000000');
    expect(found.count ?? 0).toBe(0);
  });

  it('คนที่ไม่ได้ล็อกอิน (anon) อ่านและเรียก RPC ไม่ได้เลย', async () => {
    const anon = createClient(live.url, live.anonKey, liveClientOptions);
    const read = await anon.from('entries').select('id');
    expect(read.error !== null || (read.data ?? []).length === 0).toBe(true);
    const someone = '00000000-0000-0000-0000-000000000000';
    const rpc = await anon.rpc('reset_my_ledger_step_as', { p_expected_user: someone, p_password: 'x' });
    expect(rpc.error).not.toBeNull();
    expect((await anon.rpc('delete_my_account_step_as', { p_expected_user: someone, p_password: 'x' })).error).not.toBeNull();
    const imp = await anon.rpc('import_ledger_as', { p_expected_user: someone, p_data: { accounts: [], bills: [], entries: [] } });
    expect(imp.error).not.toBeNull();
    expect((await a.loadLedger()).entries.length).toBeGreaterThan(0);
  });
});

describe('ฐานข้อมูลตรวจผู้ใช้ที่ตั้งใจ (ตัวห่อ _as) · นำเข้าแบ่งก้อนที่มีค่าตั้งค่า', () => {
  it('หน้าจอของ A แต่เซสชันเป็น B: ตั้งต้น ล้าง และลบบัญชีได้ PT412 ไม่มีอะไรถูกเขียนหรือลบ', async () => {
    await wipe(0);
    await wipe(1);
    const a = await repoFor(0);
    const b = await repoFor(1);
    const { client: bc } = await signedIn(1);
    const aId = (await signedIn(0)).id;
    // จำลองแท็บค้าง: ฝั่งเว็บเชื่อว่าเซสชันยังเป็น A (ตัวตรวจฝั่งเว็บผ่าน) แต่คำสั่งไปถึงฐานข้อมูลด้วยเซสชันของ B
    const stale = new Proxy(bc, {
      get(target, key) {
        if (key === 'auth') return { getSession: async () => ({ data: { session: { user: { id: aId } } } }) };
        const value = Reflect.get(target, key) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    // ใช้รหัสผ่านที่ผิดโดยตั้งใจ: ถ้าวันหนึ่งด่านผู้ใช้หายไป เทสต์ต้องล้มโดยไม่ล้างหรือลบบัญชีทดสอบจริง · ด่านผู้ใช้ตรวจก่อนรหัสผ่าน จึงยังได้ PT412
    const wrongPassword = 'definitely-wrong-1A';
    const staleRepo = createSupabaseRepository(asWebClient(stale), aId, { getPasswordForReset: async () => wrongPassword });
    const ledger = buildInitialLedger([{ name: 'ของหน้าจอ A', opening: '10' }], '2026-11-01');
    await expect(staleRepo.saveInitialLedger(ledger)).rejects.toBeInstanceOf(AccountChangedError);
    expect(await b.isEmpty()).toBe(true);
    expect(await a.isEmpty()).toBe(true);
    await expect(staleRepo.importBackup({ ...ledger, bills: [], settings: { payDay: 3 } })).rejects.toBeInstanceOf(AccountChangedError);
    expect(await b.isEmpty()).toBe(true);
    await b.saveInitialLedger(buildInitialLedger([{ name: 'ของ B', opening: '5' }], '2026-11-01'));
    await expect(staleRepo.resetAll()).rejects.toBeInstanceOf(AccountChangedError);
    expect((await b.loadLedger()).entries).toHaveLength(1);
    const deleted = await deleteMyAccount(accountRpc(asWebClient(bc)), aId, wrongPassword);
    expect(deleted.ok).toBe(false);
    if (!deleted.ok) expect(deleted.message).toMatch(/บัญชีที่เข้าสู่ระบบเปลี่ยนไป/);
    expect((await b.loadLedger()).entries).toHaveLength(1);
  });

  it('หน้าจอของ A แต่เซสชันเป็น B: บันทึกบัญชี บิล ค่าตั้งค่า การลงทุน และลบรายการได้ PT412 ข้อมูลของ B ไม่เปลี่ยน', async () => {
    await wipe(0);
    await wipeUserTables(admin, (await signedIn(1)).id, ['assets', 'entries', 'bills', 'accounts', 'settings']);
    const b = await repoFor(1);
    const { client: bc } = await signedIn(1);
    const aId = (await signedIn(0)).id;
    const stale = new Proxy(bc, {
      get(target, key) {
        if (key === 'auth') return { getSession: async () => ({ data: { session: { user: { id: aId } } } }) };
        const value = Reflect.get(target, key) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const staleRepo = createSupabaseRepository(asWebClient(stale), aId);
    await b.saveInitialLedger(buildInitialLedger([{ name: 'ของ B', opening: '5' }], '2026-11-01'));
    await b.addBill({ id: 'bill-b', name: 'บิล B', amount: 100, dueDay: 1 }, '2026-11-04');
    await b.saveSettings({ payDay: 10 });
    await b.addAsset({ id: 'asset-b', name: 'สินทรัพย์ของ B', kind: 'fund' });
    try {
      const before = { ledger: await b.loadLedger(), bills: await b.loadBills(), settings: await b.loadSettings(), investments: await b.loadInvestments() };
      const writes: [string, () => Promise<unknown>][] = [
        ['เพิ่มกระเป๋า (insert ตรง)', () => staleRepo.addWallet({ id: 'stale-wallet', name: 'ของหน้าจอ A' })],
        ['เพิ่มบิล (insert ตรง)', () => staleRepo.addBill({ id: 'stale-bill', name: 'บิล A', amount: 100, dueDay: 2 }, '2026-11-04')],
        ['ตั้งค่า (RPC)', () => staleRepo.patchSettings({ payDay: 3 })],
        ['บัญชีเงินสด USD', () => staleRepo.addUsdCash({ id: 'stale-usd', name: 'ของหน้าจอ A' })],
        // ต้องเป็นสินทรัพย์ที่มีจริง: ฟังก์ชันตรวจว่ามีสินทรัพย์ก่อนถึงคำสั่งลบ
        ['ลบสินทรัพย์ (RPC)', () => staleRepo.deleteAsset('asset-b')],
      ];
      for (const [label, write] of writes) await expect(write(), label).rejects.toBeInstanceOf(AccountChangedError);
      // ลบรายการด้วยตัวระบุของ B ผ่าน client เดียวกัน: ด่านอยู่ที่ฐานข้อมูล ไม่ใช่ฝั่งเว็บ
      const direct = await bc.from('entries').delete().eq('id', before.ledger.entries[0]!.id).setHeader('x-expected-user', aId);
      expect(direct.error?.code).toBe('PT412');
      expect({ ledger: await b.loadLedger(), bills: await b.loadBills(), settings: await b.loadSettings(), investments: await b.loadInvestments() }).toEqual(before);
    } finally {
      // สินทรัพย์อ้างถึงบัญชี: ต้องล้างก่อน ไม่งั้นข้อถัดไปล้างบัญชีของผู้ใช้ทดสอบไม่ได้
      await wipeUserTables(admin, (await signedIn(1)).id, ['assets', 'entries', 'bills', 'accounts', 'settings']);
    }
  });

  it('เบราว์เซอร์ส่งหัวคำขอ x-expected-user ได้ (CORS preflight อนุญาต)', async () => {
    const res = await fetch(`${live.url.replace(/\/+$/, '')}/rest/v1/entries`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://example.invalid',
        'Access-Control-Request-Method': 'DELETE',
        'Access-Control-Request-Headers': 'apikey,authorization,x-client-info,x-expected-user',
      },
    });
    expect(res.ok).toBe(true);
    const allowed = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    expect(allowed === '*' || allowed.split(',').map((h) => h.trim()).includes('x-expected-user')).toBe(true);
  });

  it('ฟังก์ชันรุ่นเก่า (ไม่ตรวจผู้ใช้ที่ตั้งใจ) เรียกผ่าน API ไม่ได้', async () => {
    // เรียกแบบไม่ล็อกอินโดยตั้งใจ: ถ้ายังไม่ได้ย้าย จะได้ 42501 (ไม่มีสิทธิ์) ไม่มีฟังก์ชันไหนทำงานและไม่นับรหัสผิด · ย้ายแล้ว = PGRST202
    const anon = createClient(live.url, live.anonKey, liveClientOptions);
    const calls: [string, Record<string, unknown>][] = [
      ['setup_ledger', { p_accounts: [], p_entries: [] }],
      ['import_ledger', { p_data: {} }],
      ['import_ledger_begin', { p_data: {}, p_total_entries: 0 }],
      ['import_ledger_append', { p_entries: [] }],
      ['import_ledger_abort', {}],
      ['import_ledger_investments', { p_data: {} }],
      ['import_ledger_investments_replacing_categories', { p_data: {}, p_expected_categories: -1 }],
      ['reset_my_ledger_step', { p_password: 'definitely-wrong-1A' }],
      ['delete_my_account_step', { p_password: 'definitely-wrong-1A' }],
      ['reset_my_ledger', { p_password: 'definitely-wrong-1A' }],
      ['delete_my_account', { p_password: 'definitely-wrong-1A' }],
    ];
    for (const [name, args] of calls) expect((await anon.rpc(name, args)).error?.code, name).toBe('PGRST202');
  });

  it('ผู้ใช้ที่ล็อกอินแต่ไม่ส่งข้อมูลบัญชี (หน้าเว็บรุ่นเก่า): ทุกการเขียนได้ PT428 ข้อมูลไม่เปลี่ยน', async () => {
    await wipe(1);
    const b = await repoFor(1);
    await b.saveInitialLedger(buildInitialLedger([{ name: 'ของ B', opening: '5' }], '2026-11-01'));
    const before = { ledger: await b.loadLedger(), bills: await b.loadBills(), settings: await b.loadSettings() };
    const old = createClient(live.url, live.anonKey, liveClientOptions);
    const user = live.users[1]!;
    const login = await old.auth.signInWithPassword({ email: user.email, password: user.password });
    expect(login.error).toBeNull();
    const writes: [string, () => PromiseLike<{ error: { code?: string } | null }>][] = [
      ['insert ตรง', () => old.from('bills').insert({ id: 'old-bill', name: 'x', amount: 1, due_day: 1, start_month: '2026-11' })],
      ['delete ตรง', () => old.from('entries').delete().eq('id', before.ledger.entries[0]!.id)],
      ['RPC ค่าตั้งค่า', () => old.rpc('merge_settings', { p_patch: { payDay: 3 } })],
      ['ยอมรับนโยบาย', () => old.rpc('record_consent', { p_version: PRIVACY_POLICY_VERSION })],
    ];
    try {
      for (const [label, write] of writes) expect((await write()).error?.code, label).toBe('PT428');
      // อ่านได้ตามเดิม
      expect((await old.from('entries').select('id')).error).toBeNull();
      expect({ ledger: await b.loadLedger(), bills: await b.loadBills(), settings: await b.loadSettings() }).toEqual(before);
    } finally {
      await wipe(1);
    }
  });

  it('ไฟล์ใหญ่ 1,600 รายการพร้อมค่าตั้งค่า: นำเข้าแบบแบ่งก้อนสำเร็จครบ ค่าตั้งค่าเข้า ไม่มีเซสชันค้าง', async () => {
    await wipe(1);
    const b = await repoFor(1);
    const accounts = [
      { id: 'w1', type: 'asset' as const, name: 'w1', currency: 'THB' },
      { id: 'open', type: 'equity' as const, name: 'open', currency: 'THB' },
    ];
    const entries = Array.from({ length: 1600 }, (_, i) => ({
      id: 'big-' + i,
      date: '2026-11-01',
      memo: '',
      source: 'system' as const,
      lines: [{ accountId: 'w1', amount: 1 }, { accountId: 'open', amount: -1 }],
    }));
    const out = await b.importBackup({ accounts, entries, bills: [], settings: { payDay: 7 } });
    expect(out.entries).toBe(1600);
    expect(await b.hasUnfinishedImport()).toBe(false);
    expect(await b.loadSettings()).toEqual({ payDay: 7 });
    // ล้างส่วนค้างผ่านทางที่เว็บใช้ (import_ledger_abort_as) เมื่อไม่มีอะไรค้าง ต้องไม่ลบข้อมูล
    await b.abortUnfinishedImport();
    const stored = (await b.loadLedger()).entries;
    expect(stored).toHaveLength(1600);
    const total = (id: string) => stored.flatMap((e) => e.lines).filter((l) => l.accountId === id).reduce((n, l) => n + l.amount, 0);
    expect([total('w1'), total('open')]).toEqual([1600, -1600]);
    await wipe(1);
  }, 120_000);
});

describe('merge_settings: ช่องแข่งเขียน settings (สองแท็บของผู้ใช้เดียวกัน)', () => {
  it('บันทึกเหลื่อมกันพร้อมกันหลายรอบ: ทั้งสองคีย์อยู่ครบเสมอ ไม่เขียนทับกัน', async () => {
    await wipe(0);
    const user = live.users[0]!;
    const makeTab = async (): Promise<LedgerRepository> => {
      const client = createClient(live.url, live.anonKey, liveOptionsFor(user.id));
      const { data, error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
      if (error || !data.user) throw new Error('ล็อกอินผู้ใช้ทดสอบไม่สำเร็จ: ' + authErrorText(error));
      return createSupabaseRepository(asWebClient(client), data.user.id);
    };
    const tab1 = await makeTab();
    const tab2 = await makeTab();
    await tab1.saveSettings({ monthlyBudget: 1_000_000 });
    for (let round = 0; round < 8; round++) {
      // แท็บ 1 เปลี่ยน payDay พร้อมกับแท็บ 2 เปลี่ยนรายชื่อสินทรัพย์เกษียณ
      await Promise.all([tab1.patchSettings({ payDay: 1 + round }), tab2.patchSettings({ retirementAssetIds: [`asset-${round}`] })]);
      const now = await tab1.loadSettings();
      expect(now.payDay, `รอบ ${round}`).toBe(1 + round);
      expect(now.retirementAssetIds, `รอบ ${round}`).toEqual([`asset-${round}`]);
      expect(now.monthlyBudget, `รอบ ${round}`).toBe(1_000_000);
    }
    // ลบคีย์หนึ่งพร้อมแก้อีกคีย์ในแท็บอื่น
    await Promise.all([tab1.patchSettings({ retirementAssetIds: null }), tab2.patchSettings({ monthlyBudget: 2_000_000 })]);
    const end = await tab1.loadSettings();
    expect(end.retirementAssetIds).toBeUndefined();
    expect(end.monthlyBudget).toBe(2_000_000);
    expect(end.payDay).toBe(8);
  });

  it('updateSettings (compare-and-set): สองแท็บเพิ่มรหัสเข้ารายชื่อเดียวกันพร้อมกันหลายรอบ: ทุกรหัสอยู่ครบ ไม่หาย · ฟอร์มที่ baseline เก่าถูกปฏิเสธ', async () => {
    await wipe(0);
    const user = live.users[0]!;
    const makeTab = async (): Promise<LedgerRepository> => {
      const client = createClient(live.url, live.anonKey, liveOptionsFor(user.id));
      const { data, error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
      if (error || !data.user) throw new Error('ล็อกอินผู้ใช้ทดสอบไม่สำเร็จ: ' + authErrorText(error));
      return createSupabaseRepository(asWebClient(client), data.user.id);
    };
    const tab1 = await makeTab();
    const tab2 = await makeTab();
    const add = (id: string) => (cur: { retirementAssetIds?: string[] }) => ({ retirementAssetIds: [...(cur.retirementAssetIds ?? []), id] });
    await tab1.saveSettings({ monthlyBudget: 1_000_000 }); // มีแถวอยู่แล้ว (กรณียังไม่มีแถว ดูเทสต์ถัดไป)
    // สองแท็บเพิ่มคนละรหัสพร้อมกัน 6 รอบ (แบบ read-modify-write เดิมจะมีรหัสหาย)
    for (let round = 0; round < 6; round++) {
      await Promise.all([tab1.updateSettings(['retirementAssetIds'], add(`t1-${round}`)), tab2.updateSettings(['retirementAssetIds'], add(`t2-${round}`))]);
    }
    const ids = (await tab1.loadSettings()).retirementAssetIds ?? [];
    expect(ids.length).toBe(12);
    expect(new Set(ids).size).toBe(12);
    // ฟอร์ม: baseline เก่า (payDay ไม่มี) แต่อีกแท็บตั้ง payDay ไปแล้ว → ชน ไม่เขียนทับ และไม่ทำให้คีย์อื่นหาย
    const baseline = await tab1.loadSettings();
    await tab2.patchSettings({ payDay: 12 });
    await expect(tab1.updateSettings(['payDay'], () => ({ payDay: 3 }), { baseline })).rejects.toThrow(SettingsConflictError);
    const end = await tab1.loadSettings();
    expect(end.payDay).toBe(12);
    expect(end.retirementAssetIds?.length).toBe(12);
  }, 60_000);

  it('RPC ตรงๆ: patch ที่ไม่ใช่ object ถูกปฏิเสธ · ผู้ใช้ B เรียกแล้วไม่ปนค่า A · ค่าใหญ่เกิน 16 KB ถูกปฏิเสธ', async () => {
    await wipe(0);
    await wipe(1);
    const a = await repoFor(0);
    await a.patchSettings({ payDay: 9 });
    const { client: ac } = await signedIn(0);
    const { client: bc } = await signedIn(1);
    for (const bad of [[1], 'x', null]) {
      const r = await ac.rpc('merge_settings', { p_patch: bad });
      expect(r.error, JSON.stringify(bad)).not.toBeNull();
    }
    const big = await ac.rpc('merge_settings', { p_patch: { big: 'x'.repeat(17_000) } });
    expect(big.error).not.toBeNull();
    const ok = await bc.rpc('merge_settings', { p_patch: { payDay: 20 } });
    expect(ok.error).toBeNull();
    expect(ok.data).toEqual({ payDay: 20 });
    expect(await a.loadSettings()).toEqual({ payDay: 9 });
  });
});

describe('accounts: ผู้ใช้แก้ได้เฉพาะ name (migration 20261113000600)', () => {
  it('เปลี่ยน name ผ่าน REST ได้ · คอลัมน์อื่นถูกปฏิเสธ 42501 · RPC/สัญญาเดิมยังทำงาน · ค่าไม่เปลี่ยน', async () => {
    await wipe(0);
    const a = await repoFor(0);
    await a.saveInitialLedger(buildInitialLedger([{ name: 'เงินสด', opening: '1000' }, { name: 'ออม', opening: '' }], '2026-11-01'));
    const { client } = await signedIn(0);
    const { accounts } = await a.loadLedger();
    const wallet = accounts.find((x) => x.type === 'asset')!;

    const ok = await client.from('accounts').update({ name: 'เงินสดหลัก' }).eq('id', wallet.id).select('id, name');
    expect(ok.error).toBeNull();
    expect(ok.data).toEqual([{ id: wallet.id, name: 'เงินสดหลัก' }]);

    const forbidden: Record<string, unknown>[] = [{ id: 'x-new-id' }, { type: 'expense' }, { currency: 'USD' }, { kind: 'investment' }, { archived: true }, { sort_order: 99 }, { name: 'ชื่อใหม่', currency: 'USD' }];
    for (const patch of forbidden) {
      const r = await client.from('accounts').update(patch).eq('id', wallet.id).select('id');
      expect(r.error?.code, JSON.stringify(patch)).toBe('42501');
    }
    const after = (await a.loadLedger()).accounts.find((x) => x.id === wallet.id)!;
    expect(after).toEqual({ ...wallet, name: 'เงินสดหลัก' });

    // สัญญาเดิมที่เกี่ยวกับ accounts ยังทำงาน: เพิ่มกระเป๋า (insert) · เปลี่ยนชื่อผ่าน repository · บันทึกรายการ (RPC) · ล้างข้อมูล
    await a.addWallet({ id: 'w-extra', name: 'กระเป๋าเพิ่ม' });
    await expect(a.renameWallet('w-extra', 'กระเป๋าเพิ่ม 2')).resolves.toMatchObject({ name: 'กระเป๋าเพิ่ม 2' });
    const cat = accounts.find((x) => x.type === 'expense')!;
    // เปลี่ยนชื่อหมวด (renameCategory): เปลี่ยนแค่ name ได้จริงกับฐานข้อมูล · ชื่อซ้ำประเภทเดียวกัน/ไม่ใช่หมวดถูกปฏิเสธก่อนเขียน
    const catBefore = (await a.loadLedger()).accounts.find((x) => x.id === cat.id)!;
    await expect(a.renameCategory(cat.id, 'หมวดทดสอบเปลี่ยนชื่อ')).resolves.toMatchObject({ id: cat.id, type: catBefore.type, currency: catBefore.currency, name: 'หมวดทดสอบเปลี่ยนชื่อ' });
    await expect(a.renameCategory(wallet.id, 'ห้ามเปลี่ยนกระเป๋าทางหมวด')).rejects.toThrow();
    expect((await a.loadLedger()).accounts.find((x) => x.id === cat.id)).toEqual({ ...catBefore, name: 'หมวดทดสอบเปลี่ยนชื่อ' });
    await a.appendEntry({ id: 'acc-grant-e1', date: '2026-11-02', memo: 'ทดสอบ', lines: [{ accountId: cat.id, amount: 100 }, { accountId: wallet.id, amount: -100 }] });
    expect((await a.loadLedger()).entries.some((e) => e.id === 'acc-grant-e1')).toBe(true);
  });
});
