-- ทดสอบ migration 20261201000300_fx_exchanges_entry_index: ดัชนี (user_id, entry_id) ของ fx_exchanges มีอยู่และใช้ได้
-- วิธีรัน: **หลังใส่ migration** · จบด้วย raise TESTS_PASSED (อ่านอย่างเดียว) · พฤติกรรมของด่านรายการแลกเงินทดสอบใน usd_fx_entry_lock_test.sql

do $t$
declare
  c record;
begin
  select i.indisvalid, i.indisready, i.indisunique, i.indpred is null as full_index,
         (select array_agg(a.attname::text order by k.n) from unnest(i.indkey) with ordinality k(attnum, n) join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as cols,
         am.amname
    into c
    from pg_index i join pg_class x on x.oid = i.indexrelid join pg_am am on am.oid = x.relam
   where i.indrelid = 'public.fx_exchanges'::regclass and x.relname = 'fx_exchanges_user_entry_idx';
  if not found then raise exception 'FAIL: T1a ไม่พบดัชนี fx_exchanges_user_entry_idx'; end if;
  if not (c.indisvalid and c.indisready) then raise exception 'FAIL: T1b ดัชนียังใช้ไม่ได้'; end if;
  if c.cols is distinct from array['user_id', 'entry_id'] then raise exception 'FAIL: T1c คอลัมน์ต้องเป็น user_id, entry_id (ได้ %)', c.cols; end if;
  if c.amname <> 'btree' or not c.full_index then raise exception 'FAIL: T1d ต้องเป็น btree ครอบทุกแถว'; end if;
  if c.indisunique then raise exception 'FAIL: T1e ต้องไม่บังคับไม่ซ้ำ (ไม่เปลี่ยนพฤติกรรม)'; end if;

  raise exception 'TESTS_PASSED (อ่านอย่างเดียว)';
end
$t$;
