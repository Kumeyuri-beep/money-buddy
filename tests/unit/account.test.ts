import { describe, expect, it } from 'vitest';
import { cooldownState, deleteMyAccount, formatRemaining, PASSWORD_COOLDOWN_HOURS, recordConsent, type RpcApi } from '../../src/app/account';
import { PRIVACY_POLICY, PRIVACY_POLICY_VERSION, PRIVACY_SUMMARY } from '../../src/domain/privacy/policy';

const api = (result: { data?: unknown; error?: { message?: string; code?: string } | null } | 'throw') => {
  const calls: { name: string; args?: Record<string, unknown> }[] = [];
  const impl: RpcApi = {
    rpc: (name, args) => {
      calls.push(args === undefined ? { name } : { name, args });
      if (result === 'throw') return Promise.reject(new Error('Failed to fetch'));
      return Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
    },
  };
  return { impl, calls };
};

const migrations = import.meta.glob('/supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('เวอร์ชันนโยบายต้องอยู่ในรายการอนุญาตของฐานข้อมูล', () => {
  it('PRIVACY_POLICY_VERSION ปัจจุบันถูกเพิ่มใน private.policy_versions โดย migration (ไม่งั้นผู้ใช้ยอมรับไม่ได้)', () => {
    const inserted = Object.values(migrations).some((sql) => new RegExp(`insert into private\\.policy_versions[^;]*'${PRIVACY_POLICY_VERSION}'`, 'i').test(sql));
    expect(Object.keys(migrations).length).toBeGreaterThan(10);
    expect(inserted).toBe(true);
  });
});

describe('หน้ายืนยันล้างข้อมูลบอกว่ารูปไม่ถูกลบ', () => {
  it('ข้อความอยู่ในหน้าต่างยืนยันรหัสผ่าน (ทุกทางที่ล้างข้อมูลผ่านหน้านี้)', () => {
    const gate = import.meta.glob('/src/ui/DataSourceGate.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.values(gate)[0]).toContain('รูปโลโก้และรูปโปรไฟล์ไม่ถูกลบ ลบได้ที่หน้าโปรไฟล์');
  });
});

describe('นโยบายครอบคลุมรูปที่อัปโหลด', () => {
  const section = (id: string) => PRIVACY_POLICY.find((p) => p.id === id)?.paragraphs.join(' ') ?? '';
  it('บอกว่าเก็บรูปอะไร ใครเปิดดูได้ ดาวน์โหลดอย่างไร และหายเมื่อลบบัญชี', () => {
    expect(section('data')).toContain('รูปโปรไฟล์และรูปโลโก้');
    expect(section('access')).toContain('รูปที่คุณอัปโหลด');
    expect(section('rights')).toContain('ไฟล์นี้ไม่รวมรูป');
    expect(section('rights')).toContain('ข้อมูลการเงิน และรูปที่อัปโหลด');
    expect(section('rights')).not.toContain('ดาวน์โหลดข้อมูลทั้งหมดของคุณเป็นไฟล์สำรอง');
  });
});

describe('ฐานข้อมูลรับเฉพาะเวอร์ชันนโยบายปัจจุบัน (ข)', () => {
  const sorted = Object.entries(migrations).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
  it('migration ล่าสุดที่ประกาศ "current-policy-version" ต้องตรงกับ PRIVACY_POLICY_VERSION (กันลืมสลับฉบับปัจจุบันตอนแก้นโยบาย)', () => {
    const declared = sorted
      .map((sql) => /^--\s*current-policy-version:\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(sql)?.[1])
      .filter((v): v is string => v !== undefined);
    expect(declared.length).toBeGreaterThan(0);
    expect(declared[declared.length - 1]).toBe(PRIVACY_POLICY_VERSION);
  });
  it('record_consent ตรวจ is_current และตารางมีฉบับปัจจุบันได้แถวเดียว (unique partial index)', () => {
    const latest = sorted.filter((s) => /create (or replace )?function public\.record_consent/i.test(s)).pop() ?? '';
    expect(latest).toMatch(/v\.is_current/);
    expect(sorted.join('\n')).toMatch(/create unique index[^;]*policy_versions[^;]*where is_current/i);
  });
});

describe('ยอมรับนโยบาย (record_consent)', () => {
  it('เรียก RPC ชื่อนี้พร้อมเวอร์ชันนโยบายที่แสดง โดยไม่ส่งเวลา (เวลาตั้งที่เซิร์ฟเวอร์) · สำเร็จ = ok', async () => {
    const { impl, calls } = api({});
    expect(await recordConsent(impl, 'u')).toEqual({ ok: true });
    expect(calls).toEqual([{ name: 'record_consent', args: { p_version: PRIVACY_POLICY_VERSION } }]);
  });
  it('ส่งผู้ใช้ของหน้าจอให้ฐานข้อมูลตรวจ (หัวคำขอ) ทั้งยอมรับนโยบายและลบบัญชี', async () => {
    const users: (string | undefined)[] = [];
    const impl: RpcApi = { rpc: (_name, _args, expectedUser) => { users.push(expectedUser); return Promise.resolve({ data: 'done', error: null }); } };
    await recordConsent(impl, 'me');
    await deleteMyAccount(impl, 'me', 'pw');
    expect(users).toEqual(['me', 'me']);
  });
  it('บัญชีเปลี่ยน (PT412) = บอกให้โหลดใหม่ ไม่ใช่ข้อผิดพลาดทั่วไป', async () => {
    const r = await recordConsent(api({ error: { message: 'x', code: 'PT412' } }).impl, 'u');
    expect(r).toEqual({ ok: false, message: 'บัญชีที่เข้าสู่ระบบเปลี่ยนไป ยังไม่ได้บันทึกการยอมรับ โหลดหน้าใหม่' });
  });
  it('หน้าเว็บต้องโหลดใหม่ (PT428) = บอกให้โหลดใหม่ ทั้งยอมรับนโยบายและลบบัญชี', async () => {
    const stale = api({ error: { message: 'x', code: 'PT428' } }).impl;
    for (const r of [await recordConsent(stale, 'u'), await deleteMyAccount(stale, 'u', 'pw')]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toBe('หน้าเว็บนี้ต้องโหลดใหม่ก่อน คำสั่งนี้ยังไม่ได้ทำ โหลดหน้าใหม่แล้วลองอีกครั้ง');
    }
  });
  it('ไม่มีรหัสผู้ใช้ = ไม่ยิงเซิร์ฟเวอร์', async () => {
    const { impl, calls } = api({});
    expect((await recordConsent(impl, '')).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it('ล้มเหลว = ข้อความไทย ไม่รั่วรายละเอียดจากเซิร์ฟเวอร์', async () => {
    const r = await recordConsent(api({ error: { message: 'relation "profiles" permission denied', code: '42501' } }).impl, 'u');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toMatch(/relation|profiles|42501/);
    const net = await recordConsent(api('throw').impl, 'u');
    expect(net).toMatchObject({ ok: false });
  });
});

describe('ลบบัญชีและข้อมูลทั้งหมด (delete_my_account_step_as)', () => {
  it('ส่งรหัสผ่านเข้า RPC · done = ลบแล้ว', async () => {
    const { impl, calls } = api({ data: 'done' });
    expect(await deleteMyAccount(impl, 'u', 'My-Secret-1')).toEqual({ ok: true });
    expect(calls).toEqual([{ name: 'delete_my_account_step_as', args: { p_expected_user: 'u', p_password: 'My-Secret-1' } }]);
  });
  it('ลบเป็นชุด: more, more, done → เรียก 3 ครั้งด้วยรหัสเดิม แล้วสำเร็จ', async () => {
    const answers = ['more', 'more', 'done'];
    const calls: { name: string; args?: Record<string, unknown> }[] = [];
    const impl: RpcApi = {
      rpc: (name, args) => {
        calls.push(args === undefined ? { name } : { name, args });
        return Promise.resolve({ data: answers.shift() ?? null, error: null });
      },
    };
    expect(await deleteMyAccount(impl, 'u', 'My-Secret-1')).toEqual({ ok: true });
    expect(calls.map((c) => c.name)).toEqual(['delete_my_account_step_as', 'delete_my_account_step_as', 'delete_my_account_step_as']);
    expect(calls.every((c) => c.args?.p_password === 'My-Secret-1')).toBe(true);
  });
  it('ชุดกลางทางล้ม (cooldown/จำกัดการลอง/เครือข่าย) = หยุดทันทีด้วยข้อความเฉพาะ · ไม่จบ (more ตลอด) หยุดและแจ้งผิดพลาด', async () => {
    let n = 0;
    const midFail: RpcApi = {
      rpc: () => {
        n += 1;
        return Promise.resolve(n === 1 ? { data: 'more', error: null } : { data: null, error: { message: 'x', code: '53400' } });
      },
    };
    const r = await deleteMyAccount(midFail, 'u', 'x');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/หลายครั้ง/);
    expect(n).toBe(2);
    let m = 0;
    const forever: RpcApi = { rpc: () => { m += 1; return Promise.resolve({ data: 'more', error: null }); } };
    const f = await deleteMyAccount(forever, 'u', 'x');
    expect(f.ok).toBe(false);
    expect(m).toBeLessThanOrEqual(200);
  });
  it('ลบไปแล้วบางชุดแล้วถูกปฏิเสธ (42501: session/บัญชีใช้ไม่ได้) = ไม่นับว่าสำเร็จ แต่แจ้งให้ตรวจว่าบัญชีอาจถูกลบแล้ว · ชุดแรกถูกปฏิเสธ (42501) = ข้อผิดพลาดทั่วไป', async () => {
    let n = 0;
    const lostAnswer: RpcApi = { rpc: () => { n += 1; return Promise.resolve(n === 1 ? { data: 'more', error: null } : { data: null, error: { message: 'x', code: '42501' } }); } };
    const r = await deleteMyAccount(lostAnswer, 'u', 'x');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/อาจถูกลบ/);
    const first = await deleteMyAccount(api({ error: { message: 'x', code: '42501' } }).impl, 'u', 'x');
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.message).not.toMatch(/อาจถูกลบ/);
  });
  it('รหัสผิด (wrong) / ค่าแปลก (รวม true แบบฟังก์ชันเดิม) = ไม่ถือว่าลบ', async () => {
    for (const data of ['wrong', false, true, null, 'true', 1, undefined, 'oops']) {
      const r = await deleteMyAccount(api({ data }).impl, 'u', 'x');
      expect(r.ok, String(data)).toBe(false);
    }
    const wrong = await deleteMyAccount(api({ data: 'wrong' }).impl, 'u', 'x');
    if (!wrong.ok) expect(wrong.message).toMatch(/รหัสผ่านไม่ถูกต้อง/);
  });
  it('ไม่มีรหัสผ่าน = ไม่ยิงเซิร์ฟเวอร์เลย', async () => {
    const { impl, calls } = api({ data: true });
    for (const pw of ['', undefined as unknown as string]) {
      expect((await deleteMyAccount(impl, 'u', pw)).ok).toBe(false);
    }
    expect(calls).toHaveLength(0);
  });
  it('เพิ่งเปลี่ยนรหัส (55000) แจ้ง cooldown 24 ชั่วโมงโดยเฉพาะ ไม่ใช่ข้อผิดพลาดทั่วไป', async () => {
    const r = await deleteMyAccount(api({ error: { message: 'x', code: '55000' } }).impl, 'u', 'x');
    if (r.ok) throw new Error('ควรไม่สำเร็จ');
    expect(r.message).toMatch(/24 ชั่วโมง/);
  });
  it('ลองผิดหลายครั้ง (53400) แจ้งแยก · เครือข่ายล้ม = ข้อความเครือข่าย · ข้อผิดพลาดอื่นไม่รั่วรายละเอียด', async () => {
    const limited = await deleteMyAccount(api({ error: { message: 'ลองผิดหลายครั้งเกินไป', code: '53400' } }).impl, 'u', 'x');
    if (!limited.ok) expect(limited.message).toMatch(/หลายครั้ง/);
    const net = await deleteMyAccount(api('throw').impl, 'u', 'x');
    if (!net.ok) expect(net.message).toMatch(/เชื่อมต่อ/);
    const other = await deleteMyAccount(api({ error: { message: 'duplicate key value violates "x_pkey"', code: '23505' } }).impl, 'u', 'x');
    if (!other.ok) expect(other.message).not.toMatch(/duplicate|pkey/);
  });
});

describe('cooldown หลังเปลี่ยนรหัสผ่าน (แสดงผล · ฐานข้อมูลเป็นด่านจริง)', () => {
  const at = '2026-11-09T01:00:00.000Z';
  it('24 ชั่วโมง ตรงกับฐานข้อมูล', () => {
    expect(PASSWORD_COOLDOWN_HOURS).toBe(24);
  });
  it('ในช่วง: เหลือเวลา/เวลาที่ลบได้ · ครบพอดีและเลยไปแล้ว = ไม่อยู่ในช่วง', () => {
    const s = cooldownState(at, new Date('2026-11-09T19:30:00.000Z'));
    expect(s?.remainingMs).toBe(5.5 * 3_600_000);
    expect(s?.until.toISOString()).toBe('2026-11-10T01:00:00.000Z');
    expect(cooldownState(at, new Date('2026-11-10T01:00:00.000Z'))).toBeNull();
    expect(cooldownState(at, new Date('2026-11-12T00:00:00.000Z'))).toBeNull();
    expect(cooldownState(at, new Date('2026-11-10T00:59:59.999Z'))?.remainingMs).toBe(1);
  });
  it('ค่าว่าง/อ่านไม่ได้ = ไม่แสดง (ปล่อยให้ฐานข้อมูลตัดสิน) ไม่โยน error', () => {
    for (const v of [null, undefined, '', 'ไม่ใช่วันที่', 123 as unknown as string]) expect(cooldownState(v, new Date())).toBeNull();
  });
  it('ข้อความเวลาที่เหลือ: ปัดนาทีขึ้น ไม่บอก 0 นาทีทั้งที่ยังไม่ครบ', () => {
    expect(formatRemaining(5.5 * 3_600_000)).toBe('5 ชั่วโมง 30 นาที');
    expect(formatRemaining(2 * 3_600_000)).toBe('2 ชั่วโมง');
    expect(formatRemaining(90_000)).toBe('2 นาที');
    expect(formatRemaining(1)).toBe('1 นาที');
    expect(formatRemaining(24 * 3_600_000)).toBe('24 ชั่วโมง');
  });
});

describe('นโยบายความเป็นส่วนตัว (เนื้อหาต้องตรงกับพฤติกรรมจริง)', () => {
  const all = [...PRIVACY_SUMMARY, ...PRIVACY_POLICY.flatMap((s) => [s.title, ...s.paragraphs])].join('\n');
  it('มีเวอร์ชัน และทุกหัวข้อมีเนื้อหา id ไม่ซ้ำ', () => {
    expect(PRIVACY_POLICY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const ids = PRIVACY_POLICY.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of PRIVACY_POLICY) {
      expect(s.title.length, s.id).toBeGreaterThan(2);
      expect(s.paragraphs.length, s.id).toBeGreaterThan(0);
    }
  });
  it('บอกตรงๆ ว่าเจ้าของระบบอ่านข้อมูลได้ทางเทคนิค (ทั้งสรุปและเนื้อหา)', () => {
    expect(PRIVACY_SUMMARY.join(' ')).toMatch(/ผู้ดูแลระบบ.*(เข้าถึง|อ่าน)/);
    expect(all).toMatch(/อ่านข้อมูลของคุณได้/);
  });
  it('ระบุผู้ประมวลผลและที่เก็บข้อมูล: Supabase, Vercel, สิงคโปร์, นอกประเทศไทย', () => {
    for (const word of ['Supabase', 'Vercel', 'สิงคโปร์', 'นอกประเทศไทย']) expect(all, word).toContain(word);
  });
  it('ไม่อ้างผู้ให้บริการที่ระบบไม่ได้ใช้แล้ว: ฟอนต์โหลดจากโดเมนเอง ไม่มี Google Fonts', () => {
    expect(all).not.toContain('Google');
  });
  it('ระบุสิทธิ: ดาวน์โหลด, ลบบัญชี, ยืนยันด้วยรหัสผ่าน, สำเนาในเบราว์เซอร์ไม่ถูกลบ, ไม่ขายข้อมูล, ไม่เก็บรูปสลิป', () => {
    for (const word of ['ดาวน์โหลดข้อมูลของฉัน', 'ลบบัญชี', 'ยืนยันด้วยรหัสผ่าน', 'ไม่ลบสำเนา', 'ไม่ขาย', 'ไม่เก็บรูปสลิป']) expect(all, word).toContain(word);
  });
  it('ช่องทางติดต่อ: ไม่ระบุช่องทางเฉพาะ ให้ติดต่อผู้ดูแลระบบที่ให้บัญชีโดยตรง (เจ้าของตัดสินใจ 9 พ.ย. 2569)', () => {
    expect(all).toContain('ติดต่อผู้ดูแลระบบที่ให้บัญชีแก่คุณโดยตรง');
    expect(all).not.toMatch(/LINE|@[a-z0-9.-]+\.[a-z]{2,}|โทร/i);
  });
  it('บอกความจริงเรื่องข้อมูลที่ยังค้างหลังลบบัญชีและเรื่องการขอความยินยอมซ้ำ', () => {
    expect(all).toMatch(/บันทึกการเข้าสู่ระบบ.*ไม่ถูกลบตาม/);
    // ระบบบันทึกเวอร์ชันและขอยินยอมซ้ำจริงแล้ว (consented_version) ข้อความต้องตรงกับพฤติกรรมนี้
    expect(all).toMatch(/บันทึกเวลาและเวอร์ชันของนโยบาย/);
    expect(all).toMatch(/ขอให้คุณอ่านและยอมรับฉบับใหม่ก่อนใช้งานต่อ/);
    expect(all).not.toMatch(/ยังไม่บันทึกว่ายอมรับฉบับใด/);
    expect(all).not.toMatch(/ข้อมูลหายจากฐานข้อมูลหลักทันที[^ ]*ทั้งหมด/);
  });
  it('ไม่อ้างสิ่งที่ระบบไม่ได้ทำ (ไม่มีคำว่า ไม่ระบุตัวตน / เข้ารหัสแบบ end-to-end / ผู้ดูแลอ่านไม่ได้)', () => {
    expect(all).not.toMatch(/end-to-end|ไม่ระบุตัวตน|ผู้ดูแล[^ ]*อ่าน[^ ]*ไม่ได้|ไม่มีใครอ่านข้อมูลการเงิน/);
  });
});
