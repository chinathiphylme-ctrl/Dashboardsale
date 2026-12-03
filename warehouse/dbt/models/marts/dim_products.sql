select i.sku,
       arg_max(i.product_name, o.order_date)  as product_name,
       arg_max(i.product_short, o.order_date) as product_short,
       min(o.order_date) as first_sold, max(o.order_date) as last_sold,
       sum(i.qty) as units
from {{ ref('fct_order_items') }} i
join {{ ref('fct_orders') }} o using (order_id)
where i.sku is not null
group by 1
