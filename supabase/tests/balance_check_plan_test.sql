-- ทดสอบ migration 20261201000100_balance_check_generic_plan: การตั้งค่าแผนคำสั่งของตัวตรวจสมดุล และตัวตรวจยังปฏิเสธรายการผิดเหมือนเดิม (R16)
-- วิธีรัน: **หลังใส่ migration** · จบด้วย raise TESTS_PASSED (ย้อนกลับทั้งหมด ไม่มีข้อมูลทดสอบเหลือ) · ตัวเลขสมมติทั้งหมด
-- เพิ่มบรรทัดตรงด้วยสิทธิ์ผู้ดูแล เพื่อทดสอบตัวตรวจสมดุลเอง (ไม่ผ่านการตรวจซ้ำใน RPC)

create function pg_temp.settle() returns void language plpgsql as $$ begin execute 'set constraints all immediate'; execute 'set constraints all deferred'; end $$;
create function pg_temp.fails(p_sql text) returns text language plpgsql as $$ begin execute p_sql; perform pg_temp.settle(); return null; exception when others then execute 'set constraints all deferred'; return sqlstate || '|' || sqlerrm; end $$;
-- คำสั่งเพิ่มรายการพร้อมบรรทัด: p_lines = ARRAY ของ 'บัญชี:จำนวน'
create function pg_temp.entry_sql(p_user uuid, p_id text, p_lines text[]) returns text language sql as $$
  select format('insert into public.entries (user_id, id, date, memo, source) values (%L, %L, date ''2026-11-02'', '''', ''manual''); ', p_user, p_id)
      || coalesce(string_agg(format('insert into public.lines (user_id, entry_id, idx, account_id, amount) values (%L, %L, %s, %L, %s); ', p_user, p_id, o, split_part(l, ':', 1), split_part(l, ':', 2)), '' order by o), '')
    from unnest(p_lines) with ordinality x(l, o)
$$;

do $t$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  u uuid;
  r text;
  c record;
begin
  -- T1 การตั้งค่า: แผนทั่วไป · search_path ยังตรึง · ยังเป็น security invoker · ตัว trigger ยังเป็น definer
  select p.proconfig, p.prosecdef into c from pg_proc p where p.oid = 'private.assert_entry_balanced(uuid, text)'::regprocedure;
  if not coalesce('plan_cache_mode=force_generic_plan' = any(c.proconfig), false) then raise exception 'FAIL: T1a ไม่ได้ตั้งแผนทั่วไป'; end if;
  if not coalesce('search_path=""' = any(c.proconfig), false) then raise exception 'FAIL: T1b search_path ต้องยังเป็นค่าว่าง'; end if;
  if c.prosecdef then raise exception 'FAIL: T1c ต้องยังเป็น security invoker'; end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'private.check_entry_balance()'::regprocedure) then raise exception 'FAIL: T1d trigger ตรวจสมดุลต้องยังเป็น definer'; end if;

  foreach u in array array[ua, ub] loop
    insert into auth.users (id, email, encrypted_password, aud, role, instance_id)
    values (u, u::text || '-bcp@users.money-buddy.internal', 'x', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
    insert into public.accounts (user_id, id, type, name, currency) values (u, 'w1', 'asset', 'w1', 'THB'), (u, 'food', 'expense', 'food', 'THB'), (u, 'open', 'equity', 'open', 'THB');
    insert into public.accounts (user_id, id, type, name, currency, kind) values (u, 'usd', 'asset', 'usd', 'USD', 'investment'), (u, 'usd2', 'asset', 'usd2', 'USD', 'investment');
  end loop;
  perform pg_temp.settle();

  -- T2 รายการถูกต้องผ่าน (2 และ 3 บรรทัด)
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'ok2', array['food:100', 'w1:-100']));
  if r is not null then raise exception 'FAIL: T2a รายการสมดุลต้องผ่าน (%)', r; end if;
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'ok3', array['food:60', 'open:40', 'w1:-100']));
  if r is not null then raise exception 'FAIL: T2b รายการสามบรรทัดต้องผ่าน (%)', r; end if;

  r := pg_temp.fails(pg_temp.entry_sql(ua, 'ok4', array['food:100', 'w1:-100', 'usd:7', 'usd2:-7']));
  if r is not null then raise exception 'FAIL: T2c สองสกุลที่สมดุลแยกกันต้องผ่าน (%)', r; end if;

  -- T3 รายการผิดทุกแบบ = 23514 จากตัวตรวจสมดุล (ข้อความขึ้นต้น Entry ไม่ใช่ check constraint ของตาราง)
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'bad1', array['food:100', 'w1:-99']));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3a ผลรวมไม่เป็นศูนย์ต้องถูกปฏิเสธ (%)', r; end if;
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'bad2', array['food:100']));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3b บรรทัดเดียวต้องถูกปฏิเสธ (%)', r; end if;
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'bad3', array[]::text[]));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3c ไม่มีบรรทัดต้องถูกปฏิเสธ (%)', r; end if;
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'bad4', array['food:100', 'usd:-100']));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3d ต่างสกุลเงินหักกันไม่ได้ (%)', r; end if;
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'bad5', array['food:9007199254740991', 'open:1', 'w1:-9007199254740991', 'w1:-1']));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3e ยอดเกินช่วงปลอดภัยต้องถูกปฏิเสธ (%)', r; end if;
  r := pg_temp.fails(format('update public.lines set amount = 101 where user_id = %L and entry_id = ''ok2'' and idx = 1', ua));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3f แก้บรรทัดจนไม่สมดุลต้องถูกปฏิเสธ (%)', r; end if;
  r := pg_temp.fails(format('delete from public.lines where user_id = %L and entry_id = ''ok3'' and idx = 2', ua));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3g ลบบรรทัดจนไม่สมดุลต้องถูกปฏิเสธ (%)', r; end if;
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'bad6', array['food:100', 'w1:-100', 'usd:7', 'usd2:-6']));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3h อีกสกุลผิดหนึ่งหน่วยต้องถูกปฏิเสธ (%)', r; end if;
  -- ย้ายบรรทัดข้ามรายการ: ปลายทาง (ok2) ถูกทำให้สมดุลด้วยบรรทัดเสริม จึงเหลือแต่ต้นทาง (ok3) ที่ผิด ต้องถูกจับจากการตรวจรายการเดิมของบรรทัด
  r := pg_temp.fails(format('update public.lines set entry_id = ''ok2'', idx = 9 where user_id = %L and entry_id = ''ok3'' and idx = 2; ', ua)
    || format('insert into public.lines (user_id, entry_id, idx, account_id, amount) values (%L, ''ok2'', 10, ''w1'', -40)', ua));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T3i ย้ายบรรทัดจนไม่สมดุลต้องถูกปฏิเสธ (%)', r; end if;
  -- ลบทั้งรายการ (บรรทัดตามไป) ต้องผ่าน
  r := pg_temp.fails(format('delete from public.entries where user_id = %L and id = ''ok4''', ua));
  if r is not null then raise exception 'FAIL: T3j ลบทั้งรายการต้องผ่าน (%)', r; end if;

  -- T4 ตรวจแยกต่อผู้ใช้และต่อรายการ: สองรายการที่ "รวมกันได้ศูนย์พอดี" ต้องยังถูกปฏิเสธ (ตัวตรวจที่ลืมกรอง user_id หรือ entry_id จะปล่อยผ่าน)
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'same', array['food:50', 'open:50']) || pg_temp.entry_sql(ub, 'same', array['food:-50', 'w1:-50']));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T4a บรรทัดของผู้ใช้อื่นต้องไม่ถูกนำมารวม (%)', r; end if;
  r := pg_temp.fails(pg_temp.entry_sql(ua, 'p1', array['food:100', 'w1:-99']) || pg_temp.entry_sql(ua, 'p2', array['food:99', 'w1:-100']));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T4b บรรทัดของรายการอื่นต้องไม่ถูกนำมารวม (%)', r; end if;

  -- T5 ข้อมูลหลายบรรทัดของผู้ใช้เดียว: สมดุลทั้งชุดผ่าน · ผิดรายการเดียวท่ามกลางชุดใหญ่ยังถูกจับ
  insert into public.entries (user_id, id, date, memo, source) select ua, 'm' || i, date '2026-11-02', '', 'manual' from generate_series(1, 100) i;
  insert into public.lines (user_id, entry_id, idx, account_id, amount)
    select ua, 'm' || i, j, case when j % 2 = 1 then 'food' else 'w1' end, case when j % 2 = 1 then 1 else -1 end from generate_series(1, 100) i, generate_series(1, 50) j;
  r := pg_temp.fails('select 1');
  if r is not null then raise exception 'FAIL: T5a ชุดใหญ่ที่สมดุลต้องผ่าน (%)', r; end if;
  r := pg_temp.fails(format('update public.lines set amount = 2 where user_id = %L and entry_id = ''m50'' and idx = 1', ua));
  if coalesce(r, 'ผ่าน') not like '23514|Entry %' then raise exception 'FAIL: T5b รายการผิดในชุดใหญ่ต้องถูกจับ (%)', r; end if;

  raise exception 'TESTS_PASSED (rollback แล้ว ไม่มีข้อมูลทดสอบเหลือ)';
end
$t$;
