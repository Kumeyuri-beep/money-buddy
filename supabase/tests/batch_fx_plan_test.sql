-- ทดสอบ migration 20261210000200_batch_fx_generic_plan: การตั้งค่าแผนคำสั่ง และตัวลบแบบแบ่งชุดยังลบทีละชุดเหมือนเดิม (R16)
-- วิธีรัน: **หลังใส่ migration** · จบด้วย raise TESTS_PASSED (ย้อนกลับทั้งหมด) · ตัวเลขสมมติทั้งหมด
-- พฤติกรรมการตรวจแลกเงินตอนนำเข้าทดสอบใน import_fx_verify_test.sql · การลบทั้งบัญชีใน batched_delete_test.sql

create function pg_temp.settle() returns void language plpgsql as $$ begin execute 'set constraints all immediate'; execute 'set constraints all deferred'; end $$;

do $t$
declare
  u uuid := gen_random_uuid();
  c record;
  more boolean;
  left_n bigint;
begin
  -- T1 การตั้งค่า: แผนทั่วไป · search_path ยังตรึง · ชนิดความปลอดภัยเดิม (ตัวลบ = definer · นำเข้า = invoker)
  select p.proconfig, p.prosecdef into c from pg_proc p where p.oid = 'private.delete_entry_batch(uuid)'::regprocedure;
  if not coalesce('plan_cache_mode=force_generic_plan' = any(c.proconfig), false) then raise exception 'FAIL: T1a ตัวลบไม่ได้ตั้งแผนทั่วไป'; end if;
  if not coalesce('search_path=""' = any(c.proconfig), false) then raise exception 'FAIL: T1b ตัวลบ search_path ต้องเป็นค่าว่าง'; end if;
  if not c.prosecdef then raise exception 'FAIL: T1c ตัวลบต้องยังเป็น security definer'; end if;
  select p.proconfig, p.prosecdef into c from pg_proc p where p.oid = 'private.import_ledger_investments(jsonb)'::regprocedure;
  if not coalesce('plan_cache_mode=force_generic_plan' = any(c.proconfig), false) then raise exception 'FAIL: T1d นำเข้าไม่ได้ตั้งแผนทั่วไป'; end if;
  if not coalesce('search_path=""' = any(c.proconfig), false) then raise exception 'FAIL: T1e นำเข้า search_path ต้องเป็นค่าว่าง'; end if;
  if c.prosecdef then raise exception 'FAIL: T1f นำเข้าต้องยังเป็น security invoker'; end if;
  -- สิทธิ์เดิม: ผู้ใช้เรียกตัวลบตรงไม่ได้
  if has_function_privilege('authenticated', 'private.delete_entry_batch(uuid)', 'execute') then raise exception 'FAIL: T1g ผู้ใช้เรียกตัวลบตรงได้'; end if;
  -- สิทธิ์เดิมของฟังก์ชันนำเข้า: ผู้ไม่ล็อกอินเรียกไม่ได้ (ทางเรียกผ่าน API ถูกปิดแล้วใน 20261205000100)
  if has_function_privilege('anon', 'private.import_ledger_investments(jsonb)', 'execute') then raise exception 'FAIL: T1h ผู้ไม่ล็อกอินเรียกฟังก์ชันนำเข้าได้'; end if;

  -- T2 ตัวลบยังลบทีละไม่เกิน 500 รายการ เรียงตาม id และบอกว่ายังเหลือ
  insert into auth.users (id, email, encrypted_password, aud, role, instance_id)
  values (u, u::text || '-bf@users.money-buddy.internal', 'x', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  insert into public.accounts (user_id, id, type, name, currency) values (u, 'w1', 'asset', 'w1', 'THB'), (u, 'food', 'expense', 'food', 'THB');
  insert into public.entries (user_id, id, date, memo, source) select u, 'e' || lpad(g::text, 4, '0'), date '2026-11-02', '', 'manual' from generate_series(1, 600) g;
  insert into public.lines (user_id, entry_id, idx, account_id, amount)
    select u, 'e' || lpad(g::text, 4, '0'), j, case when j = 1 then 'food' else 'w1' end, case when j = 1 then 1 else -1 end from generate_series(1, 600) g, generate_series(1, 2) j;
  perform pg_temp.settle();
  more := private.delete_entry_batch(u);
  perform pg_temp.settle();
  select count(*) into left_n from public.entries where user_id = u;
  if not more or left_n <> 100 then raise exception 'FAIL: T2a ชุดแรกต้องลบ 500 เหลือ 100 (เหลือ % · ยังเหลือ=%)', left_n, more; end if;
  if exists (select 1 from public.entries where user_id = u and id <= 'e0500') then raise exception 'FAIL: T2b ต้องลบตามลำดับ id'; end if;
  more := private.delete_entry_batch(u);
  perform pg_temp.settle();
  if more or exists (select 1 from public.entries where user_id = u) or exists (select 1 from public.lines where user_id = u) then
    raise exception 'FAIL: T2c ชุดที่สองต้องลบส่วนที่เหลือทั้งหมด (รวมบรรทัด)';
  end if;

  -- T3 ไม่มีรายการเหลือ: คืน false ไม่ล้ม
  if private.delete_entry_batch(u) then raise exception 'FAIL: T3 ผู้ใช้ไม่มีรายการต้องคืน false'; end if;

  raise exception 'TESTS_PASSED (rollback แล้ว ไม่มีข้อมูลทดสอบเหลือ)';
end
$t$;
