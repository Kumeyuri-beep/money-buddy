-- บังคับให้ทุกคำขอเขียนข้อมูลผ่าน API ของผู้ใช้ที่ล็อกอินต้องส่งข้อมูลบัญชี (หัวคำขอ x-expected-user) (เจ้าของสั่งให้ "เตรียม" 1 ธ.ค. 2569)
-- **ยังไม่ได้ใส่ฐานข้อมูล** · ใส่หลัง 20261205000100_retire_legacy_rpc และเมื่อแท็บเว็บรุ่นเก่าหมดแล้ว · ต้องรอเจ้าของอนุมัติ
--
-- ก่อนใส่ต้องครบ: (1) เว็บที่ใช้งานจริง (production) เป็นรุ่นที่มี PR #306 แล้ว ส่งหัวคำขอครบทุกทางรวมยอมรับนโยบายและลบบัญชี (ไม่งั้นผู้ใช้ยอมรับนโยบายและลบบัญชีไม่ได้)
--   (2) ใส่ 20261205000100 แล้ว (3) ห้ามรัน live-contract ของ branch นี้ก่อนใส่ (ข้อ PT428 จะเขียนข้อมูลจริงของบัญชีทดสอบ)
-- ลำดับ: ใส่ → เทสต์ SQL ครบทุกไฟล์ จาก branch ของ PR นี้ → live-contract บน branch → merge → live-contract บน main
-- ผลต่อผู้ใช้: แท็บที่เปิดค้างจากเว็บรุ่นเก่าจะบันทึกอะไรไม่ได้จนกว่าจะรีเฟรช
-- ย้อนกลับ (ต้องให้เจ้าของอนุมัติเพราะมี drop): create or replace private.expected_user_header_guard() ตาม 20261129000100 แล้ว drop trigger a_expected_user_trg on public.profiles
-- ขอบเขต: บังคับเฉพาะการเขียนตารางใน public · การลองรหัสผ่านผิดของลบบัญชี/ล้างข้อมูลเขียนแค่ private.delete_attempts จึงยังตอบ wrong และถูกนับตามเดิม
--
-- กติกาของตัวตรวจ (ระดับคำสั่ง ก่อน insert/update/delete):
--   ไม่ใช่คำขอผ่าน API (ไม่มี request.headers: ระบบล็อกอิน SQL ตรง cascade จากงานผู้ดูแล) = ผ่าน
--   ไม่มีหัวคำขอ และไม่มีผู้ใช้ (service role) = ผ่าน
--   ไม่มีหัวคำขอ แต่มีผู้ใช้ล็อกอิน = PT428 (ใหม่)
--   มีหัวคำขอแต่ไม่ตรง auth.uid() = PT412 (เดิม)
-- ใช้ auth.uid() ไม่ใช่ current_user: ฟังก์ชัน security definer ก็ยังถูกบังคับ

create or replace function private.expected_user_header_guard() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_headers text := current_setting('request.headers', true);
  v_expected text;
  v_user uuid;
begin
  if v_headers is null or v_headers = '' then
    return null;
  end if;
  v_expected := (v_headers::json) ->> 'x-expected-user';
  v_user := (select auth.uid());
  if v_expected is null then
    if v_user is null then
      return null;
    end if;
    raise exception 'หน้าเว็บเป็นรุ่นเก่า ยังไม่ได้ทำอะไร โหลดหน้าใหม่แล้วลองอีกครั้ง' using errcode = 'PT428';
  end if;
  if pg_catalog.lower(v_expected) is distinct from v_user::text then
    raise exception 'บัญชีที่เข้าสู่ระบบเปลี่ยนไป ยังไม่ได้ทำอะไร' using errcode = 'PT412';
  end if;
  return null;
end
$$;

-- ยอมรับนโยบาย (record_consent) เขียน profiles: ตารางเดียวใน public ที่ยังไม่มีตัวตรวจ
create trigger a_expected_user_trg before insert or update or delete on public.profiles for each statement execute function private.expected_user_header_guard();
