-- CRM V3 call / message log. LOCAL ONLY (has phone + note). Marts keep customer_id and note_reason, never the note text.
-- note_reason: keyword groups for the free-text note, first match wins (same rules as the CRM weekly notebook)
with a as (
    select * from {{ source('raw', 'crm_activity') }}
)
select
    a.entry_id,
    a.kind,
    cast(replace(cast(a."at" as varchar), 'Z', '') as timestamp) + interval 7 hour   as at_th,
    cast(cast(replace(cast(a."at" as varchar), 'Z', '') as timestamp) + interval 7 hour as date) as day,
    a.staff,
    a.outcome,
    a.phone,
    case when i.known_customer then i.customer_id end                                  as customer_id,
    coalesce(i.known_customer, false)                                                  as known_customer,
    try_cast(a."round" as integer)                                                     as crm_round,
    cast(a.prod as varchar)                                                            as product,
    cast(a.tpl as varchar)                                                             as template,
    try_cast(a.amt as double)                                                          as amount,
    a.appt is not null and cast(a.appt as varchar) not in ('', 'null', 'false')        as has_appt,
    a.note,
    json_extract_string(a.f_json, '$.talkwhy')  as talkwhy,
    json_extract_string(a.f_json, '$.wonwhy')   as wonwhy,
    json_extract_string(a.f_json, '$.lostwhy')  as lostwhy,
    json_extract_string(a.f_json, '$.adh')      as adh,
    json_extract_string(a.f_json, '$.res')      as res,
    json_extract_string(a.f_json, '$.tags')     as tags,
    json_extract_string(a.f_json, '$.who')      as who,
    json_extract_string(a.f_json, '$.worry')    as worry,
    case
        when a.note is null or trim(a.note) = ''                                          then null
        when regexp_matches(a.note, 'หมอ|ค่าตับ|ค่าไต')                                      then 'หมอสั่งหยุด / ทานยาหมออยู่'
        when regexp_matches(a.note, 'แพ้|กรดไหลย้อน|ลำไส้|ปวดท้อง|ท้องเสีย|ผลข้างเคียง')       then 'แพ้ / ไม่สบายท้อง'
        when regexp_matches(lower(a.note), 'ยี่ห้ออื่น|ตัวอื่น|แบล็อคมอร์|blackmores|เบต้าออย|ดร\.|บิ๊กซี') then 'ใช้ยี่ห้ออื่น'
        when regexp_matches(a.note, 'ไม่ได้ทานเอง|เป็นคนทาน|พี่สาว|ฝากสั่ง|คุณลุง|ซื้อให้|ลูกเป็นคน')  then 'ไม่ได้ทานเอง (คนอื่นในบ้านทาน)'
        when regexp_matches(a.note, 'ไม่เห็นผล|เฉย ?ๆ|ไม่รู้สึก')                             then 'ไม่เห็นผล'
        when regexp_matches(a.note, 'เงิน|ราคา|งบ')                                         then 'เงิน / ราคา'
        when regexp_matches(a.note, 'เพิ่งซื้อ|ยังมี|ยังเหลือ|ตุน')                           then 'ยังมีของ / เพิ่งซื้อ'
        when regexp_matches(a.note, 'แตก|ไม่พอใจ|เสียความ|ไม่ได้เรื่อง')                      then 'สินค้าเสีย / ไม่พอใจ'
        when regexp_matches(a.note, 'ไม่ต่อเนื่อง|พักทาน|เลิกทาน|หยุด')                      then 'ทานไม่ต่อเนื่อง / พักเอง'
        when regexp_matches(a.note, 'เฟส|ไลน์|ทักมา|ติดต่อมา')                               then 'ขอข้อมูลทางเฟส/ไลน์ จะทักมาเอง'
        when regexp_matches(a.note, 'สั่งกับเพจ|คอนเฟิร์ม|สนใจรับ')                          then 'สั่งแล้ว / รอคอนเฟิร์ม'
        when regexp_matches(a.note, 'ไม่อยู่|ไม่สะดวก|ขี่รถ|ไม่ว่าง')                        then 'ไม่สะดวกคุย / ไม่อยู่'
        when regexp_matches(a.note, 'ไม่สนใจ|ไม่ได้ทาน')                                    then 'เลิก / ไม่สนใจแล้ว (ไม่บอกว่าทำไม)'
        else 'อ่านบันทึกแล้วยังจัดกลุ่มไม่ได้'
    end as note_reason
from a
left join {{ source('raw', 'legacy_crm_ids') }} i on i.phone = a.phone
