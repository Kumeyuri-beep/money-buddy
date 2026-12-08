import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { EXPECTED_USER_HEADER } from '../../src/storage/expectedUser';
import { createUserImageStore } from '../../src/storage/userImages';

type Call = { table: string; op: string; args: unknown[]; filters: [string, unknown][]; header: string | null };

function fake(result: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const headers = new Headers();
      const call: Call = { table, op: '', args: [], filters: [], header: null };
      const builder = {
        headers,
        select: (...a: unknown[]) => ((call.op = 'select'), (call.args = a), builder),
        upsert: (...a: unknown[]) => ((call.op = 'upsert'), (call.args = a), builder),
        delete: () => ((call.op = 'delete'), builder),
        eq: (k: string, v: unknown) => (call.filters.push([k, v]), builder),
        then(resolve: (v: unknown) => unknown) {
          call.header = headers.get(EXPECTED_USER_HEADER);
          calls.push(call);
          return Promise.resolve({ data: result.data ?? null, error: result.error ?? null }).then(resolve);
        },
      };
      return builder;
    },
  };
  return { calls, client: client as unknown as SupabaseClient };
}

const ME = '11111111-1111-1111-1111-111111111111';

describe('ที่เก็บรูปของผู้ใช้', () => {
  it('โหลดเฉพาะแถวของผู้ใช้ที่หน้าจอตั้งใจ (แท็บค้างคนละบัญชีไม่ได้รูปของอีกคน)', async () => {
    const { calls, client } = fake({ data: [{ slot: 'logo', mime: 'image/webp', data: 'UklGRg==' }] });
    expect(await createUserImageStore(client, ME).load()).toEqual([{ slot: 'logo', mime: 'image/webp', data: 'UklGRg==' }]);
    expect(calls[0]).toMatchObject({ table: 'user_images', op: 'select', filters: [['user_id', ME]] });
  });

  it('โหลด: ทิ้งแถวที่ช่องหรือชนิดไม่รู้จัก', async () => {
    const { client } = fake({
      data: [
        { slot: 'banner', mime: 'image/webp', data: 'AAAA' },
        { slot: 'logo', mime: 'image/svg+xml', data: 'AAAA' },
        { slot: 'avatar', mime: 'image/jpeg', data: 5 },
        { slot: 'avatar', mime: 'image/jpeg', data: '/9j/' },
      ],
    });
    expect(await createUserImageStore(client, ME).load()).toEqual([{ slot: 'avatar', mime: 'image/jpeg', data: '/9j/' }]);
  });

  it('บันทึกทับช่องเดิม พร้อมหัวคำขอบอกบัญชี', async () => {
    const { calls, client } = fake({});
    await createUserImageStore(client, ME).save({ slot: 'avatar', mime: 'image/webp', data: 'UklGRg==' });
    expect(calls[0]).toMatchObject({ table: 'user_images', op: 'upsert', header: ME });
    expect(calls[0]!.args).toEqual([{ user_id: ME, slot: 'avatar', mime: 'image/webp', data: 'UklGRg==' }, { onConflict: 'user_id,slot' }]);
  });

  it('ลบเฉพาะช่องที่สั่งของตัวเอง', async () => {
    const { calls, client } = fake({});
    await createUserImageStore(client, ME).remove('logo');
    expect(calls[0]).toMatchObject({ op: 'delete', header: ME, filters: [['user_id', ME], ['slot', 'logo']] });
  });

  it('error ไม่พาเนื้อแถว (รูป) ขึ้นไปในข้อความ', async () => {
    const { client } = fake({ error: { code: '23514', message: 'violates check constraint Failing row contains (SECRETBASE64)' } });
    const store = createUserImageStore(client, ME);
    for (const run of [() => store.load(), () => store.save({ slot: 'logo', mime: 'image/webp', data: 'x' }), () => store.remove('logo')]) {
      await expect(run()).rejects.toThrow();
      await run().catch((e: Error) => expect(e.message).not.toContain('SECRETBASE64'));
    }
  });
});
