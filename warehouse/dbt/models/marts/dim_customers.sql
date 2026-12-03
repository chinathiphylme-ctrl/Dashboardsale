with o as (
    select customer_id,
           max(order_date)        as last_order_date,
           count(*)               as orders,
           sum(sales_incl_vat)    as sales_incl_vat,
           arg_max(province, order_date) filter (where province is not null) as province
    from {{ ref('fct_orders') }}
    where customer_id is not null
    group by 1
)
select c.customer_id, c.key_type, c.first_order_date, o.last_order_date,
       coalesce(o.orders, 0) as orders, coalesce(o.sales_incl_vat, 0) as sales_incl_vat, o.province
from {{ ref('stg_dash__customers') }} c
left join o using (customer_id)
