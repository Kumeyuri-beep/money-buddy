-- ทดสอบ migration 20261201000200_lines_guard_generic_plan: การตั้งค่าแผนคำสั่งของด่านบรรทัด และด่านยังทำงานเหมือนเดิม (R15, R16)
-- วิธีรัน: **หลังใส่ migration** · จบด้วย raise TESTS_PASSED (ย้อนกลับทั้งหมด ไม่มีข้อมูลทดสอบเหลือ) · ตัวเลขสมมติทั้งหมด

create function pg_temp.settle() returns void language plpgsql as $$ begin execute 'set constraints all immediate'; execute 'set constraints all deferred'; end $$;
create function pg_temp.fails(p_sql text) returns text language plpgsql as $$ begin execute p_sql; perform pg_temp.settle(); return null; exception when others then execute 'set constraints all deferred'; return sqlstate || '|' || sqlerrm; end $$;
create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
declare v_sid uuid := md5(p_user::text)::uuid;
begin
  execute 'reset role';
  insert into auth.sessions (id, user_id) values (v_sid, p_user) on conflict (id) do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'session_id', v_sid, 'is_anonymous', false)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.logout() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
grant execute on function pg_temp.settle(), pg_temp.fails(text), pg_temp.logout() to public;

do $t$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  u uuid;
  r text;
  src text;
  c record;
  acc jsonb := '[{"id":"w1","type":"asset","name":"w1","currency":"THB"},{"id":"food","type":"expense","name":"food","currency":"THB"},{"id":"open","type":"equity","name":"open","currency":"THB"}]';
  ent jsonb := '[{"id":"sys","date":"2026-11-01","memo":"o","source":"system","lines":[{"accountId":"w1","amount":500000},{"accountId":"open","amount":-500000}]}]';
begin
  -- T1 การตั้งค่า
  select p.proconfig, p.prosecdef into c from pg_proc p where p.oid = 'private.lines_guard()'::regprocedure;
  if not coalesce('plan_cache_mode=force_generic_plan' = any(c.proconfig), false) then raise exception 'FAIL: T1a ไม่ได้ตั้งแผนทั่วไป'; end if;
  if not coalesce('search_path=""' = any(c.proconfig), false) then raise exception 'FAIL: T1b search_path ต้องยังเป็นค่าว่าง'; end if;
  if c.prosecdef then raise exception 'FAIL: T1c ต้องยังเป็น security invoker'; end if;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'public.lines'::regclass and g.tgname = 'lines_guard_trg' and g.tgenabled = 'O' and g.tgfoid = 'private.lines_guard()'::regprocedure) then
    raise exception 'FAIL: T1d trigger ของด่านต้องยังเปิด';
  end if;

  foreach u in array array[ua, ub] loop
    insert into auth.users (id, email, encrypted_password, aud, role, instance_id)
    values (u, u::text || '-lg@users.money-buddy.internal', extensions.crypt('old-password-1', extensions.gen_salt('bf')), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
    update auth.users set encrypted_password = extensions.crypt('new-password-1', extensions.gen_salt('bf')) where id = u;
    perform pg_temp.login(u);
    perform public.setup_ledger_as(u, acc, ent);
    perform pg_temp.settle();
    perform pg_temp.logout();
  end loop;
  -- รายการจ่ายบิล (recurring) ของ A และรายการรหัสซ้ำกันของสองคนแต่คนละประเภท (เพิ่มด้วยสิทธิ์ผู้ดูแล)
  insert into public.bills (user_id, id, name, amount, due_day, wallet_id, category_id) values (ua, 'bill', 'b', 100, 5, 'w1', 'food');
  insert into public.entries (user_id, id, date, memo, source, bill_id, bill_cycle) values (ua, 'pay', date '2026-11-05', 'p', 'recurring', 'bill', '2026-11');
  insert into public.entries (user_id, id, date, memo, source) values
    (ua, 'm1', date '2026-11-02', '', 'manual'), (ua, 'shared', date '2026-11-02', '', 'manual'), (ub, 'shared', date '2026-11-02', '', 'system'),
    (ua, 'locked', date '2026-11-02', '', 'system'), (ub, 'locked', date '2026-11-02', '', 'manual');
  insert into public.lines (user_id, entry_id, idx, account_id, amount)
    select e.u, e.id, j, case when j = 1 then 'food' else 'w1' end, case when j = 1 then 100 else -100 end
      from (values (ua, 'pay'), (ua, 'm1'), (ua, 'shared'), (ub, 'shared'), (ua, 'locked'), (ub, 'locked')) e(u, id), generate_series(1, 2) j;
  perform pg_temp.settle();

  perform pg_temp.login(ua);
  -- T2 รายการ system / recurring: แก้ ลบ เพิ่มบรรทัดตรงๆ ถูกด่านนี้ปฏิเสธ (ข้อความของด่าน ไม่ใช่ RLS)
  foreach src in array array['sys', 'pay'] loop
    r := pg_temp.fails(format('update public.lines set amount = amount * 2 where entry_id = %L', src));
    if coalesce(r, 'ผ่าน') not like '42501|บรรทัดของรายการประเภท%' then raise exception 'FAIL: T2a แก้บรรทัดของ % ต้องถูกด่านปฏิเสธ (%)', src, r; end if;
    r := pg_temp.fails(format('delete from public.lines where entry_id = %L', src));
    if coalesce(r, 'ผ่าน') not like '42501|บรรทัดของรายการประเภท%' then raise exception 'FAIL: T2b ลบบรรทัดของ % ต้องถูกด่านปฏิเสธ (%)', src, r; end if;
    r := pg_temp.fails(format('insert into public.lines (entry_id, idx, account_id, amount) values (%L, 3, ''food'', 5), (%L, 4, ''w1'', -5)', src, src));
    if coalesce(r, 'ผ่าน') not like '42501|เพิ่มบรรทัดเข้ารายการประเภท%' then raise exception 'FAIL: T2c เพิ่มบรรทัดเข้า % ต้องถูกด่านปฏิเสธ (%)', src, r; end if;
  end loop;
  -- ย้ายบรรทัดจากรายการล็อกไปรายการธรรมดา และกลับกัน
  r := pg_temp.fails('update public.lines set entry_id = ''m1'', idx = 9 where entry_id = ''sys'' and idx = 1');
  if coalesce(r, 'ผ่าน') not like '42501|บรรทัดของรายการประเภท%' then raise exception 'FAIL: T2d ย้ายบรรทัดออกจาก system ต้องถูกปฏิเสธ (%)', r; end if;
  r := pg_temp.fails('update public.lines set entry_id = ''sys'', idx = 9 where entry_id = ''m1'' and idx = 1');
  if coalesce(r, 'ผ่าน') not like '42501|เพิ่มบรรทัดเข้ารายการประเภท%' then raise exception 'FAIL: T2e ย้ายบรรทัดเข้า system ต้องถูกปฏิเสธ (%)', r; end if;

  -- T3 รายการธรรมดาของตัวเอง: เพิ่ม แก้ (สมดุล) ได้
  r := pg_temp.fails('insert into public.lines (entry_id, idx, account_id, amount) values (''m1'', 3, ''food'', 5), (''m1'', 4, ''w1'', -5)');
  if r is not null then raise exception 'FAIL: T3a เพิ่มบรรทัดรายการธรรมดาต้องผ่าน (%)', r; end if;
  r := pg_temp.fails('update public.lines set amount = amount * 2 where entry_id = ''m1''');
  if r is not null then raise exception 'FAIL: T3b แก้บรรทัดรายการธรรมดาต้องผ่าน (%)', r; end if;
  r := pg_temp.fails('delete from public.lines where entry_id = ''m1'' and idx in (3, 4)');
  if r is not null then raise exception 'FAIL: T3c ลบบรรทัดรายการธรรมดา (สมดุล) ต้องผ่าน (%)', r; end if;

  -- T4 รหัสรายการซ้ำกับของอีกคนไม่เปลี่ยนผล (ใต้สิทธิ์ผู้ใช้ RLS ซ่อนรายการของอีกคนอยู่แล้ว ข้อนี้จึงยืนยันพฤติกรรมรวม ไม่ได้พิสูจน์เงื่อนไข user_id ในด่านแยกจาก RLS)
  r := pg_temp.fails('update public.lines set amount = amount * 3 where entry_id = ''shared''');
  if r is not null then raise exception 'FAIL: T4a รายการธรรมดาของ A (B มีรหัสเดียวกันเป็น system) ต้องแก้ได้ (%)', r; end if;
  r := pg_temp.fails('update public.lines set amount = amount * 3 where entry_id = ''locked''');
  if coalesce(r, 'ผ่าน') not like '42501|บรรทัดของรายการประเภท%' then raise exception 'FAIL: T4b รายการ system ของ A (B มีรหัสเดียวกันเป็นธรรมดา) ต้องถูกปฏิเสธ (%)', r; end if;
  perform pg_temp.logout();

  raise exception 'TESTS_PASSED (rollback แล้ว ไม่มีข้อมูลทดสอบเหลือ)';
end
$t$;
