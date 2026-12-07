import { beforeEach, describe, expect, it } from 'vitest';
import { EntryAlreadySavedError, saveNewEntry } from '../../src/app/saveEntry';
import { buildInitialLedger } from '../../src/app/setup';
import type { Bill } from '../../src/domain/bills/types';
import { parseBackup, type BackupData } from '../../src/domain/backup/parseBackup';
import { runIntegrityCheck } from '../../src/domain/ledger/integrity';
import { balanceOf } from '../../src/domain/ledger/balance';
import type { NewEntry } from '../../src/domain/ledger/types';
import type { LedgerRepository } from '../../src/storage/ledgerRepository';
import { SettingsConflictError, StorageError } from '../../src/storage/repository';

/**
 * ชุดเทสต์สัญญา: ทุก implementation ของ LedgerRepository (Dexie, Supabase) ต้องผ่านชุดนี้เหมือนกันทุกข้อ (แผน M2 ข้อ 4.4)
 * factory ต้องคืน repository ที่ว่างเปล่าและแยกจากเทสต์อื่นทุกครั้ง
 */
export function describeRepositoryContract(name: string, factory: () => Promise<LedgerRepository>): void {
  describe(`สัญญา LedgerRepository: ${name}`, () => {
    let repo: LedgerRepository;
    let walletId = '';
    let walletId2 = '';
    let categoryId = '';
    let billId = 'bill-1';
    let seq = 0;

    beforeEach(async () => {
      repo = await factory();
      // รหัสบิลไม่ซ้ำต่อเทสต์: คำขอค้างจากเทสต์ก่อนหน้า (เครือข่ายช้า/หมดเวลา) จะไม่ชนรหัสของเทสต์นี้
      seq += 1;
      billId = `bill-${seq}-${Math.random().toString(36).slice(2, 7)}`;
    });

    const setup = () =>
      buildInitialLedger([{ name: 'CashFlow', opening: '5408.41' }, { name: 'Vault Zero', opening: '2500' }], '2026-11-01');

    const seed = async () => {
      await repo.saveInitialLedger(setup());
      const { accounts } = await repo.loadLedger();
      const wallets = accounts.filter((a) => a.type === 'asset');
      walletId = wallets[0]!.id;
      walletId2 = wallets[1]!.id;
      categoryId = accounts.find((a) => a.type === 'expense')!.id;
    };

    const spend = (id: string, amount: number, date = '2026-11-02'): NewEntry => ({
      id,
      date,
      memo: 'ข้าว',
      lines: [
        { accountId: categoryId, amount },
        { accountId: walletId, amount: -amount },
      ],
    });
    const bill = (over: Partial<Bill> = {}): Bill => ({ id: billId, name: 'ค่าเน็ต', amount: 59_900, dueDay: 5, ...over });

    it('ส่งรหัสเดิมซ้ำ (ลองใหม่หลังเน็ตหลุด) = รายการเดียว · เนื้อหาต่าง = ไม่เขียนทับ', async () => {
      await seed();
      const id = `retry-${seq}-${Math.random().toString(36).slice(2, 7)}`;
      await saveNewEntry(repo, spend(id, 12_000));
      await expect(repo.appendEntry(spend(id, 12_000))).rejects.toMatchObject({ code: 'store.entryIdExists' });
      expect((await saveNewEntry(repo, spend(id, 12_000))).id).toBe(id);
      await expect(saveNewEntry(repo, spend(id, 12_001))).rejects.toBeInstanceOf(EntryAlreadySavedError);
      const found = (await repo.loadLedger()).entries.filter((e) => e.id === id);
      expect(found).toHaveLength(1);
      expect(found[0]!.lines.map((l) => l.amount).sort((a, b) => a - b)).toEqual([-12_000, 12_000]);
    });

    it('ว่างเมื่อเริ่ม · ตั้งต้นแล้วอ่านกลับครบและสมดุล · ตั้งต้นซ้ำถูกปฏิเสธ', async () => {
      expect(await repo.isEmpty()).toBe(true);
      await seed();
      expect(await repo.isEmpty()).toBe(false);
      const { accounts, entries } = await repo.loadLedger();
      expect(accounts.length).toBeGreaterThan(2);
      expect(entries).toHaveLength(2);
      expect(runIntegrityCheck(accounts, entries).ok).toBe(true);
      await expect(repo.saveInitialLedger(setup())).rejects.toThrow(StorageError);
      expect((await repo.loadLedger()).entries).toHaveLength(2);
    });

    it('เพิ่มรายการ: เรียงตามวันที่ · รายการไม่สมดุลถูกปฏิเสธและไม่เขียนอะไร · id ซ้ำห้ามเขียนทับ', async () => {
      await seed();
      await repo.appendEntry(spend('e-late', 5_000, '2026-11-03'));
      await repo.appendEntry(spend('e-early', 3_000, '2026-11-02'));
      const ids = (await repo.loadLedger()).entries.map((e) => e.id);
      expect(ids.indexOf('e-early')).toBeLessThan(ids.indexOf('e-late'));
      const bad: NewEntry = {
        id: 'e-bad',
        date: '2026-11-02',
        memo: 'x',
        lines: [
          { accountId: categoryId, amount: 100 },
          { accountId: walletId, amount: -99 },
        ],
      };
      await expect(repo.appendEntry(bad)).rejects.toThrow();
      expect((await repo.loadLedger()).entries.some((e) => e.id === 'e-bad')).toBe(false);
      await expect(repo.appendEntry(spend('e-late', 1))).rejects.toThrow();
    });

    it('แก้รายการ: คืนก่อน/หลัง · ตำแหน่งเดิม · แก้ยอดยกมาไม่ได้ · ไม่พบ = ปฏิเสธ', async () => {
      await seed();
      await repo.appendEntry(spend('e1', 5_000));
      const { before, after } = await repo.updateEntry('e1', { ...spend('e1', 7_000), memo: 'ก๋วยเตี๋ยว' });
      expect(before.lines.find((l) => l.accountId === categoryId)?.amount).toBe(5_000);
      expect(after.lines.find((l) => l.accountId === categoryId)?.amount).toBe(7_000);
      expect(after.createdAt).toBe(before.createdAt);
      const system = (await repo.loadLedger()).entries.find((e) => e.source === 'system')!;
      await expect(repo.updateEntry(system.id, spend(system.id, 1))).rejects.toThrow(StorageError);
      await expect(repo.updateEntry('nope', spend('nope', 1))).rejects.toThrow(StorageError);
      await expect(repo.updateEntry('e1', spend('other', 1))).rejects.toThrow(StorageError);
    });

    it('ลบรายการ: คืนรายการที่ลบ · ใส่กลับได้ตำแหน่งเดิม · ลบยอดยกมาไม่ได้', async () => {
      await seed();
      await repo.appendEntry(spend('e1', 5_000));
      await repo.appendEntry(spend('e2', 6_000));
      const removed = await repo.deleteEntry('e1');
      expect(removed.id).toBe('e1');
      expect((await repo.loadLedger()).entries.some((e) => e.id === 'e1')).toBe(false);
      await repo.appendEntry(removed);
      const ids = (await repo.loadLedger()).entries.map((e) => e.id);
      expect(ids.indexOf('e1')).toBeLessThan(ids.indexOf('e2'));
      const system = (await repo.loadLedger()).entries.find((e) => e.source === 'system')!;
      await expect(repo.deleteEntry(system.id)).rejects.toThrow(StorageError);
      await expect(repo.deleteEntry('nope')).rejects.toThrow(StorageError);
    });

    it('ยอดสุดขอบ: เกินช่วงปลอดภัย / NaN / 0 ถูกปฏิเสธ (R1)', async () => {
      await seed();
      await expect(repo.appendEntry(spend('e-big', Number.MAX_SAFE_INTEGER + 2))).rejects.toThrow();
      await expect(repo.appendEntry(spend('e-nan', Number.NaN))).rejects.toThrow();
      await expect(repo.appendEntry(spend('e-zero', 0))).rejects.toThrow();
      expect((await repo.loadLedger()).entries).toHaveLength(2);
    });

    it('ขอบเขตรายการ: บรรทัดเดียว/วันที่ผิด/id ว่างถูกปฏิเสธ · ยอดสูงสุดที่ปลอดภัยพอดีผ่าน', async () => {
      await seed();
      const one: NewEntry = { id: 'e-one', date: '2026-11-02', memo: 'x', lines: [{ accountId: walletId, amount: 0 }] };
      await expect(repo.appendEntry(one)).rejects.toThrow();
      for (const date of ['2026-02-30', '2026-13-01', '']) {
        await expect(repo.appendEntry(spend('e-date', 100, date))).rejects.toThrow();
      }
      const max = Number.MAX_SAFE_INTEGER;
      await repo.appendEntry(spend('e-max', max));
      const back = (await repo.loadLedger()).entries.find((e) => e.id === 'e-max')!;
      expect(back.lines.find((l) => l.accountId === categoryId)?.amount).toBe(max);
      expect(back.lines.find((l) => l.accountId === walletId)?.amount).toBe(-max);
    });

    it('ลำดับวันเดียวกัน: เรียงตามเวลาที่บันทึก ไม่ใช่ตามรหัส', async () => {
      await seed();
      await repo.appendEntry(spend('z-first', 100));
      await repo.appendEntry(spend('a-second', 200));
      const ids = (await repo.loadLedger()).entries.map((e) => e.id);
      expect(ids.indexOf('z-first')).toBeLessThan(ids.indexOf('a-second'));
    });

    it('จ่ายบิลล้มกลางทาง (entry id ซ้ำ) ต้องไม่ตั้ง lastPaidMonth ครึ่งๆ กลางๆ (R15)', async () => {
      await seed();
      await repo.addBill(bill(), '2026-11-04');
      await repo.appendEntry(spend('dup', 100));
      await expect(repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'dup' })).rejects.toThrow();
      expect((await repo.loadBills())[0]?.lastPaidMonth).toBeUndefined();
      expect((await repo.loadLedger()).entries.filter((e) => e.source === 'recurring')).toHaveLength(0);
    });

    it('จ่ายบิลวันสิ้นเดือน: dueDay 31 ในเดือนที่มี 28 วัน จ่ายรอบเดือนนั้นได้ครั้งเดียว', async () => {
      await seed();
      await repo.addBill(bill({ dueDay: 31 }), '2026-02-28');
      const r = await repo.payBill(billId, { today: '2026-02-28', walletId, categoryId, entryId: 'pay-feb' });
      expect(r.cycle).toBe('2026-02');
      expect(r.entry.date).toBe('2026-02-28');
      await expect(repo.payBill(billId, { today: '2026-02-28', walletId, categoryId, entryId: 'pay-feb2' })).rejects.toThrow();
    });

    it('บิล: เพิ่ม/แก้/ลบ · ชื่อว่างหรือกระเป๋าไม่มีจริงถูกปฏิเสธ · เรียงตามชื่อ', async () => {
      await seed();
      await repo.addBill(bill({ id: 'b2', name: 'ค่าน้ำ' }), '2026-11-04');
      await repo.addBill(bill({ id: 'b1', name: 'ก ค่าเน็ต', walletId, categoryId }), '2026-11-04');
      expect((await repo.loadBills()).map((b) => b.id)).toEqual(['b1', 'b2']);
      const saved = await repo.updateBill(bill({ id: 'b2', name: 'ค่าน้ำประปา', amount: 20_000 }));
      expect(saved.amount).toBe(20_000);
      await expect(repo.addBill(bill({ id: 'b3', name: '  ' }), '2026-11-04')).rejects.toThrow(StorageError);
      await expect(repo.addBill(bill({ id: 'b4', walletId: 'ไม่มี' }), '2026-11-04')).rejects.toThrow(StorageError);
      await expect(repo.addBill(bill({ id: 'b1' }), '2026-11-04')).rejects.toThrow();
      const removed = await repo.deleteBill('b2');
      expect(removed.id).toBe('b2');
      expect((await repo.loadBills()).map((b) => b.id)).toEqual(['b1']);
      await expect(repo.deleteBill('b2')).rejects.toThrow(StorageError);
    });

    it('เก็บถาวรบิลที่จ่ายแล้ว: สถานะจ่ายคงเดิม จ่ายไม่ได้ขณะเก็บถาวร · นำกลับมาแสดงได้ (แทนการลบที่กู้คืนไม่ได้)', async () => {
      await seed();
      await repo.addBill(bill(), '2026-11-04');
      await repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'pay-1' });
      const paid = (await repo.loadBills())[0]!;
      const archived = await repo.updateBill({ ...paid, archived: true });
      expect(archived.archived).toBe(true);
      expect(archived.lastPaidMonth).toBe('2026-11');
      const reloaded = (await repo.loadBills())[0]!;
      expect(reloaded).toMatchObject({ id: billId, archived: true, lastPaidMonth: '2026-11' });
      await expect(repo.payBill(billId, { today: '2026-11-05', walletId, categoryId, entryId: 'pay-2' })).rejects.toThrow();
      await repo.updateBill({ ...reloaded, archived: false });
      const back = (await repo.loadBills())[0]!;
      expect(back.archived).not.toBe(true);
      expect(back.lastPaidMonth).toBe('2026-11');
      expect((await repo.loadLedger()).entries.some((e) => e.id === 'pay-1')).toBe(true);
    });

    it('จ่ายบิล (R15): รายจ่าย recurring + lastPaidMonth ในครั้งเดียว · จ่ายซ้ำรอบเดิมไม่ได้ · เลิกทำคืนสถานะ', async () => {
      await seed();
      await repo.addBill(bill(), '2026-11-04');
      const r = await repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'pay-1' });
      expect(r.cycle).toBe('2026-11');
      expect(r.entry).toMatchObject({ id: 'pay-1', source: 'recurring' });
      expect(r.entry.lines).toEqual([
        { accountId: categoryId, amount: 59_900 },
        { accountId: walletId, amount: -59_900 },
      ]);
      expect((await repo.loadBills())[0]?.lastPaidMonth).toBe('2026-11');
      await expect(repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'pay-2' })).rejects.toThrow();
      const { accounts, entries } = await repo.loadLedger();
      expect(entries.filter((e) => e.source === 'recurring')).toHaveLength(1);
      expect(runIntegrityCheck(accounts, entries).ok).toBe(true);

      await repo.undoPayBill({ entryId: 'pay-1', billId: billId, cycle: r.cycle, before: r.before });
      expect((await repo.loadBills())[0]?.lastPaidMonth).toBeUndefined();
      expect((await repo.loadLedger()).entries.some((e) => e.id === 'pay-1')).toBe(false);
    });

    it('จ่ายบิลด้วยยอดต่างจากยอดบิล (R15): บันทึกตามยอดที่จ่ายจริง · ยอดไม่ถูกต้องถูกปฏิเสธและไม่เขียนอะไร', async () => {
      await seed();
      await repo.addBill(bill(), '2026-11-04');
      const before = (await repo.loadLedger()).entries.length;
      for (const bad of [0, -100, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
        await expect(repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'p-bad', amount: bad }), String(bad)).rejects.toThrow(StorageError);
      }
      expect((await repo.loadLedger()).entries).toHaveLength(before);
      expect((await repo.loadBills())[0]?.lastPaidMonth).toBeUndefined();
      const r = await repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'pay-custom', amount: 123_45 });
      expect(r.entry.lines).toEqual([{ accountId: categoryId, amount: 123_45 }, { accountId: walletId, amount: -123_45 }]);
      expect((await repo.loadBills())[0]?.lastPaidMonth).toBe('2026-11');
      const { accounts, entries } = await repo.loadLedger();
      expect(runIntegrityCheck(accounts, entries).ok).toBe(true);
      expect(balanceOf(walletId, entries)).toBe(540_841 - 123_45);
      // ไม่ระบุยอด = ยอดบิล (พฤติกรรมเดิม) · ยกเลิกการจ่ายคืนสถานะเหมือนเดิม
      const cancelled = await repo.cancelBillPayment('pay-custom');
      expect(cancelled.bill?.lastPaidMonth).toBeUndefined();
      const same = await repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'pay-default' });
      expect(same.entry.lines[0]?.amount).toBe(59_900);
    });

    it('จ่ายบิลไม่มีกระเป๋า/ไม่มีบิล = ปฏิเสธและไม่เขียนอะไร', async () => {
      await seed();
      await repo.addBill(bill(), '2026-11-04');
      const before = (await repo.loadLedger()).entries.length;
      await expect(repo.payBill(billId, { today: '2026-11-04', entryId: 'p' })).rejects.toThrow();
      await expect(repo.payBill('ไม่มี', { today: '2026-11-04', walletId, categoryId, entryId: 'p' })).rejects.toThrow();
      expect((await repo.loadLedger()).entries).toHaveLength(before);
      expect((await repo.loadBills())[0]?.lastPaidMonth).toBeUndefined();
    });

    it('ยกเลิกการจ่าย: ลบรายการจ่ายจากสมุด = คืน lastPaidMonth · รายการ recurring แก้ตรงๆ ไม่ได้', async () => {
      await seed();
      await repo.addBill(bill(), '2026-11-04');
      await repo.payBill(billId, { today: '2026-11-04', walletId, categoryId, entryId: 'pay-1' });
      await expect(repo.updateEntry('pay-1', spend('pay-1', 1))).rejects.toThrow(StorageError);
      const cancelled = await repo.cancelBillPayment('pay-1');
      expect(cancelled.entry.id).toBe('pay-1');
      expect(cancelled.bill?.lastPaidMonth).toBeUndefined();

      await repo.payBill(billId, { today: '2026-11-04', walletId: walletId2, categoryId, entryId: 'pay-2' });
      const latest = await repo.cancelLatestBillPayment(billId);
      expect(latest.entry.id).toBe('pay-2');
      expect((await repo.loadBills())[0]?.lastPaidMonth).toBeUndefined();
      await expect(repo.cancelBillPayment('nope')).rejects.toThrow(StorageError);
    });

    it('ค่าตั้งค่า: ค่าเริ่มต้นว่าง · บันทึกแทนทั้งชุด · ค่าผิดรูปถูกปฏิเสธ', async () => {
      await seed();
      expect(await repo.loadSettings()).toEqual({});
      const saved = await repo.saveSettings({ payDay: 25, monthlyBudget: 1_000_000 });
      expect(saved).toEqual({ payDay: 25, monthlyBudget: 1_000_000 });
      expect(await repo.loadSettings()).toEqual(saved);
      await repo.saveSettings({ payDay: 1 });
      expect(await repo.loadSettings()).toEqual({ payDay: 1 });
      await expect(repo.saveSettings({ payDay: 40 })).rejects.toThrow(StorageError);
      await expect(repo.saveSettings({ monthlyBudget: -1 })).rejects.toThrow(StorageError);
      expect(await repo.loadSettings()).toEqual({ payDay: 1 });
    });

    it('patchSettings: เปลี่ยนเฉพาะคีย์ที่ส่ง คีย์อื่นคงเดิม · null/อาร์เรย์ว่าง = ลบ · ค่าผิดถูกปฏิเสธโดยไม่แตะค่าเดิม', async () => {
      await seed();
      await repo.saveSettings({ payDay: 25, monthlyBudget: 1_000_000, monthlySavingsGoal: 500_000 });
      // เปลี่ยน payDay อย่างเดียว: คีย์อื่นต้องอยู่ครบ (ต่างจาก saveSettings ที่แทนทั้งชุด)
      expect(await repo.patchSettings({ payDay: 28 })).toEqual({ payDay: 28, monthlyBudget: 1_000_000, monthlySavingsGoal: 500_000 });
      expect(await repo.loadSettings()).toEqual({ payDay: 28, monthlyBudget: 1_000_000, monthlySavingsGoal: 500_000 });
      // ตั้งรายชื่อสินทรัพย์เกษียณแล้วเปลี่ยนค่าอื่น: รายชื่อต้องไม่หาย
      await repo.patchSettings({ retirementAssetIds: ['a1', 'a2'] });
      expect((await repo.patchSettings({ monthlyBudget: 2_000_000 })).retirementAssetIds).toEqual(['a1', 'a2']);
      // null = ลบ · อาร์เรย์ว่าง = ลบ · undefined = ไม่แตะ
      expect(await repo.patchSettings({ monthlySavingsGoal: null, retirementAssetIds: [], payDay: undefined })).toEqual({ payDay: 28, monthlyBudget: 2_000_000 });
      // ค่าผิดถูกปฏิเสธ และค่าเดิมไม่เปลี่ยน
      await expect(repo.patchSettings({ payDay: 40 })).rejects.toThrow(StorageError);
      await expect(repo.patchSettings({ monthlyBudget: -5 })).rejects.toThrow(StorageError);
      expect(await repo.loadSettings()).toEqual({ payDay: 28, monthlyBudget: 2_000_000 });
      // patch ว่าง = ไม่เปลี่ยนอะไร
      expect(await repo.patchSettings({})).toEqual({ payDay: 28, monthlyBudget: 2_000_000 });
    });

    it('ป้ายภาษี (taxRmfAssetIds/taxThaiEsgAssetIds): ติดป้ายได้ประเภทเดียว · เปลี่ยนค่าอื่นแล้วป้ายไม่หาย · saveSettings ที่ไม่ส่งป้ายคงป้ายเดิม · null/ว่าง = ลบ', async () => {
      await seed();
      await repo.patchSettings({ taxRmfAssetIds: ['r1', 'r2'], taxThaiEsgAssetIds: ['e1'] });
      expect(await repo.loadSettings()).toEqual({ taxRmfAssetIds: ['r1', 'r2'], taxThaiEsgAssetIds: ['e1'] });
      // ซ้อนกันสองประเภทถูกปฏิเสธ และค่าเดิมไม่เปลี่ยน
      await expect(repo.patchSettings({ taxThaiEsgAssetIds: ['r1'] })).rejects.toThrow(StorageError);
      expect(await repo.loadSettings()).toEqual({ taxRmfAssetIds: ['r1', 'r2'], taxThaiEsgAssetIds: ['e1'] });
      // เปลี่ยนค่าอื่น/แทนทั้งชุดโดยไม่ส่งป้าย: ป้ายคงเดิม
      await repo.patchSettings({ payDay: 5 });
      await repo.saveSettings({ payDay: 6 });
      expect(await repo.loadSettings()).toEqual({ payDay: 6, taxRmfAssetIds: ['r1', 'r2'], taxThaiEsgAssetIds: ['e1'] });
      // ย้ายสินทรัพย์จาก RMF ไป Thai ESG ต้องส่งทั้งสองคีย์ในคำขอเดียว
      await repo.patchSettings({ taxRmfAssetIds: ['r2'], taxThaiEsgAssetIds: ['e1', 'r1'] });
      expect(await repo.loadSettings()).toEqual({ payDay: 6, taxRmfAssetIds: ['r2'], taxThaiEsgAssetIds: ['e1', 'r1'] });
      // ลบ: null หรืออาร์เรย์ว่าง
      await repo.patchSettings({ taxRmfAssetIds: null, taxThaiEsgAssetIds: [] });
      expect(await repo.loadSettings()).toEqual({ payDay: 6 });
    });

    it('saveSettings: ไม่ส่ง dcaPlans/retirementAssetIds = คงเดิม แต่ส่งอาร์เรย์ว่าง = ลบ (พฤติกรรมเดิมไม่เปลี่ยนหลังย้ายไปทำฝั่งฐานข้อมูล)', async () => {
      await seed();
      await repo.patchSettings({ retirementAssetIds: ['a1'] });
      await repo.saveSettings({ payDay: 3 });
      expect(await repo.loadSettings()).toEqual({ payDay: 3, retirementAssetIds: ['a1'] });
      await repo.saveSettings({ payDay: 4, retirementAssetIds: [] });
      expect(await repo.loadSettings()).toEqual({ payDay: 4 });
    });

    it('updateSettings: คำนวณจากค่าล่าสุด แตะเฉพาะคีย์ที่ประกาศ · ว่าง = ลบ · แตะคีย์นอกขอบเขตหรือค่าผิดถูกปฏิเสธโดยไม่แตะค่าเดิม', async () => {
      await seed();
      await repo.saveSettings({ payDay: 5, monthlyBudget: 1_000_000 });
      // เพิ่มเข้ารายชื่อจากค่าล่าสุด (ไม่ใช่จากสำเนาเก่า)
      await repo.patchSettings({ retirementAssetIds: ['a1'] });
      const added = await repo.updateSettings(['retirementAssetIds'], (cur) => ({ retirementAssetIds: [...(cur.retirementAssetIds ?? []), 'a2'] }));
      expect(added).toEqual({ payDay: 5, monthlyBudget: 1_000_000, retirementAssetIds: ['a1', 'a2'] });
      expect(await repo.loadSettings()).toEqual(added);
      // ว่าง = ลบคีย์
      expect(await repo.updateSettings(['retirementAssetIds'], () => ({ retirementAssetIds: null }))).toEqual({ payDay: 5, monthlyBudget: 1_000_000 });
      // แตะคีย์นอกขอบเขตที่ประกาศ = ข้อผิดพลาด ค่าเดิมคงอยู่
      await expect(repo.updateSettings(['retirementAssetIds'], () => ({ payDay: 9 }))).rejects.toThrow(StorageError);
      // ค่าผิดถูกปฏิเสธ
      await expect(repo.updateSettings(['payDay'], () => ({ payDay: 99 }))).rejects.toThrow(StorageError);
      expect(await repo.loadSettings()).toEqual({ payDay: 5, monthlyBudget: 1_000_000 });
      // ป้ายภาษีซ้อนสองประเภทถูกปฏิเสธ
      await repo.patchSettings({ taxRmfAssetIds: ['r1'] });
      await expect(repo.updateSettings(['taxThaiEsgAssetIds'], () => ({ taxThaiEsgAssetIds: ['r1'] }))).rejects.toThrow(StorageError);
    });

    it('เตือนสำรองข้อมูล: lastBackupAt/backupSnoozeUntil เขียนผ่าน updateSettings ได้ · ไม่ทับคีย์อื่น · ฟอร์มตั้งค่า (saveSettings) ไม่ลบทิ้ง · วันที่ผิดถูกปฏิเสธ', async () => {
      await seed();
      await repo.saveSettings({ payDay: 5 });
      await repo.updateSettings(['backupSnoozeUntil'], () => ({ backupSnoozeUntil: '2026-11-23' }));
      expect(await repo.updateSettings(['lastBackupAt', 'backupSnoozeUntil'], () => ({ lastBackupAt: '2026-11-20', backupSnoozeUntil: null }))).toEqual({ payDay: 5, lastBackupAt: '2026-11-20' });
      // ฟอร์มตั้งค่ารายเดือนหน้าบิลแทนทั้งชุด แต่ไม่รู้จักสองคีย์นี้ → ต้องไม่ถูกลบ
      await repo.saveSettings({ payDay: 6 });
      expect(await repo.loadSettings()).toEqual({ payDay: 6, lastBackupAt: '2026-11-20' });
      await expect(repo.updateSettings(['lastBackupAt'], () => ({ lastBackupAt: '2026-02-30' }))).rejects.toThrow(StorageError);
      expect(await repo.loadSettings()).toEqual({ payDay: 6, lastBackupAt: '2026-11-20' });
    });

    it('ธีมสี: theme เขียนผ่าน updateSettings ได้ · null = ตามเครื่อง (ลบคีย์) · ฟอร์มตั้งค่า (saveSettings) ไม่ลบทิ้ง · ค่าผิดถูกปฏิเสธ', async () => {
      await seed();
      await repo.saveSettings({ payDay: 5 });
      expect(await repo.updateSettings(['theme'], () => ({ theme: 'light' }))).toEqual({ payDay: 5, theme: 'light' });
      await repo.saveSettings({ payDay: 6 });
      expect(await repo.loadSettings()).toEqual({ payDay: 6, theme: 'light' });
      await expect(repo.updateSettings(['theme'], () => ({ theme: 'blue' as never }))).rejects.toThrow(StorageError);
      expect(await repo.loadSettings()).toEqual({ payDay: 6, theme: 'light' });
      expect(await repo.updateSettings(['theme'], () => ({ theme: null }))).toEqual({ payDay: 6 });
    });

    it('มุมมองเงินเข้า-ออก: cashFlowView เขียนผ่าน updateSettings ได้ · null = ค่าเริ่มต้น (ลบคีย์) · ฟอร์มตั้งค่า (saveSettings) ไม่ลบทิ้ง · ค่าผิดถูกปฏิเสธ', async () => {
      await seed();
      await repo.saveSettings({ payDay: 5 });
      expect(await repo.updateSettings(['cashFlowView'], () => ({ cashFlowView: 'list' }))).toEqual({ payDay: 5, cashFlowView: 'list' });
      await repo.saveSettings({ payDay: 6 });
      expect(await repo.loadSettings()).toEqual({ payDay: 6, cashFlowView: 'list' });
      await expect(repo.updateSettings(['cashFlowView'], () => ({ cashFlowView: 'grid' as never }))).rejects.toThrow(StorageError);
      expect(await repo.updateSettings(['cashFlowView'], () => ({ cashFlowView: null }))).toEqual({ payDay: 6 });
    });

    it('updateSettings + baseline: ค่าของคีย์ที่ประกาศยังเหมือน baseline = เขียนได้ · ต่างแล้ว = SettingsConflictError ไม่เขียนทับ · คีย์อื่นเปลี่ยนไม่นับว่าชน', async () => {
      await seed();
      await repo.saveSettings({ payDay: 5, monthlyBudget: 1_000_000 });
      const baseline = await repo.loadSettings();
      // แท็บอื่นแก้ retirementAssetIds (ไม่อยู่ในฟอร์ม) → ไม่ชน
      await repo.patchSettings({ retirementAssetIds: ['a1'] });
      const ok = await repo.updateSettings(['payDay', 'monthlyBudget'], () => ({ payDay: 6, monthlyBudget: 1_000_000 }), { baseline });
      expect(ok).toEqual({ payDay: 6, monthlyBudget: 1_000_000, retirementAssetIds: ['a1'] });
      // แท็บอื่นแก้ payDay หลังจากนั้น แต่ฟอร์มยังถือ baseline เก่า → ชน ไม่เขียนทับ
      await repo.patchSettings({ payDay: 20 });
      await expect(repo.updateSettings(['payDay', 'monthlyBudget'], () => ({ payDay: 7, monthlyBudget: 1_000_000 }), { baseline })).rejects.toThrow(SettingsConflictError);
      expect((await repo.loadSettings()).payDay).toBe(20);
      // คีย์ที่ไม่มีใน baseline และไม่มีในฐาน = เหมือนกัน
      await repo.patchSettings({ monthlySavingsGoal: null, monthlyBudget: null });
      const b2 = await repo.loadSettings();
      expect(await repo.updateSettings(['monthlySavingsGoal'], () => ({ monthlySavingsGoal: 300_000 }), { baseline: b2 })).toEqual({ payDay: 20, retirementAssetIds: ['a1'], monthlySavingsGoal: 300_000 });
    });

    it('renameCategory: เปลี่ยนเฉพาะชื่อที่แสดงของหมวดรายรับ/รายจ่าย (รหัส ชนิด สกุลเงิน ยอด รายการไม่เปลี่ยน) · ว่าง/ยาวเกิน/ซ้ำประเภทเดียวกัน/ไม่ใช่หมวด/ไม่มีอยู่ = StorageError ไม่เปลี่ยนอะไร', async () => {
      await seed();
      await repo.appendEntry({ id: 'rc1', date: '2026-11-02', memo: 'ทดสอบ', lines: [{ accountId: categoryId, amount: 4_500 }, { accountId: walletId, amount: -4_500 }] });
      const before = await repo.loadLedger();
      const expenses = before.accounts.filter((a) => a.type === 'expense');
      const incomes = before.accounts.filter((a) => a.type === 'income');
      expect(expenses.length).toBeGreaterThanOrEqual(2);
      expect(incomes.length).toBeGreaterThanOrEqual(1);
      const target = before.accounts.find((a) => a.id === categoryId)!;
      const sibling = expenses.find((a) => a.id !== categoryId)!;
      const income = incomes[0]!;
      const balanceBefore = balanceOf(categoryId, before.entries);

      const renamed = await repo.renameCategory(categoryId, '  หมวดใหม่  ');
      expect(renamed).toMatchObject({ id: categoryId, type: target.type, currency: target.currency, name: 'หมวดใหม่' });
      const after = await repo.loadLedger();
      expect(after.accounts.find((a) => a.id === categoryId)?.name).toBe('หมวดใหม่');
      expect(after.accounts.map((a) => a.id).sort()).toEqual(before.accounts.map((a) => a.id).sort());
      expect(after.entries).toEqual(before.entries);
      expect(balanceOf(categoryId, after.entries)).toBe(balanceBefore);
      expect(runIntegrityCheck(after.accounts, after.entries).ok).toBe(true);
      for (const a of after.accounts) if (a.id !== categoryId) expect(a, a.id).toEqual(before.accounts.find((b) => b.id === a.id));
      await expect(repo.renameCategory(categoryId, 'หมวดใหม่')).resolves.toMatchObject({ name: 'หมวดใหม่' });
      // รายรับตั้งชื่อซ้ำกับหมวดรายจ่ายได้ (คนละประเภท)
      await expect(repo.renameCategory(income.id, sibling.name)).resolves.toMatchObject({ id: income.id, name: sibling.name });

      const bad: [string, string][] = [
        [categoryId, ''],
        [categoryId, '   '],
        [categoryId, 'x'.repeat(201)],
        [categoryId, sibling.name],
        [categoryId, '  ' + sibling.name.toUpperCase() + '  '],
        [categoryId, 'หมวด​ใหม่'],
        [walletId, 'เปลี่ยนชื่อกระเป๋าด้วยทางหมวด'],
        ['opening', 'ยอดยกมาใหม่'],
        ['no-such-account', 'ไม่มี'],
      ];
      for (const [id, name] of bad) await expect(repo.renameCategory(id, name), `${id} / ${name}`).rejects.toThrow(StorageError);
      const end = await repo.loadLedger();
      expect(end.accounts.find((a) => a.id === categoryId)?.name).toBe('หมวดใหม่');
      expect(end.accounts.find((a) => a.id === walletId)?.name).toBe(after.accounts.find((a) => a.id === walletId)?.name);
      expect(end.entries).toEqual(after.entries);
    });

    it('เพิ่มหมวด/ซ่อนหมวด (ฟีดแบ็ก 14 พ.ย. 2569): เพิ่มหมวดใหม่ได้ · ซ่อนแล้วฟอร์มไม่เห็นแต่รายการเก่ายังอ้างถึงและยอดเดิม · เปิดกลับได้ · ชื่อว่าง/ซ้ำ/ซ่อนตัวสุดท้าย/ไม่ใช่หมวดถูกปฏิเสธ ไม่เปลี่ยนอะไร', async () => {
      await seed();
      await repo.appendEntry({ id: 'ah1', date: '2026-11-02', memo: 'ทดสอบ', lines: [{ accountId: categoryId, amount: 4_500 }, { accountId: walletId, amount: -4_500 }] });
      const before = await repo.loadLedger();
      const balanceBefore = balanceOf(categoryId, before.entries);

      // เพิ่มหมวดใหม่ (รายจ่าย/รายรับ) · ตัดช่องว่าง · ไม่ซ้ำ
      const added = await repo.addCategory({ id: 'cat-new-1', type: 'expense', name: '  ค่ากาแฟ  ' });
      expect(added).toMatchObject({ id: 'cat-new-1', type: 'expense', name: 'ค่ากาแฟ', currency: 'THB' });
      expect(added.archived).not.toBe(true);
      const addedIncome = await repo.addCategory({ id: 'cat-new-2', type: 'income', name: 'ค่ากาแฟ' }); // คนละประเภทใช้ชื่อเดียวกันได้
      expect(addedIncome.type).toBe('income');
      const afterAdd = await repo.loadLedger();
      expect(afterAdd.accounts.find((a) => a.id === 'cat-new-1')?.name).toBe('ค่ากาแฟ');
      expect(afterAdd.entries).toEqual(before.entries);

      // ซ่อนหมวดที่มีรายการแล้ว: archived เปลี่ยน รายการ/ยอด/ชื่อไม่เปลี่ยน
      const hidden = await repo.setCategoryHidden(categoryId, true);
      expect(hidden).toMatchObject({ id: categoryId, archived: true });
      const afterHide = await repo.loadLedger();
      const hiddenAcc = afterHide.accounts.find((a) => a.id === categoryId)!;
      expect(hiddenAcc.archived).toBe(true);
      expect(hiddenAcc.name).toBe(before.accounts.find((a) => a.id === categoryId)?.name);
      expect(afterHide.entries).toEqual(before.entries);
      expect(balanceOf(categoryId, afterHide.entries)).toBe(balanceBefore);
      expect(runIntegrityCheck(afterHide.accounts, afterHide.entries).ok).toBe(true);
      for (const a of afterHide.accounts) if (a.id !== categoryId) expect(a, a.id).toEqual(afterAdd.accounts.find((b) => b.id === a.id));

      // เปิดกลับ
      const shown = await repo.setCategoryHidden(categoryId, false);
      expect(shown.archived).not.toBe(true);
      expect((await repo.loadLedger()).accounts.find((a) => a.id === categoryId)?.archived).not.toBe(true);

      // ปฏิเสธ: ชื่อว่าง/ซ้ำ/ยาวเกิน/อักขระมองไม่เห็น · ซ้ำกับหมวดที่ซ่อน
      await repo.setCategoryHidden('cat-new-1', true);
      const badAdd: [string, 'income' | 'expense', string][] = [
        ['x1', 'expense', ''],
        ['x2', 'expense', '   '],
        ['x3', 'expense', 'x'.repeat(201)],
        ['x4', 'expense', before.accounts.find((a) => a.id === categoryId)!.name],
        ['x5', 'expense', 'ค่ากาแฟ'], // ซ้ำกับหมวดที่ซ่อนอยู่
        ['x6', 'expense', 'หมวด​ใหม่'],
      ];
      for (const [id, type, name] of badAdd) await expect(repo.addCategory({ id, type, name }), name).rejects.toThrow(StorageError);
      await expect(repo.addCategory({ id: 'cat-new-1', type: 'expense', name: 'ชื่ออื่นแต่รหัสซ้ำ' })).rejects.toThrow(StorageError);

      // ปฏิเสธ: ซ่อนตัวสุดท้ายของประเภท · ไม่ใช่หมวด · ไม่มีอยู่ · ซ่อน/เปิดซ้ำสถานะเดิม
      const now = await repo.loadLedger();
      const visibleIncome = now.accounts.filter((a) => a.type === 'income' && !a.archived && !a.id.startsWith('inv-'));
      for (const inc of visibleIncome.slice(0, -1)) await repo.setCategoryHidden(inc.id, true);
      const lastIncome = visibleIncome[visibleIncome.length - 1]!;
      await expect(repo.setCategoryHidden(lastIncome.id, true)).rejects.toThrow(StorageError);
      for (const id of [walletId, 'opening', 'no-such-account']) await expect(repo.setCategoryHidden(id, true), id).rejects.toThrow(StorageError);
      await expect(repo.setCategoryHidden('cat-new-1', true)).rejects.toThrow(StorageError); // ซ่อนอยู่แล้ว
      await expect(repo.setCategoryHidden(categoryId, false)).rejects.toThrow(StorageError); // เปิดอยู่แล้ว
      const end = await repo.loadLedger();
      expect(end.entries).toEqual(before.entries);
      expect(runIntegrityCheck(end.accounts, end.entries).ok).toBe(true);
    });

    it('renameWallet: เปลี่ยนเฉพาะชื่อที่แสดง (รหัส ชนิด สกุลเงิน ยอด รายการไม่เปลี่ยน) · ชื่อว่าง/ยาวเกิน/ซ้ำ/ไม่ใช่กระเป๋า/ไม่มีอยู่ = StorageError ไม่เปลี่ยนอะไร', async () => {
      await seed();
      await repo.appendEntry({ id: 'rn1', date: '2026-11-02', memo: 'ทดสอบ', lines: [{ accountId: categoryId, amount: 12_300 }, { accountId: walletId, amount: -12_300 }] });
      const before = await repo.loadLedger();
      const beforeWallet = before.accounts.find((a) => a.id === walletId)!;
      const balanceBefore = balanceOf(walletId, before.entries);
      const otherName = before.accounts.find((a) => a.id === walletId2)!.name;

      // เปลี่ยนชื่อสำเร็จ: ตัดช่องว่างหัวท้าย · คืนบัญชีเดิมที่ชื่อใหม่
      const renamed = await repo.renameWallet(walletId, '  เงินสดหลัก  ');
      expect(renamed).toMatchObject({ id: walletId, type: beforeWallet.type, currency: beforeWallet.currency, name: 'เงินสดหลัก' });
      const after = await repo.loadLedger();
      expect(after.accounts.find((a) => a.id === walletId)?.name).toBe('เงินสดหลัก');
      // ทุกอย่างอื่นคงเดิม: จำนวนบัญชี/รายการ ยอด ความถูกต้อง รหัสบัญชีทุกตัว
      expect(after.accounts.map((a) => a.id).sort()).toEqual(before.accounts.map((a) => a.id).sort());
      expect(after.entries).toHaveLength(before.entries.length);
      expect(balanceOf(walletId, after.entries)).toBe(balanceBefore);
      expect(runIntegrityCheck(after.accounts, after.entries).ok).toBe(true);
      for (const a of after.accounts) if (a.id !== walletId) expect(a, a.id).toEqual(before.accounts.find((b) => b.id === a.id));
      // ตั้งเป็นชื่อเดิมของตัวเองได้ (ไม่นับว่าซ้ำกับตัวเอง)
      await expect(repo.renameWallet(walletId, 'เงินสดหลัก')).resolves.toMatchObject({ name: 'เงินสดหลัก' });

      // ไม่ผ่านกติกา: ทุกกรณีโยน StorageError และชื่อ/ข้อมูลไม่เปลี่ยน
      const bad: [string, string][] = [
        [walletId, ''],
        [walletId, '   '],
        [walletId, 'x'.repeat(201)],
        [walletId, otherName],
        [walletId, '  ' + otherName.toUpperCase() + '  '],
        [categoryId, 'เปลี่ยนชื่อหมวด'],
        ['opening', 'ยอดยกมาใหม่'],
        ['no-such-account', 'ไม่มี'],
      ];
      for (const [id, name] of bad) await expect(repo.renameWallet(id, name), `${id} / ${name}`).rejects.toThrow(StorageError);
      const end = await repo.loadLedger();
      expect(end.accounts).toEqual(after.accounts);
      expect(end.entries).toEqual(after.entries);
    });

    /** ไฟล์สำรองตัวอย่าง: ยอดยกมา + รายจ่าย + บิลที่จ่ายแล้วรอบ 2026-11 (มีรายการจ่ายผูกบิล) + ตั้งค่า */
    const backupData = (): BackupData => {
      const ledger = setup();
      const wallet = ledger.accounts.find((a) => a.type === 'asset')!;
      const category = ledger.accounts.find((a) => a.type === 'expense')!;
      const file = {
        schemaVersion: 2,
        accounts: ledger.accounts,
        entries: [
          ...ledger.entries,
          { id: 'imp-1', date: '2026-11-02', memo: 'ข้าว', source: 'manual', createdAt: '2026-11-02T03:00:00.000Z', lines: [{ accountId: category.id, amount: 5_000 }, { accountId: wallet.id, amount: -5_000 }] },
          { id: 'imp-pay', date: '2026-11-05', memo: 'ค่าเน็ต', source: 'recurring', createdAt: '2026-11-05T03:00:00.000Z', bill: { id: 'imp-bill', cycle: '2026-11' }, lines: [{ accountId: category.id, amount: 59_900 }, { accountId: wallet.id, amount: -59_900 }] },
        ],
        bills: [{ id: 'imp-bill', name: 'ค่าเน็ต', amount: 59_900, dueDay: 5, walletId: wallet.id, categoryId: category.id, lastPaidMonth: '2026-11', startMonth: '2026-10' }],
        settings: { payDay: 25 },
      };
      const parsed = parseBackup(JSON.stringify(file), '2026-11-09');
      if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
      return parsed.data;
    };

    it('นำเข้า: ข้อมูลครบทุกส่วน ยอดต่อบัญชีตรง สถานะบิลคงตามไฟล์ และยกเลิกการจ่ายที่นำเข้ามาได้ (R15)', async () => {
      const data = backupData();
      const result = await repo.importBackup(data);
      expect(result).toEqual({ accounts: data.accounts.length, entries: data.entries.length, bills: 1 });
      const { accounts, entries } = await repo.loadLedger();
      expect(entries.map((e) => e.id).sort()).toEqual(data.entries.map((e) => e.id).sort());
      for (const a of data.accounts) {
        expect(balanceOf(a.id, entries), a.id).toBe(balanceOf(a.id, data.entries));
      }
      expect(accounts.map((a) => a.id).sort()).toEqual(data.accounts.map((a) => a.id).sort());
      expect(entries.filter((e) => e.source === 'system')).toHaveLength(2);
      expect(runIntegrityCheck(accounts, entries).ok).toBe(true);
      expect(await repo.loadBills()).toEqual(data.bills);
      expect(await repo.loadSettings()).toEqual({ payDay: 25 });
      const paid = entries.find((e) => e.id === 'imp-pay')!;
      expect(paid.bill).toEqual({ id: 'imp-bill', cycle: '2026-11' });
      expect(paid.createdAt).toBe('2026-11-05T03:00:00.000Z');
      const cancelled = await repo.cancelLatestBillPayment('imp-bill');
      expect(cancelled.entry.id).toBe('imp-pay');
      expect(cancelled.bill?.lastPaidMonth).toBeUndefined();
    });

    it('นำเข้าซ้ำ/นำเข้าทับข้อมูลเดิม = ปฏิเสธ ไม่ซ้ำซ้อน ไม่แก้ของเดิม', async () => {
      const data = backupData();
      await repo.importBackup(data);
      const before = await repo.loadLedger();
      await expect(repo.importBackup(data)).rejects.toThrow(StorageError);
      const after = await repo.loadLedger();
      expect(after.entries).toHaveLength(before.entries.length);
      expect(after.accounts).toHaveLength(before.accounts.length);
      expect(await repo.loadBills()).toHaveLength(1);
    });

    it('นำเข้าเมื่อมีข้อมูลที่ตั้งต้นเองไว้แล้ว = ปฏิเสธ และของเดิมไม่เปลี่ยน', async () => {
      await seed();
      const before = await repo.loadLedger();
      await expect(repo.importBackup(backupData())).rejects.toThrow(StorageError);
      const after = await repo.loadLedger();
      expect(after.entries.map((e) => e.id)).toEqual(before.entries.map((e) => e.id));
      expect(await repo.loadBills()).toEqual([]);
    });

    it('นำเข้าข้อมูลเสีย (ไม่สมดุล) = ปฏิเสธทั้งก้อน ไม่เหลือข้อมูลค้างครึ่งๆ กลางๆ', async () => {
      const data = backupData();
      const bad = structuredClone(data);
      bad.entries.find((e) => e.id === 'imp-1')!.lines[0]!.amount = 5_001;
      await expect(repo.importBackup(bad)).rejects.toThrow();
      expect(await repo.isEmpty()).toBe(true);
      expect((await repo.loadLedger()).entries).toHaveLength(0);
      expect(await repo.loadBills()).toEqual([]);
      expect(await repo.loadSettings()).toEqual({});
      // ไฟล์ดีนำเข้าได้หลังจากนั้น (ไม่มีสถานะค้างที่ขวาง)
      await repo.importBackup(data);
      expect(await repo.isEmpty()).toBe(false);
    });

    it('ส่งออก: ครบทุกส่วนและสอดคล้องกัน · ล้างทั้งหมดแล้วว่างจริง', async () => {
      await seed();
      await repo.addBill(bill(), '2026-11-04');
      await repo.saveSettings({ payDay: 25 });
      await repo.appendEntry(spend('e1', 5_000));
      const snap = await repo.exportSnapshot(new Date('2026-11-05T00:00:00Z'));
      expect(snap.exportedAt).toBe('2026-11-05T00:00:00.000Z');
      expect(snap.accounts.length).toBeGreaterThan(2);
      expect(snap.entries).toHaveLength(3);
      expect(snap.bills).toHaveLength(1);
      expect(snap.settings).toEqual({ payDay: 25 });
      expect(runIntegrityCheck(snap.accounts, snap.entries).ok).toBe(true);

      await repo.resetAll();
      expect(await repo.isEmpty()).toBe(true);
      expect((await repo.loadLedger()).entries).toHaveLength(0);
      expect(await repo.loadBills()).toEqual([]);
      expect(await repo.loadSettings()).toEqual({});
    });
  });
}
