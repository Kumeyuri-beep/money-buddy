import { createContext, useContext, type ReactNode } from 'react';
import type { AuthResult } from '../app/auth';
import type { MoneyDB } from '../storage/db';
import { db } from '../storage/instance';
import { createVerifyClient, supabase } from '../storage/supabase';
import { checkPasswordWith } from '../storage/verifyPassword';
import { createDexieRepository, type LedgerRepository } from '../storage/ledgerRepository';

/** ข้อมูลที่เก็บในเบราว์เซอร์นี้ (Dexie) · ไม่เคยถูกลบโดยโค้ดย้ายข้อมูล */
const localRepository = createDexieRepository(db);
const RepositoryContext = createContext<LedgerRepository>(localRepository);

/** หน้าจอรับ repository ผ่านที่นี่ ไม่ import db ตรง (M2-C: สลับเป็น Supabase ได้ที่เดียว) */
export function RepositoryProvider({ repository, children }: { repository: LedgerRepository; children: ReactNode }) {
  return <RepositoryContext.Provider value={repository}>{children}</RepositoryContext.Provider>;
}

export function useRepository(): LedgerRepository {
  return useContext(RepositoryContext);
}

/** ข้อมูลในเบราว์เซอร์นี้ (ใช้ดาวน์โหลดสำรองจากหน้าล็อกอิน และเป็นต้นทางของการย้ายข้อมูล) */
export function localLedgerRepository(): LedgerRepository {
  return localRepository;
}

let activeRepository: LedgerRepository | null = null;

/** ตั้ง/ล้าง repository ที่แอปใช้อยู่จริง (ตอนใช้บัญชีออนไลน์) ให้โค้ดนอก React อย่าง ErrorBoundary สำรองข้อมูลจากแหล่งเดียวกับที่ผู้ใช้เห็น */
export function setActiveLedgerRepository(repository: LedgerRepository | null): void {
  activeRepository = repository;
}

/** repository ออนไลน์ที่แอปใช้อยู่ตอนนี้ (null = ยังไม่ได้เปิดใช้บัญชีออนไลน์ หรือออกจากระบบแล้ว) */
export function activeLedgerRepository(): LedgerRepository | null {
  return activeRepository;
}

/** สิ่งที่การ์ด "ข้อมูลเก่าในเครื่องนี้" ต้องใช้ · harness ใส่ฐานจำลองและตัวตรวจรหัสสมมติแทน (เทสต์ไม่แตะฐาน 'money-buddy') */
export interface LegacyDeps {
  db: MoneyDB;
  checkPassword(username: string, password: string, userId: string): Promise<AuthResult>;
}

/** ครอบ Provider นี้ได้เฉพาะใน src/dev/ */
export const LegacyDepsContext = createContext<LegacyDeps>({
  db,
  checkPassword: async (username, password, userId) => {
    const client = createVerifyClient();
    if (!client || !supabase) return { ok: false, message: 'ยังไม่ได้ตั้งค่าการเชื่อมต่อเซิร์ฟเวอร์' };
    const result = await checkPasswordWith(client, username, password, userId);
    if (!result.ok) return result;
    // อีกแท็บอาจสลับบัญชีระหว่างหน้าต่างเปิดอยู่
    const session = (await supabase.auth.getSession()).data.session;
    return session?.user.id === userId ? result : { ok: false, message: 'บัญชีที่เข้าสู่ระบบเปลี่ยนไป โหลดหน้าใหม่' };
  },
});
