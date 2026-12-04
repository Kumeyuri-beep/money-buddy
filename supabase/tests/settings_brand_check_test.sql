-- ทดสอบ migration 20261210000300: constraint settings_brand_check (รูปแบบคีย์ menuNames และ brand ในตาราง settings · home v2 PR 4)
-- วิธีรัน: วางทั้งไฟล์ใน Supabase SQL Editor (หรือ admin:sql-tests) **หลังใส่ migration 20261210000300_settings_brand_check** · จบด้วย rollback: TESTS_PASSED
-- ไม่ใช้ข้อมูลการเงินจริง (ชื่อทั้งหมดสมมติ)

create function pg_temp.settle() returns void language plpgsql as $$ begin execute 'set constraints all immediate'; execute 'set constraints all deferred'; end $$;
create function pg_temp.state_of(p_sql text) returns text language plpgsql as $$ begin execute p_sql; perform pg_temp.settle(); return null; exception when others then return sqlstate; end $$;
create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
declare v_sid uuid := md5(p_user::text)::uuid;
begin
  execute 'reset role';
  insert into auth.sessions (id, user_id) values (v_sid, p_user) on conflict (id) do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'session_id', v_sid, 'is_anonymous', false)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.logout() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
grant execute on function pg_temp.settle(), pg_temp.state_of(text), pg_temp.login(uuid), pg_temp.logout() to public;

do $t$
declare
  ua uuid := gen_random_uuid();
  st text;
  v jsonb;
  i integer;
  good jsonb[];
  bad jsonb[];
begin
  insert into auth.users (id, email, encrypted_password, aud, role, instance_id)
  values (ua, 'a-brand@users.money-buddy.internal', extensions.crypt('old-password-1', extensions.gen_salt('bf')), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  update auth.users set encrypted_password = extensions.crypt('new-password-1', extensions.gen_salt('bf')) where id = ua;

  -- T1 constraint มีอยู่และผ่านการตรวจแล้ว (validated)
  if not exists (select 1 from pg_constraint where conname = 'settings_brand_check' and conrelid = 'public.settings'::regclass and convalidated) then
    raise exception 'FAIL: T1 ไม่มี constraint settings_brand_check หรือยังไม่ validated';
  end if;

  good := array[
    '{}'::jsonb,                                                                 -- ไม่มีสองคีย์นี้
    '{"payDay": 25, "theme": "light"}'::jsonb,                                   -- คีย์อื่นไม่เกี่ยว
    '{"menuNames": {"today": "หน้าแรก"}}'::jsonb,
    '{"menuNames": {"today": "ก", "ledger": "ข", "bills": "ค", "portfolio": "ง", "averaging": "จ", "retirement": "ฉ", "tax": "ช"}}'::jsonb,
    jsonb_build_object('menuNames', jsonb_build_object('today', repeat('กี่', 20))),   -- 20 ตัวที่เห็น = 60 code point
    jsonb_build_object('menuNames', jsonb_build_object('tax', repeat('ก', 80))),       -- ขอบ 80 code point
    '{"menuNames": {"today": "เงิน ออม 😀"}}'::jsonb,                            -- ช่องว่างตรงกลาง + อีโมจิ
    '{"brand": {"appName": "เงินบ้าน", "logoText": "กข", "logoColor": "teal"}}'::jsonb,
    '{"brand": {"logoColor": "violet"}}'::jsonb,
    '{"brand": {"logoColor": "pink"}}'::jsonb,
    jsonb_build_object('brand', jsonb_build_object('logoText', repeat('ก', 8))),       -- ขอบ 8 code point
    '{"menuNames": {"bills": "บิล"}, "brand": {"appName": "Money Buddy"}, "payDay": 1}'::jsonb,
    '{"menuNames": {"bills": "Bills", "tax": "sus"}}'::jsonb,                   -- ตัว s/u หัวท้าย (พิสูจน์ว่า escape ของ regex ไม่เพี้ยนเป็น ^s|s$)
    '{"brand": {"appName": "sun u0001", "logoText": "Fs"}}'::jsonb
  ];
  bad := array[
    '{"menuNames": {}}'::jsonb,                                                  -- 1 object ว่าง
    '{"menuNames": ["หน้าแรก"]}'::jsonb,                                         -- 2 ไม่ใช่ object
    '{"menuNames": "หน้าแรก"}'::jsonb,                                           -- 3
    '{"menuNames": {"account": "โปรไฟล์"}}'::jsonb,                              -- 4 คีย์ที่ไม่อยู่ในเมนู
    '{"menuNames": {"today": "ก", "hacker": "x"}}'::jsonb,                       -- 5
    '{"menuNames": {"today": 5}}'::jsonb,                                        -- 6 ค่าไม่ใช่ข้อความ
    '{"menuNames": {"today": null}}'::jsonb,                                     -- 7
    '{"menuNames": {"today": ["ก"]}}'::jsonb,                                    -- 8
    '{"menuNames": {"today": ""}}'::jsonb,                                       -- 9 ว่าง
    '{"menuNames": {"today": " หน้าแรก"}}'::jsonb,                               -- 10 ช่องว่างหัว
    '{"menuNames": {"today": "หน้าแรก "}}'::jsonb,                               -- 11 ช่องว่างท้าย
    jsonb_build_object('menuNames', jsonb_build_object('today', repeat('ก', 81))),     -- 12 เกิน 80
    jsonb_build_object('menuNames', jsonb_build_object('today', 'หน้า' || chr(10) || 'แรก')),   -- 13 ขึ้นบรรทัด
    jsonb_build_object('menuNames', jsonb_build_object('today', 'หน้า' || chr(8238) || 'แรก')), -- 14 กลับทิศ U+202E
    jsonb_build_object('menuNames', jsonb_build_object('today', 'หน้า' || chr(8203) || 'แรก')), -- 15 ศูนย์ความกว้าง
    jsonb_build_object('menuNames', jsonb_build_object('today', 'หน้า' || chr(65279) || 'แรก')),-- 16 BOM
    jsonb_build_object('menuNames', jsonb_build_object('today', 'หน้า' || chr(133) || 'แรก')),  -- 17 C1
    jsonb_build_object('menuNames', jsonb_build_object('today', 'หน้า' || chr(8232) || 'แรก')), -- 18 U+2028
    jsonb_build_object('menuNames', jsonb_build_object('today', 'หน้า' || chr(8205) || 'แรก')), -- 19 ZWJ
    '{"brand": {}}'::jsonb,                                                      -- 20
    '{"brand": "Money Buddy"}'::jsonb,                                           -- 21
    '{"brand": {"appName": "ก", "logoUrl": "https://example.com/x.png"}}'::jsonb,-- 22 คีย์แปลก
    '{"brand": {"appName": null}}'::jsonb,                                       -- 23
    '{"brand": {"appName": ""}}'::jsonb,                                         -- 24
    jsonb_build_object('brand', jsonb_build_object('appName', repeat('ก', 81))),       -- 25
    jsonb_build_object('brand', jsonb_build_object('appName', 'เงิน' || chr(9) || 'บ้าน')),    -- 26 แท็บ
    jsonb_build_object('brand', jsonb_build_object('logoText', repeat('ก', 9))),       -- 27 โลโก้เกิน 8
    '{"brand": {"logoText": " ก"}}'::jsonb,                                      -- 28
    '{"brand": {"logoColor": "#8B5CF6"}}'::jsonb,                                -- 29 สีนอกรายการ
    '{"brand": {"logoColor": "Violet"}}'::jsonb,                                 -- 30
    '{"brand": {"logoColor": "red"}}'::jsonb,                                    -- 31
    '{"brand": {"logoColor": 1}}'::jsonb                                         -- 32
  ];

  perform pg_temp.login(ua);
  insert into public.settings (value) values ('{"payDay": 5}'::jsonb);

  -- T2 ค่าที่ถูกผ่านทั้ง update ตรง
  for i in 1 .. array_length(good, 1) loop
    st := pg_temp.state_of(format('update public.settings set value = %L::jsonb where user_id = %L', good[i]::text, ua));
    if st is not null then raise exception 'FAIL: T2 ค่าที่ถูกแบบที่ % ถูกปฏิเสธ (%)', i, st; end if;
  end loop;

  -- T3 ค่าผิดรูปถูกปฏิเสธ 23514 และค่าเดิมไม่เปลี่ยน
  update public.settings set value = '{"payDay": 5}'::jsonb where user_id = ua;
  for i in 1 .. array_length(bad, 1) loop
    st := pg_temp.state_of(format('update public.settings set value = %L::jsonb where user_id = %L', bad[i]::text, ua));
    if st is distinct from '23514' then raise exception 'FAIL: T3 ค่าผิดแบบที่ % ต้อง 23514 ได้ %', i, st; end if;
  end loop;
  if (select value from public.settings where user_id = ua) is distinct from '{"payDay": 5}'::jsonb then raise exception 'FAIL: T3 ค่าเดิมเปลี่ยน'; end if;

  -- T4 ทาง RPC ที่แอปใช้จริง (merge_settings_if): ค่าถูกบันทึกได้ · ค่าผิดถูกปฏิเสธและค่าเดิมคงอยู่
  v := public.merge_settings_if('{"menuNames": {"today": "หน้าแรก"}, "brand": {"logoColor": "blue"}}'::jsonb, '{}', '{"menuNames": null, "brand": null}'::jsonb);
  if (select value from public.settings where user_id = ua) is distinct from '{"payDay": 5, "menuNames": {"today": "หน้าแรก"}, "brand": {"logoColor": "blue"}}'::jsonb then
    raise exception 'FAIL: T4 merge_settings_if บันทึกค่าที่ถูกไม่ได้';
  end if;
  st := pg_temp.state_of($q$select public.merge_settings_if('{"brand": {"logoColor": "red"}}'::jsonb, '{}', null)$q$);
  if st is distinct from '23514' then raise exception 'FAIL: T4 merge_settings_if ค่าผิดต้อง 23514 ได้ %', st; end if;
  if (select value -> 'brand' from public.settings where user_id = ua) is distinct from '{"logoColor": "blue"}'::jsonb then raise exception 'FAIL: T4 ค่าเดิมเปลี่ยนหลังถูกปฏิเสธ'; end if;
  -- ลบคีย์ (กด "ค่าเดิม") ผ่าน
  v := public.merge_settings_if('{}'::jsonb, array['menuNames', 'brand'], null);
  if (select value from public.settings where user_id = ua) is distinct from '{"payDay": 5}'::jsonb then raise exception 'FAIL: T4 ลบคีย์ไม่ได้'; end if;

  perform pg_temp.logout();
  raise exception 'TESTS_PASSED';
end
$t$;
