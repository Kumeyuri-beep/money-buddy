import { signIn, type AuthResult } from '../app/auth';

/**
 * ตรวจรหัสผ่านโดยไม่แตะเซสชันของแอป (ใช้ตัวต่อชั่วคราวที่ไม่เก็บเซสชันลงเบราว์เซอร์)
 * ถ้าใช้ตัวต่อหลัก การยืนยันจะเขียนเซสชันทับในทุกแท็บ · ต้องได้ผู้ใช้คนเดิมจึงผ่าน
 * ใช้เป็นด่านกันกดพลาดของการลบข้อมูลในเครื่อง ไม่ใช่ด่านความปลอดภัยของฐานข้อมูล
 */
export interface VerifyClient {
  auth: {
    signInWithPassword(credentials: { email: string; password: string }): Promise<{ data: { user: { id: string } | null }; error: { status?: number; code?: string; message: string } | null }>;
    signOut(options: { scope: 'local' }): Promise<unknown>;
  };
}

export async function checkPasswordWith(client: VerifyClient, username: string, password: string, userId: string): Promise<AuthResult> {
  let signedInAs: string | undefined;
  const result = await signIn(
    {
      signInWithPassword: async (credentials) => {
        const { data, error } = await client.auth.signInWithPassword(credentials);
        signedInAs = data.user?.id;
        return { error };
      },
    } as Parameters<typeof signIn>[0],
    username,
    password,
  );
  if (!result.ok) return result;
  await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
  return signedInAs === userId ? { ok: true } : { ok: false, message: 'บัญชีที่เข้าสู่ระบบเปลี่ยนไป โหลดหน้าใหม่' };
}
