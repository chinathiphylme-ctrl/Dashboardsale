-- One row per message the staff marked in CRM V3 (sent / do-not-contact / skip). No phone, no text.
select
    entry_id                                    as message_id,
    at_th                                       as sent_at,
    day,
    cast(date_trunc('week', day) as date)       as week,
    staff,
    outcome,
    template,
    customer_id,
    known_customer
from {{ ref('stg_crm__activity') }}
where kind = 'msg'
