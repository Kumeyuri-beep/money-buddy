import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createSupabaseRepository } from '../../src/storage/supabaseRepository';
import { asWebClient, liveOptionsFor } from '../live/liveHelpers';

/**
 * เทสต์จริงใส่ x-expected-user เป็นค่าตั้งต้นให้คำสั่งตรง · ทางของเว็บ (repository, accountRpc) ต้องใช้ client ที่ถอดค่าตั้งต้นออก
 * ไม่งั้นถ้าโค้ดเว็บลืมส่งหัวคำขอ เทสต์จริงก็ยังผ่าน
 */
function setup() {
  const sent: (string | null)[] = [];
  const base = liveOptionsFor('default-user');
  const client = createClient('http://example.invalid', 'anon-key', {
    ...base,
    global: {
      ...base.global,
      fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get('x-expected-user'));
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json', 'content-range': '0-0/0' } });
      },
    },
  });
  return { client, sent };
}

describe('asWebClient', () => {
  it('คำสั่งตรงใช้ค่าตั้งต้น · ผ่าน asWebClient ไม่มีหัวคำขอเลยทั้งตารางและ RPC', async () => {
    const { client, sent } = setup();
    await client.from('bills').select('*');
    await asWebClient(client).from('bills').select('*');
    await asWebClient(client).rpc('merge_settings', {});
    expect(sent).toEqual(['default-user', null, null]);
  });

  it('repository บน asWebClient ส่งผู้ใช้ของตัวเอง', async () => {
    const { client, sent } = setup();
    await createSupabaseRepository(asWebClient(client), 'me').loadBills();
    expect(new Set(sent)).toEqual(new Set(['me']));
  });

  it('คำสั่งตรงของ client เดิมยังมีค่าตั้งต้นหลังใช้ asWebClient', async () => {
    const { client, sent } = setup();
    await asWebClient(client).from('bills').select('*');
    await client.rpc('merge_settings', {});
    expect(sent).toEqual([null, 'default-user']);
  });
});
