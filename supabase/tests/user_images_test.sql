-- ทดสอบ migration 20261210000400: ตาราง user_images (โลโก้แอปและรูปโปรไฟล์ · docs/proposals/upload-logo-avatar.md)
-- วิธีรัน: admin:sql-tests หรือวางทั้งไฟล์ใน Supabase SQL Editor **หลังใส่ migration 20261210000400** · จบด้วย rollback: TESTS_PASSED
-- ข้อมูลรูปทั้งหมดเป็นไบต์สังเคราะห์ (หัวไฟล์ + ศูนย์) ไม่ใช่รูปจริง

create function pg_temp.state_of(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return null; exception when others then return sqlstate; end $$;
create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
declare v_sid uuid := md5(p_user::text)::uuid;
begin
  execute 'reset role';
  insert into auth.sessions (id, user_id) values (v_sid, p_user) on conflict (id) do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'session_id', v_sid, 'is_anonymous', false)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.logout() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
-- ข้อความ base64 บรรทัดเดียวของไบต์ที่ขึ้นต้นตามชนิด ยาวรวม p_len ไบต์
create function pg_temp.webp(p_len integer) returns text language sql as $$
  select translate(encode('\x524946460000000057454250'::bytea || decode(repeat('00', p_len - 12), 'hex'), 'base64'), E'\n', '')
$$;
create function pg_temp.jpeg(p_len integer) returns text language sql as $$
  select translate(encode('\xffd8ff'::bytea || decode(repeat('00', p_len - 3), 'hex'), 'base64'), E'\n', '')
$$;
grant execute on function pg_temp.state_of(text), pg_temp.login(uuid), pg_temp.logout(), pg_temp.webp(integer), pg_temp.jpeg(integer) to public;

do $t$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  uc uuid := gen_random_uuid();
  st text;
  n integer;
  bad text[][];
  i integer;
begin
  insert into auth.users (id, email, encrypted_password, aud, role, instance_id)
  select u, u::text || '@users.money-buddy.internal', extensions.crypt('old-password-1', extensions.gen_salt('bf')), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'
    from unnest(array[ua, ub, uc]) u;
  update auth.users set encrypted_password = extensions.crypt('new-password-1', extensions.gen_salt('bf')) where id in (ua, ub);

  -- T1 สิทธิ์ระดับตาราง: RLS เปิด · anon ไม่มีอะไรเลย · authenticated ไม่มี truncate
  if not (select relrowsecurity from pg_class where oid = 'public.user_images'::regclass) then raise exception 'FAIL: T1 ไม่ได้เปิด RLS'; end if;
  if has_table_privilege('anon', 'public.user_images', 'select') or has_table_privilege('anon', 'public.user_images', 'insert')
     or has_table_privilege('anon', 'public.user_images', 'update') or has_table_privilege('anon', 'public.user_images', 'delete') then
    raise exception 'FAIL: T1 anon มีสิทธิ์';
  end if;
  if has_table_privilege('authenticated', 'public.user_images', 'truncate') then raise exception 'FAIL: T1 authenticated มีสิทธิ์ truncate'; end if;

  -- T2 บันทึกสองช่อง ทั้งสองชนิด ขนาดพอดีเพดาน 65536 ไบต์ · เขียนทับด้วย upsert
  perform pg_temp.login(ua);
  insert into public.user_images (slot, mime, data) values ('logo', 'image/webp', pg_temp.webp(65536));
  insert into public.user_images (slot, mime, data) values ('avatar', 'image/jpeg', pg_temp.jpeg(40));
  insert into public.user_images (slot, mime, data) values ('avatar', 'image/webp', pg_temp.webp(40))
    on conflict (user_id, slot) do update set mime = excluded.mime, data = excluded.data;
  select count(*) into n from public.user_images;
  if n <> 2 then raise exception 'FAIL: T2 ต้องมี 2 แถว ได้ %', n; end if;
  if (select mime from public.user_images where slot = 'avatar') <> 'image/webp' then raise exception 'FAIL: T2 เขียนทับไม่ได้'; end if;

  -- T3 ค่าผิดถูกปฏิเสธ (23514 จาก constraint หรือ 22023 จากการถอด base64) และของเดิมไม่เปลี่ยน
  bad := array[
    array['banner', 'image/webp', pg_temp.webp(40)],                      -- 1 ช่องอื่น
    array['logo', 'image/png', pg_temp.webp(40)],                         -- 2 ชนิดอื่น
    array['logo', 'image/svg+xml', pg_temp.webp(40)],                     -- 3
    array['logo', 'image/webp', pg_temp.webp(65537)],                     -- 4 เกินเพดาน 1 ไบต์
    array['logo', 'image/webp', pg_temp.webp(70000)],                     -- 5 ข้อความยาวเกิน
    array['logo', 'image/webp', pg_temp.jpeg(40)],                        -- 6 ชนิดไม่ตรงไบต์
    array['logo', 'image/jpeg', pg_temp.webp(40)],                        -- 7
    array['logo', 'image/webp', translate(encode('\x524946460000000057415645'::bytea, 'base64'), E'\n', '')], -- 8 RIFF แต่เป็น WAVE
    array['logo', 'image/webp', encode('\x52494646'::bytea, 'base64')],   -- 9 สั้นกว่าหัวไฟล์
    array['logo', 'image/webp', ''],                                      -- 10 ว่าง
    array['logo', 'image/jpeg', '/9j/ AAA'],                              -- 11 มีช่องว่าง
    array['logo', 'image/jpeg', '/9j/A'],                                 -- 12 ความยาวหาร 4 ไม่ลงตัว
    array['logo', 'image/jpeg', '<svg onload=alert(1)>']                  -- 13
  ];
  for i in 1 .. array_length(bad, 1) loop
    st := pg_temp.state_of(format('update public.user_images set slot = %L, mime = %L, data = %L where slot = %L', bad[i][1], bad[i][2], bad[i][3], 'logo'));
    if st is null or st not in ('23514', '22023') then raise exception 'FAIL: T3 ค่าผิดแบบที่ % ได้ %', i, coalesce(st, 'สำเร็จ'); end if;
  end loop;
  if (select data from public.user_images where slot = 'logo') <> pg_temp.webp(65536) then raise exception 'FAIL: T3 ของเดิมเปลี่ยน'; end if;
  perform pg_temp.logout();

  -- T4 คน B มองไม่เห็น แก้ ลบ ของ A ไม่ได้ และเขียนแทน A ไม่ได้
  perform pg_temp.login(ub);
  select count(*) into n from public.user_images;
  if n <> 0 then raise exception 'FAIL: T4 B เห็นแถวของ A'; end if;
  update public.user_images set mime = 'image/jpeg', data = pg_temp.jpeg(40) where user_id = ua;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: T4 B แก้ของ A ได้'; end if;
  delete from public.user_images where user_id = ua;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: T4 B ลบของ A ได้'; end if;
  st := pg_temp.state_of(format('insert into public.user_images (user_id, slot, mime, data) values (%L, %L, %L, %L)', ua, 'logo', 'image/webp', pg_temp.webp(40)));
  if st is distinct from '42501' then raise exception 'FAIL: T4 B เขียนแทน A ต้อง 42501 ได้ %', coalesce(st, 'สำเร็จ'); end if;
  insert into public.user_images (slot, mime, data) values ('logo', 'image/webp', pg_temp.webp(40));
  st := pg_temp.state_of(format('update public.user_images set user_id = %L', ua));
  if st is distinct from '42501' then raise exception 'FAIL: T4 B ย้ายแถวไปเป็นของ A ต้อง 42501 ได้ %', coalesce(st, 'สำเร็จ'); end if;

  -- T5 หัวคำขอบอกคนละบัญชี = PT412 · ไม่มีหัวคำขอผ่าน API = PT428 · ตรงกัน = ผ่าน
  perform set_config('request.headers', json_build_object('x-expected-user', ua)::text, true);
  st := pg_temp.state_of($q$delete from public.user_images$q$);
  if st is distinct from 'PT412' then raise exception 'FAIL: T5 ต้อง PT412 ได้ %', coalesce(st, 'สำเร็จ'); end if;
  perform set_config('request.headers', '{"accept":"*/*"}', true);
  st := pg_temp.state_of($q$delete from public.user_images$q$);
  if st is distinct from 'PT428' then raise exception 'FAIL: T5 ต้อง PT428 ได้ %', coalesce(st, 'สำเร็จ'); end if;
  perform set_config('request.headers', json_build_object('x-expected-user', ub)::text, true);
  st := pg_temp.state_of($q$delete from public.user_images$q$);
  if st is not null then raise exception 'FAIL: T5 หัวคำขอตรงแต่ลบไม่ได้ %', st; end if;
  perform set_config('request.headers', '', true);
  perform pg_temp.logout();

  -- T6 ยังไม่เปลี่ยนรหัสผ่าน = อ่านและเขียนไม่ได้ (มีแถวของตัวเองอยู่ก็ไม่เห็น)
  insert into public.user_images (user_id, slot, mime, data) values (uc, 'avatar', 'image/webp', pg_temp.webp(40));
  perform pg_temp.login(uc);
  select count(*) into n from public.user_images;
  if n <> 0 then raise exception 'FAIL: T6 ยังไม่เปลี่ยนรหัสแต่อ่านได้ %', n; end if;
  st := pg_temp.state_of(format('insert into public.user_images (slot, mime, data) values (%L, %L, %L)', 'logo', 'image/webp', pg_temp.webp(40)));
  if st is distinct from '42501' then raise exception 'FAIL: T6 ต้อง 42501 ได้ %', coalesce(st, 'สำเร็จ'); end if;
  perform pg_temp.logout();

  -- T7 ลบผู้ใช้ = แถวรูปหายตาม cascade (ของคนอื่นยังอยู่)
  insert into public.user_images (user_id, slot, mime, data) values (ub, 'logo', 'image/webp', pg_temp.webp(40));
  select count(*) into n from public.user_images where user_id = ua;
  if n <> 2 then raise exception 'FAIL: T7 แถวของ A ก่อนลบต้องมี 2 ได้ %', n; end if;
  delete from auth.users where id = ua;
  select count(*) into n from public.user_images where user_id = ua;
  if n <> 0 then raise exception 'FAIL: T7 แถวยังค้าง %', n; end if;
  select count(*) into n from public.user_images where user_id = ub;
  if n <> 1 then raise exception 'FAIL: T7 แถวของคนอื่นต้องยังอยู่ ได้ %', n; end if;

  raise exception 'TESTS_PASSED';
end
$t$;
