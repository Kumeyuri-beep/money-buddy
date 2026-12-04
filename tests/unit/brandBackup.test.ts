import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseBackup } from '../../src/domain/backup/parseBackup';
import { buildInitialLedger } from '../../src/app/setup';
import { MoneyDB } from '../../src/storage/db';
import { createDexieRepository } from '../../src/storage/ledgerRepository';

/** ชื่อเมนู/ชื่อแอป/โลโก้ (home v2 PR 4) ไปกับไฟล์สำรองและนำเข้ากลับได้ · ค่าผิดรูปในไฟล์ถูกปฏิเสธ */
const opened: MoneyDB[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.delete()));
});
const fresh = () => {
  const db = new MoneyDB(`brand-backup-${Math.random().toString(36).slice(2)}`);
  opened.push(db);
  return createDexieRepository(db);
};

describe('ไฟล์สำรองกับชื่อเมนูและโลโก้', () => {
  it('ไปกลับ: ตั้งชื่อ → ส่งออก → parseBackup → นำเข้าฐานเปล่า → ค่าเดิม', async () => {
    const a = fresh();
    await a.saveInitialLedger(buildInitialLedger([{ name: 'เงินสด', opening: '0' }], '2026-12-01'));
    await a.updateSettings(['menuNames', 'brand'], () => ({ menuNames: { ledger: 'สมุดเงิน' }, brand: { appName: 'เงินบ้าน', logoColor: 'teal' } }));
    const snap = await a.exportSnapshot();
    const parsed = parseBackup(JSON.stringify(snap), '2026-12-04');
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    const b = fresh();
    await b.importBackup(parsed.data);
    const s = await b.loadSettings();
    expect(s.menuNames).toEqual({ ledger: 'สมุดเงิน' });
    expect(s.brand).toEqual({ appName: 'เงินบ้าน', logoColor: 'teal' });
  });
  it('ไฟล์ที่มีสีโลโก้นอกรายการ = ไม่ผ่านการตรวจ', async () => {
    const a = fresh();
    await a.saveInitialLedger(buildInitialLedger([{ name: 'เงินสด', opening: '0' }], '2026-12-01'));
    const snap = (await a.exportSnapshot()) as unknown as Record<string, unknown>;
    const bad = { ...snap, settings: { ...((snap.settings as object) ?? {}), brand: { logoColor: '#000000' } } };
    const parsed = parseBackup(JSON.stringify(bad), '2026-12-04');
    expect(parsed.ok).toBe(false);
  });
});
