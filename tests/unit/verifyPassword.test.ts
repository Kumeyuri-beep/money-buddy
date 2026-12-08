import { describe, expect, it, vi } from 'vitest';
import { checkPasswordWith } from '../../src/storage/verifyPassword';

// ข้อมูลสมมติ
const client = (result: { id?: string; error?: boolean }) => {
  const signOut = vi.fn(async () => ({ error: null }));
  const signInWithPassword = vi.fn(async () =>
    result.error ? { data: { user: null }, error: { status: 400, code: 'invalid_credentials', message: 'x' } } : { data: { user: { id: result.id! } }, error: null },
  );
  return { auth: { signInWithPassword, signOut } };
};

describe('ตรวจรหัสผ่านด้วยตัวต่อแยก (ไม่แตะเซสชันของแอป)', () => {
  it('รหัสถูกและเป็นผู้ใช้คนเดิม = ผ่าน แล้วทิ้งเซสชันชั่วคราว', async () => {
    const c = client({ id: 'u1' });
    expect(await checkPasswordWith(c, 'tester', 'pw', 'u1')).toEqual({ ok: true });
    expect(c.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
  it('รหัสผิด = ไม่ผ่าน', async () => {
    expect((await checkPasswordWith(client({ error: true }), 'tester', 'pw', 'u1')).ok).toBe(false);
  });
  it('ได้ผู้ใช้คนละคน = ไม่ผ่าน', async () => {
    expect((await checkPasswordWith(client({ id: 'u2' }), 'tester', 'pw', 'u1')).ok).toBe(false);
  });
});
