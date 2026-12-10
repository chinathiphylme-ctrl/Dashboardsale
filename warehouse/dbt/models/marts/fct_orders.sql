-- One row per order the dashboard counts as a sale (after cancel / return / cross-system duplicates).
-- Every value comes from the dashboard calculator (legacy_orders); no rule is re-implemented here.
-- source_channel (3 Dec 2026): the channel exactly as the source system gave it (GoSell "GoSell Channel"), kept next to the
-- dashboard's channel — GoSell orders show "ไม่ระบุช่องทาง" on the dashboard but the GoSell file does say Facebook / Shopee / CRM ...
with src as (
    select "Lead ID" as order_id, any_value(nullif(trim("GoSell Channel"), '')) as source_channel
    from {{ source('raw', 'dash_leads') }}
    where "GoSell Order ID" is not null
    group by 1
)
select o.order_id, o.dash_seq, o.order_date, o.ordered_at, o.purchased_at, o.customer_id, o.channel, src.source_channel,
       o.team, o.salesperson, o.source_system, o.payment_method, o.sales_ex_vat, o.sales_incl_vat, o.is_returning, o.province
from {{ ref('stg_dash__orders') }} o
left join src using (order_id)
