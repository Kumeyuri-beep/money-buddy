-- โลโก้แอปและรูปโปรไฟล์ที่ผู้ใช้อัปโหลด (เจ้าของอนุมัติ 8 ธ.ค. 2569 · docs/proposals/upload-logo-avatar.md ทาง ค.)
-- คนละไม่เกิน 2 แถว (logo, avatar) · รูปถูกครอปและย่อในเครื่องก่อนส่ง · เก็บเป็นข้อความ base64 ไม่เกิน 65536 ไบต์
-- ฐานข้อมูลตรวจแค่ขนาดและไบต์ต้นไฟล์ ไม่รับรองว่าทั้งไฟล์เป็นรูปที่ดี ฝั่งแสดงผลต้องตรวจซ้ำ
-- เป็นการเพิ่มอย่างเดียว · แตะ RLS, GRANT และ trigger จึงต้องรันเทสต์ SQL ครบทุกไฟล์
-- ย้อนกลับ (เจ้าของสั่งเท่านั้น): drop table public.user_images;

create table public.user_images (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slot text not null check (slot in ('logo', 'avatar')),
  mime text not null check (mime in ('image/webp', 'image/jpeg')),
  -- เพดานความยาวข้อความตัดของใหญ่ทิ้งก่อนถึงขั้นถอดรหัส
  data text not null constraint user_images_data_format
    check (octet_length(data) <= 87384 and char_length(data) % 4 = 0 and data ~ '^[A-Za-z0-9+/]+={0,2}$'),
  primary key (user_id, slot),
  constraint user_images_size check (octet_length(decode(data, 'base64')) <= 65536),
  constraint user_images_magic check (
    (mime = 'image/webp' and substring(decode(data, 'base64') from 1 for 4) = '\x52494646'::bytea   -- RIFF
                         and substring(decode(data, 'base64') from 9 for 4) = '\x57454250'::bytea)  -- WEBP
    or (mime = 'image/jpeg' and substring(decode(data, 'base64') from 1 for 3) = '\xffd8ff'::bytea))
);

alter table public.user_images enable row level security;
create policy user_images_own on public.user_images
  as permissive for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy user_images_gate on public.user_images
  as restrictive for all to authenticated
  using ((select private.can_use_data())) with check ((select private.can_use_data()));

revoke all on public.user_images from public, anon, authenticated;
grant select, insert, update, delete on public.user_images to authenticated;

create trigger a_expected_user_trg before insert or update or delete on public.user_images
  for each statement execute function private.expected_user_header_guard();
