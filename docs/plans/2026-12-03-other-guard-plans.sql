-- แผนคำสั่งที่ยังไม่ได้ตรวจ (HANDOFF §137 ข้อ 4 · docs/plans/2026-12-03-other-guard-plans.md) ใต้สิทธิ์ผู้ใช้ทั่วไป ผู้ใช้ใหม่ที่ยังไม่มีสถิติ
-- ข้อมูลสมมติ: 15,000 รายการ (30,000 บรรทัด) · แลกเงิน 500 · รายการซื้อขาย 500 · ไม่แก้โครงสร้าง ไม่แตะข้อมูลจริง · จบด้วย raise เสมอ (ย้อนกลับ ไม่ถือเป็น TESTS_PASSED)
-- ผล: gN = ดัชนีที่แผนทั่วไปเลือก · cN = ดัชนีที่แผนเฉพาะค่าเลือก · seq = อ่านทั้งตาราง · rN = จำนวนแถวที่อ่านทิ้งในแผนเฉพาะค่า (Rows Removed by Filter)
create function pg_temp.settle() returns void language plpgsql as $$ begin execute 'set constraints all immediate'; execute 'set constraints all deferred'; end $$;
grant execute on function pg_temp.settle() to public;
create function pg_temp.mkuser() returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, encrypted_password, aud, role, instance_id)
  values (u, u::text || '-pl@users.money-buddy.internal', extensions.crypt('old-password-1', extensions.gen_salt('bf')), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  update auth.users set encrypted_password = extensions.crypt('new-password-1', extensions.gen_salt('bf')) where id = u;
  insert into auth.sessions (id, user_id) values (md5(u::text)::uuid, u);
  return u;
end $$;
create function pg_temp.become(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'session_id', md5(u::text)::uuid, 'is_anonymous', false)::text, true);
  perform set_config('request.headers', json_build_object('x-expected-user', u)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.leave() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.headers', '', true);
end $$;
grant execute on function pg_temp.leave() to public;
do $t$
declare u uuid; out text := ''; q text; plan text; m text; r text; i integer := 0; qs text[]; trades_note text := 'trades=500';
begin
  u := pg_temp.mkuser();
  insert into public.accounts (user_id, id, type, name, currency) values (u, 'w1', 'asset', 'w1', 'THB'), (u, 'food', 'expense', 'food', 'THB');
  insert into public.entries (user_id, id, date, memo, source) select u, 's' || g, date '2026-11-02', '', 'manual' from generate_series(1, 15000) g;
  insert into public.lines (user_id, entry_id, idx, account_id, amount) select u, 's' || g, j, case when j = 1 then 'food' else 'w1' end, case when j = 1 then 1 else -1 end from generate_series(1, 15000) g, generate_series(1, 2) j;
  insert into public.fx_exchanges (user_id, id, date, direction, thb_satang, usd_cents, rate_micro, entry_id)
    select u, 'x' || g, date '2026-11-02', 'thb_to_usd', 3500, 100, 35000000, 's' || g from generate_series(1, 500) g;
  perform pg_temp.settle();
  -- รายการซื้อขายผูกสมุด: ใส่ตรงโดยข้ามตัวตรวจ (เฉพาะธุรกรรมนี้ ย้อนกลับทั้งหมด) · ใส่ไม่ได้ = รายงานว่าไม่มีข้อมูล trades
  begin
    execute 'set local session_replication_role = replica';
    insert into public.accounts (user_id, id, type, name, currency, kind) values (u, 'inv', 'asset', 'inv', 'THB', 'investment');
    insert into public.assets (user_id, id, name, kind, account_id) values (u, 'a1', 'a1', 'stock', 'inv');
    insert into public.trades (user_id, id, asset_id, kind, date, units, amount, entry_id)
      select u, 't' || g, 'a1', 'buy', date '2026-11-02', '100000000', 100, 's' || (1000 + g) from generate_series(1, 500) g;
    execute 'set local session_replication_role = origin';
  exception when others then
    trades_note := 'trades=0(' || sqlstate || ')';
  end;
  qs := array[
    -- 1 การตรวจแลกเงินตอนนำเข้า และ delete_entry_batch: นับบรรทัดของรายการ
    'select count(*) from public.lines l where l.user_id = $1 and l.entry_id = $2',
    -- 2 การตรวจแลกเงินตอนนำเข้า: นับบรรทัดพร้อมชนิดบัญชี
    'select count(*) from public.lines l join public.accounts a on a.user_id = l.user_id and a.id = l.account_id where l.user_id = $1 and l.entry_id = $2 and a.type = ''asset''',
    -- 3 entries_trade_guard / lines_trade_guard: รายการซื้อขายที่ผูกกับรายการ
    'select exists (select 1 from public.trades t where t.user_id = $1 and t.entry_id = $2)',
    -- 4 entries_trade_guard: แลกเงินที่ผูกกับรายการ (มีดัชนีจาก #315 แล้ว · ยืนยัน)
    'select exists (select 1 from public.fx_exchanges x where x.user_id = $1 and x.entry_id = $2)',
    -- 5 delete_entry_batch: รายการแรก 500 รายการเรียงตาม id
    'select x.id from public.entries x where x.user_id = $1 and $2::text is not null order by x.id limit 500'];
  perform pg_temp.become(u);
  foreach q in array qs loop
    i := i + 1;
    execute 'explain (generic_plan, format json) ' || q into plan;
    select string_agg(distinct x[1], ',') into m from regexp_matches(plan, '"Index Name": "([a-z_]+)"', 'g') x;
    out := out || ' g' || i || '=' || coalesce(m, 'seq');
    execute 'explain (analyze, format json) ' || replace(replace(q, '$1', quote_literal(u) || '::uuid'), '$2', quote_literal('s1499')) into plan;
    select string_agg(distinct x[1], ',') into m from regexp_matches(plan, '"Index Name": "([a-z_]+)"', 'g') x;
    select coalesce(sum(x[1]::bigint), 0)::text into r from regexp_matches(plan, '"Rows Removed by Filter": ([0-9]+)', 'g') x;
    out := out || ' c' || i || '=' || coalesce(m, 'seq') || ' r' || i || '=' || r;
  end loop;
  perform pg_temp.leave();
  raise exception 'FAIL: PLANS % % (ไม่ใช่ TESTS_PASSED)', trades_note, out;
end
$t$;
