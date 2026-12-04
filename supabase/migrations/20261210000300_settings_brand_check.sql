-- home v2 PR 4: ตรวจรูปแบบคีย์ใหม่ menuNames และ brand ในตาราง settings (เจ้าของเลือกทาง ก 4 ธ.ค. 2569 · docs/proposals/home-v2-pr4-brand-storage.md)
-- ฝั่งแอปตรวจด้วย src/domain/bills/brandSettings.ts อยู่แล้ว · constraint นี้กันการยิง REST ตรงด้วย token ของตัวเองให้ได้ค่าผิดรูป
-- ตรงกับฝั่งแอป:
--   menuNames = object ไม่ว่าง · คีย์อยู่ในรายการหน้าที่มีจริง 7 หน้า · ค่าเป็นข้อความ
--   brand = object ไม่ว่าง · คีย์ appName / logoText / logoColor เท่านั้น · logoColor เป็นชื่อสี 1 ใน 5
--   ข้อความ: ไม่ว่าง · ไม่มีช่องว่างหัวท้าย · ไม่มีอักขระควบคุม/มองไม่เห็น/กลับทิศ/ตัวแบ่งบรรทัด
--   ความยาว: ฐานข้อมูลนับ "ตัวอักษรที่เห็น" ไม่ได้ จึงจำกัด code point 4 เท่า (ชื่อ 20 ตัว ≤ 80 · โลโก้ 2 ตัว ≤ 8) แอปจำกัดเท่ากัน (CODE_POINTS_PER_CHAR)
-- ไม่มี subquery (check constraint ใช้ไม่ได้) ใช้ jsonpath แทน · ไม่สร้างฟังก์ชันใหม่ (ไม่มีเรื่องสิทธิ์ EXECUTE)
-- ก่อนใส่: นับแถวที่ขัด (นับอย่างเดียว ไม่แสดงเนื้อหา) คาดว่า 0 เพราะยังไม่มีใครมีสองคีย์นี้ · ใช้ NOT VALID แล้ว VALIDATE
-- migration แบบ "เพิ่ม" (add constraint) · ไม่แตะ GRANT/REVOKE นโยบาย RLS หรือ trigger
-- ช่องว่างหัวท้าย: ฐานข้อมูลตรวจด้วย regex "ช่องว่าง" (class s ของ Postgres) ซึ่งครอบน้อยกว่า trim() ของแอป (เช่น NBSP) จึงหลวมกว่าแอปโดยตั้งใจ · แอปเข้มกว่าเสมอ ค่าที่ไม่ผ่านแอปถูก sanitize ทิ้งตอนโหลด
-- NOT VALID แล้ว VALIDATE อยู่ในธุรกรรมเดียวกัน ล็อกจาก add constraint จึงค้างจน commit · ตาราง settings มีแถวละผู้ใช้ เล็กมาก ยอมรับได้ (ทำตามกติกาเพิ่ม constraint)
-- รายชื่อเมนู 7 หน้าต้องตรงกับ MENU_IDS ใน src/domain/bills/brandSettings.ts (มีเทสต์เทียบ)
-- ย้อนกลับ: alter table public.settings drop constraint settings_brand_check;
alter table public.settings
  add constraint settings_brand_check
  check (
    (
      not (value ? 'menuNames')
      or (
        jsonb_typeof(value -> 'menuNames') = 'object'
        and value -> 'menuNames' <> '{}'::jsonb
        and not jsonb_path_exists(value, '$.menuNames.keyvalue() ? (!(@.key == "today" || @.key == "ledger" || @.key == "bills" || @.key == "portfolio" || @.key == "averaging" || @.key == "retirement" || @.key == "tax") || @.value.type() != "string")')
        and not jsonb_path_exists(value, '$.menuNames.* ? (@ like_regex "^$|^.{81,}$|^\\s|\\s$|[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]")')
      )
    )
    and (
      not (value ? 'brand')
      or (
        jsonb_typeof(value -> 'brand') = 'object'
        and value -> 'brand' <> '{}'::jsonb
        and not jsonb_path_exists(value, '$.brand.keyvalue() ? (!(@.key == "appName" || @.key == "logoText" || @.key == "logoColor"))')
        and (
          not (value -> 'brand' ? 'appName')
          or (jsonb_typeof(value #> '{brand,appName}') = 'string' and not jsonb_path_exists(value, '$.brand.appName ? (@ like_regex "^$|^.{81,}$|^\\s|\\s$|[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]")'))
        )
        and (
          not (value -> 'brand' ? 'logoText')
          or (jsonb_typeof(value #> '{brand,logoText}') = 'string' and not jsonb_path_exists(value, '$.brand.logoText ? (@ like_regex "^$|^.{9,}$|^\\s|\\s$|[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]")'))
        )
        and (
          not (value -> 'brand' ? 'logoColor')
          or (jsonb_typeof(value #> '{brand,logoColor}') = 'string' and (value #>> '{brand,logoColor}') in ('violet', 'blue', 'teal', 'orange', 'pink'))
        )
      )
    )
  ) not valid;
alter table public.settings validate constraint settings_brand_check;
