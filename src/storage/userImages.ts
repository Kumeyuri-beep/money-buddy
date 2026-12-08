import type { SupabaseClient } from '@supabase/supabase-js';
import { bindExpectedUser } from './expectedUser';
import { storageErrorFrom } from './supabaseRepository';

/** รูปที่ผู้ใช้อัปโหลด (ตาราง user_images · คนละไม่เกิน 2 แถว) ไม่ใช่ข้อมูลเงิน จึงแยกจาก LedgerRepository และไม่อยู่ในไฟล์สำรอง */
export type ImageSlot = 'logo' | 'avatar';
export type ImageMime = 'image/webp' | 'image/jpeg';

export interface UserImage {
  slot: ImageSlot;
  mime: ImageMime;
  /** base64 บรรทัดเดียว */
  data: string;
}

export interface UserImageStore {
  load(): Promise<UserImage[]>;
  save(image: UserImage): Promise<void>;
  remove(slot: ImageSlot): Promise<void>;
}

const TABLE = 'user_images';

function isUserImage(row: unknown): row is UserImage {
  const r = row as Partial<Record<keyof UserImage, unknown>>;
  return (r.slot === 'logo' || r.slot === 'avatar') && (r.mime === 'image/webp' || r.mime === 'image/jpeg') && typeof r.data === 'string';
}

export function createUserImageStore(client: SupabaseClient, userId: string): UserImageStore {
  const db = bindExpectedUser(client, userId);
  return {
    async load() {
      // กรอง user_id เองด้วย: ตอนอ่านไม่มี trigger ตรวจหัวคำขอ แท็บค้างคนละบัญชีต้องได้ผลว่าง ไม่ใช่รูปของอีกบัญชี
      const { data, error } = await db.from(TABLE).select('slot, mime, data').eq('user_id', userId);
      if (error) throw storageErrorFrom(error);
      return ((data ?? []) as unknown[]).filter(isUserImage).map(({ slot, mime, data: bytes }) => ({ slot, mime, data: bytes }));
    },
    async save({ slot, mime, data }) {
      const { error } = await db.from(TABLE).upsert({ user_id: userId, slot, mime, data }, { onConflict: 'user_id,slot' });
      if (error) throw storageErrorFrom(error);
    },
    async remove(slot) {
      const { error } = await db.from(TABLE).delete().eq('user_id', userId).eq('slot', slot);
      if (error) throw storageErrorFrom(error);
    },
  };
}
