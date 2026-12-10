-- One row per call saved in CRM V3 (no phone, no note text)
select
    entry_id                                    as call_id,
    at_th                                       as called_at,
    day,
    cast(date_trunc('week', day) as date)       as week,
    staff,
    outcome,
    case outcome when 'talk' then 'คุยได้' when 'won' then 'ปิดการขาย' when 'lost' then 'ไม่ซื้อแล้ว'
                 when 'noans' then 'ไม่รับสาย' when 'busy' then 'ไม่สะดวก / สายไม่ว่าง' else outcome end as outcome_th,
    outcome in ('talk', 'won', 'lost')          as talked,
    customer_id,
    known_customer,
    crm_round,
    case when outcome = 'won' then amount end   as won_amount,
    has_appt,
    talkwhy, wonwhy, lostwhy, adh, res, tags, who, worry,
    note_reason
from {{ ref('stg_crm__activity') }}
where kind = 'call'
