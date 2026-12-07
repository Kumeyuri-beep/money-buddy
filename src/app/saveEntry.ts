/**
 * บันทึกรายการใหม่แบบลองซ้ำได้ (ทาง ก. · docs/proposals/offline-entry.md ข้อ 3)
 * ฟอร์มกำหนดรหัสรายการครั้งเดียวต่อร่าง แล้วส่งรหัสเดิมทุกครั้งที่ลองใหม่ · ไม่เก็บอะไรลงเครื่อง
 */
import { hasCode } from '../domain/errors/coded';
import type { Entry, NewEntry } from '../domain/ledger/types';
import type { LedgerRepository } from '../storage/ledgerRepository';
import { StorageError } from '../storage/repository';

/** ครั้งก่อนบันทึกเข้าแล้ว แต่ข้อมูลในฟอร์มถูกแก้หลังจากนั้น: ไม่เขียนทับ ไม่ออกรหัสใหม่เอง ให้ผู้ใช้ตัดสิน */
export class EntryAlreadySavedError extends StorageError {
  constructor() {
    super('รายการนี้บันทึกไปแล้วด้วยข้อมูลก่อนแก้ ยังไม่ได้เขียนทับ ตรวจในรายการล่าสุด ถ้าต้องแก้ให้แก้ที่รายการนั้น');
    this.name = 'EntryAlreadySavedError';
  }
}

const lineKeys = (lines: Entry['lines']): string => JSON.stringify(lines.map((l) => [l.accountId, l.amount]).sort());

export async function saveNewEntry(repo: Pick<LedgerRepository, 'appendEntry' | 'loadLedger'>, input: NewEntry): Promise<Entry> {
  try {
    return await repo.appendEntry(input);
  } catch (error) {
    // เฉพาะรหัสรายการซ้ำ (คีย์หลักของ entries) · ซ้ำแบบอื่นไม่ได้แปลว่ารายการนี้เข้าแล้ว
    if (!hasCode(error) || error.code !== 'store.entryIdExists') throw error;
    const saved = (await repo.loadLedger()).entries.find((e) => e.id === input.id);
    if (!saved) throw error;
    // ไม่เทียบเวลาที่สร้าง: ตั้งใหม่ทุกครั้งที่ส่ง
    const same = saved.date === input.date && saved.memo === (input.memo ?? '') && lineKeys(saved.lines) === lineKeys(input.lines);
    if (!same) throw new EntryAlreadySavedError();
    return saved;
  }
}

export function isNetworkError(error: unknown): boolean {
  if (hasCode(error) && error.code === 'store.network') return true;
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

export const SAVE_RETRY_TEXT = 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ข้อมูลที่กรอกยังอยู่ อย่าเพิ่งปิดหรือล้าง กด "ลองอีกครั้ง" จะไม่บันทึกซ้ำ';
