-- One row per event in the admin-site follow-up system (ระบบติดตาม 7 รอบ): create / round / order / status / skip / auto.
-- Lead fields come along (product, page, lead status). customer_id only when the lead is linked to a counted order.
-- No customer name, notes or chat link (not even pulled).
with e as (select * from {{ source('raw', 'admin_fu_events') }}),
l as (select * from {{ source('raw', 'admin_fu_leads') }}),
s as (select cast(id as varchar) as id, name from {{ source('raw', 'admin_staff') }}),
lo as (   -- one order per lead (first linked) -> customer
    select cast(f.lead_id as varchar) as lead_id,
           arg_min(case when regexp_matches(cast(f.order_id as varchar), '^[0-9]+$') then 'PK-' || f.order_id else cast(f.order_id as varchar) end,
                   f.linked_at) as order_id
    from {{ source('raw', 'admin_fu_orders') }} f group by 1
),
lc as (   -- else: the lead's chat -> any counted order made from that chat (order↔chat pairs) -> customer
    select cast(l.id as varchar) as lead_id, arg_min(o.customer_id, o.order_date) as customer_id
    from {{ source('raw', 'admin_fu_leads') }} l
    join {{ ref('bridge_order_chat') }} b on b.conversation_id = cast(l.conversation_id as varchar)
    join {{ ref('fct_orders') }} o on o.order_id = b.order_id and o.customer_id is not null
    group by 1
)
select
    cast(e.id as varchar)                                               as event_id,
    cast(e.lead_id as varchar)                                          as lead_id,
    timezone('Asia/Bangkok', cast(e."at" as timestamptz))               as event_at,
    cast(timezone('Asia/Bangkok', cast(e."at" as timestamptz)) as date) as day,
    e.kind,
    e.round_no,
    e.result,
    cast(e.due_day as date)                                             as due_day,
    case when regexp_matches(cast(e.order_id as varchar), '^[0-9]+$') then 'PK-' || e.order_id else cast(e.order_id as varchar) end as order_id,
    coalesce(sb.name, cast(e."by" as varchar))                          as staff,
    l.product,
    l.page_id,
    l.status                                                            as lead_status,
    l.source                                                            as lead_source,
    cast(l.first_day as date)                                           as lead_first_day,
    so.name                                                             as lead_owner,
    coalesce(o.customer_id, lc.customer_id)                             as customer_id,
    case when o.customer_id is not null then 'linked order' when lc.customer_id is not null then 'chat → order' end as customer_match
from e
left join l  on cast(l.id as varchar) = cast(e.lead_id as varchar)
left join s sb on sb.id = cast(e."by" as varchar)
left join s so on so.id = cast(l.owner_id as varchar)
left join lo on lo.lead_id = cast(e.lead_id as varchar)
left join {{ ref('fct_orders') }} o on o.order_id = lo.order_id
left join lc on lc.lead_id = cast(e.lead_id as varchar)
