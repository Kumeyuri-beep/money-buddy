import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createUserImageStore, type UserImage } from '../../src/storage/userImages';
import { loadAdmin } from '../../scripts/lib/admin.mjs';
import { asWebClient, authErrorText, liveOptionsFor, wipeUserTables } from './liveHelpers';

/**
 * ยืนยันกับ Supabase จริงว่า user_images (migration 20261210000400) บันทึก/อ่าน/ลบได้ และสองบัญชีไม่เห็นกัน
 * รัน: npm run admin:live-contract · ใช้ผู้ใช้ทดสอบ a และ b · รูปเป็นไบต์สังเคราะห์ (หัวไฟล์ + ศูนย์)
 */
const live = inject('liveUsers');
const admin = loadAdmin().client;

type Session = { client: SupabaseClient; id: string };
let a: Session;
let b: Session;

async function signIn(index: number): Promise<Session> {
  const user = live.users[index]!;
  const client = createClient(live.url, live.anonKey, liveOptionsFor(user.id));
  const { data, error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error || !data.user) throw new Error('ล็อกอินผู้ใช้ทดสอบไม่สำเร็จ: ' + authErrorText(error));
  return { client, id: data.user.id };
}

async function wipe(): Promise<void> {
  for (const index of [0, 1]) {
    const user = live.users[index]!;
    if (!user.email.startsWith('livetest-')) throw new Error('หยุด: ไม่ใช่ผู้ใช้ทดสอบ ไม่ลบอะไร');
    await wipeUserTables(admin, user.id, ['user_images']);
  }
}

const webp = (fill: number): string => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'), Buffer.alloc(30, fill)]).toString('base64');
const LOGO: UserImage = { slot: 'logo', mime: 'image/webp', data: webp(1) };
const store = (s: Session, asUser = s.id) => createUserImageStore(asWebClient(s.client), asUser);
const rowsOf = async (userId: string) => {
  const { data, error } = await admin.from('user_images').select('slot, data').eq('user_id', userId).order('slot');
  if (error) throw new Error('อ่านด้วยสิทธิ์ผู้ดูแลไม่สำเร็จ: ' + authErrorText(error));
  return data;
};

describe('user_images: บันทึกและแยกข้อมูลต่อผู้ใช้', () => {
  beforeAll(async () => {
    a = await signIn(0);
    b = await signIn(1);
    await wipe();
  });
  afterAll(wipe);

  it('บันทึก อ่านกลับ เขียนทับ ลบ', async () => {
    await store(a).save(LOGO);
    await store(a).save({ ...LOGO, data: webp(2) });
    await store(a).save({ ...LOGO, slot: 'avatar' });
    expect((await store(a).load()).map((i) => i.slot).sort()).toEqual(['avatar', 'logo']);
    await store(a).remove('avatar');
    expect(await store(a).load()).toEqual([{ ...LOGO, data: webp(2) }]);
  });

  it('B ไม่เห็น แก้ ลบ หรือเขียนแทนของ A ไม่ได้ (REST ตรง)', async () => {
    expect(await store(b).load()).toEqual([]);
    expect((await b.client.from('user_images').select('slot').eq('user_id', a.id)).data).toEqual([]);
    const update = await b.client.from('user_images').update({ data: webp(9) }, { count: 'exact' }).eq('user_id', a.id);
    expect([update.error, update.count]).toEqual([null, 0]);
    const removed = await b.client.from('user_images').delete({ count: 'exact' }).eq('user_id', a.id);
    expect([removed.error, removed.count]).toEqual([null, 0]);
    const insert = await b.client.from('user_images').insert({ user_id: a.id, slot: 'avatar', mime: 'image/webp', data: webp(9) });
    expect(insert.error?.code).toBe('42501');
    expect(await rowsOf(a.id)).toEqual([{ slot: 'logo', data: webp(2) }]);
  });

  it('แท็บค้างของ A ที่เซสชันกลายเป็น B: อ่านได้ว่าง เขียนและลบถูกปฏิเสธ', async () => {
    expect(await store(b, a.id).load()).toEqual([]);
    await expect(store(b, a.id).save(LOGO)).rejects.toThrow('บัญชีที่เข้าสู่ระบบเปลี่ยนไป');
    await expect(store(b, a.id).remove('logo')).rejects.toThrow('บัญชีที่เข้าสู่ระบบเปลี่ยนไป');
    expect(await rowsOf(a.id)).toEqual([{ slot: 'logo', data: webp(2) }]);
    expect(await rowsOf(b.id)).toEqual([]);
  });

  it('ค่าที่ไม่ใช่รูปตามชนิดถูกปฏิเสธ', async () => {
    await expect(store(a).save({ ...LOGO, data: Buffer.from('<svg onload=1></svg>  ').toString('base64') })).rejects.toThrow();
    expect(await rowsOf(a.id)).toEqual([{ slot: 'logo', data: webp(2) }]);
  });
});
