-- One row per MyCloud parcel (MC number) with ONE state: shipped? delivered? returned? money in? (owner 8 Dec 2026)
-- Sources: MyCloud exports (stg_mycloud__orders) + the team's return log (stg_mycloud__returns, latest row per MC).
-- MyCloud alone cannot see a return: a returned parcel still says "Shipped" there, so the return log decides first.
--
-- Delivered = shipped and NOT in the return log (owner 8 Dec 2026: MyCloud "Shipped" is not reliable — EMS/DHL parcels
-- stay Shipped long after delivery — so the return log is the only signal). delivery_basis keeps which evidence it was:
--   'MyCloud' = MyCloud / marketplace says delivered · 'ไม่อยู่ในตีคืน' = shipped, no delivery scan, not in the return log
-- The team logs returns some days late (summaries mid-month), so the newest ship weeks can still move to ตีคืน.
-- money_state (no courier COD remittance file yet):
--   โอน / Marketplace (paid before shipping) -> ได้เงินแล้ว, unless the return log says the customer cancelled;
--   a Marketplace parcel that came back and was not re-sent -> ไม่ได้เงิน (the platform refunds the buyer)
--   COD: delivered (either basis) -> ได้เงินแล้ว · returned -> ไม่ได้เงิน (a re-sent parcel is its own MC)
--   cancelled / not shipped yet -> ไม่นับ
-- No customer data: order numbers, status, dates, amounts; customer_id only through the dashboard order (fct_orders).
with o as (
    select * from {{ ref('stg_mycloud__orders') }}
),
r as (
    select *, count(*) over (partition by mc_no) as return_rows,
           row_number() over (partition by mc_no order by sheet_month desc nulls last, sheet_row desc) as rn
    from {{ ref('stg_mycloud__returns') }}
),
dash as (
    select order_id, customer_id, sales_incl_vat from {{ ref('fct_orders') }}
),
base as (
    select
        o.*,
        r.classification                                         as return_class,
        r.sheet_month                                            as return_sheet_month,
        r.followup_state                                         as return_followup_state,
        coalesce(r.return_rows, 0)                               as return_rows,
        coalesce(d1.order_id, d2.order_id)                       as dash_order_id,
        coalesce(d1.customer_id, d2.customer_id)                 as customer_id,
        coalesce(d1.sales_incl_vat, d2.sales_incl_vat)           as dash_sales_incl_vat,
        case when o.delivery_mode ilike 'shopee%' or o.delivery_mode ilike 'lazada%' or o.delivery_mode ilike 'tiktok%'
                  or o.sale_channel ilike '%shopee%' or o.sale_channel ilike '%lazada%' or o.sale_channel ilike '%tiktok%'
             then 'Marketplace'
             when o.is_cod then 'COD'
             else 'โอน' end                                      as pay_type,
        coalesce(o.shipped_at, o.shipping_at)                    as left_warehouse_at,
        o.order_status ilike 'cancel%'                           as is_cancelled,
        (o.order_status = 'Delivered' or o.shipment_status = 'COMPLETE'
         or upper(coalesce(o.mkp_status, '')) in ('COMPLETED', 'DELIVERED'))      as mycloud_delivered
    from o
    left join r on r.mc_no = o.mc_no and r.rn = 1
    left join dash d1 on d1.order_id = o.shop_order_no
    left join dash d2 on d2.order_id = 'MC-' || o.channel_order_no and d1.order_id is null
),
st as (
    select *,
        case
            when is_cancelled                                                         then 'ยกเลิก'
            when left_warehouse_at is null                                            then 'ยังไม่ส่ง'
            when return_class = 'CANCELLED'                                           then 'ตีคืน-ลูกค้ายกเลิก'
            when return_class in ('RESHIP', 'RETURNED_BUT_RESALE_CONTINUES', 'DAMAGED_REPLACEMENT') then 'ตีคืน-ส่งใหม่'
            when return_class = 'DUPLICATE_SHIPMENT'                                  then 'ตีคืน-ส่งซ้ำ'
            when return_class = 'DELIVERED_PAID_NO_ADJUSTMENT'                        then 'ส่งถึง'
            when return_class is not null                                             then 'ตีคืน-รอติดตาม'
            else 'ส่งถึง'
        end as state
    from base
)
select
    mc_no, shop_order_no, channel_order_no, dash_order_id, customer_id,
    sale_channel, pay_type, carrier, delivery_mode, is_cod,
    order_status as mycloud_status, shipment_status, mkp_status,
    created_at, cast(created_at as date) as created_date, strftime(created_at, '%Y-%m') as created_month,
    left_warehouse_at, cast(left_warehouse_at as date) as ship_date, strftime(left_warehouse_at, '%Y-%m') as ship_month,
    delivered_at,
    qty, amount, dash_sales_incl_vat, is_preorder, preorder_item,
    return_class, return_sheet_month, return_followup_state, return_rows,
    state,
    case when state = 'ส่งถึง' then case when mycloud_delivered or return_class = 'DELIVERED_PAID_NO_ADJUSTMENT'
                                         then 'MyCloud' else 'ไม่อยู่ในตีคืน' end end            as delivery_basis,
    case
        when state in ('ยกเลิก', 'ยังไม่ส่ง')                                     then 'ไม่นับ'
        when pay_type <> 'COD' and state = 'ตีคืน-ลูกค้ายกเลิก'                  then 'ไม่ได้เงิน'
        when pay_type = 'Marketplace' and state = 'ตีคืน-รอติดตาม'               then 'ไม่ได้เงิน'   -- platform refunds a return
        when pay_type <> 'COD'                                                    then 'ได้เงินแล้ว'
        when state = 'ส่งถึง'                                                     then 'ได้เงินแล้ว'
        else 'ไม่ได้เงิน'
    end as money_state,
    date_diff('day', cast(left_warehouse_at as date), current_date)                                     as days_since_ship,
    source_file
from st
