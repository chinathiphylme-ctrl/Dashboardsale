-- One row per answer in the call form (multi-select split on |) — ready for bar charts in Looker.
-- answer_detail: when the answer is vague ("อื่น ๆ (เขียนในสรุป)" / "ไม่ให้เหตุผล") the reason read from the note (note_reason)
with c as (select * from {{ ref('fct_crm_calls') }}),
f as (
    select call_id, day, week, staff, outcome, note_reason, 'talkwhy' as field, 'ทำไมยังไม่ซื้อ (คุยได้)' as field_th, talkwhy as v from c
    union all select call_id, day, week, staff, outcome, note_reason, 'wonwhy',  'ทำไมซื้อ',            wonwhy  from c
    union all select call_id, day, week, staff, outcome, note_reason, 'lostwhy', 'ทำไมไม่ซื้อแล้ว',      lostwhy from c
    union all select call_id, day, week, staff, outcome, note_reason, 'adh',     'ทานสม่ำเสมอไหม',      adh     from c
    union all select call_id, day, week, staff, outcome, note_reason, 'res',     'ผลที่รู้สึก',           res     from c
    union all select call_id, day, week, staff, outcome, note_reason, 'tags',    'อาการ / โรค',         tags    from c
    union all select call_id, day, week, staff, outcome, note_reason, 'who',     'ใครทาน',              who     from c
    union all select call_id, day, week, staff, outcome, note_reason, 'worry',   'กังวลเรื่อง',          worry   from c
),
s as (
    select call_id, day, week, staff, outcome, note_reason, field, field_th, trim(unnest(string_split(v, '|'))) as answer
    from f where v is not null and trim(v) <> ''
)
select
    call_id, day, week, staff, outcome, field, field_th, answer,
    case when answer in ('อื่น ๆ (เขียนในสรุป)', 'ไม่ให้เหตุผล') then coalesce(note_reason, 'ไม่มีบันทึก') end as answer_detail,
    case when answer in ('อื่น ๆ (เขียนในสรุป)', 'ไม่ให้เหตุผล') then answer || ' › ' || coalesce(note_reason, 'ไม่มีบันทึก') else answer end as answer_full
from s
where answer <> ''
