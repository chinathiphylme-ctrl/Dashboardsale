-- Orders / sales per month in fct_orders must equal what the dashboard shows (DATA.months), sales within 0.01 baht.
with w as (
    select strftime(order_date, '%Y-%m') as month, count(*) as orders, sum(sales_incl_vat) as sales
    from {{ ref('fct_orders') }} group by 1
)
select m.month, m.orders as dash_orders, coalesce(w.orders, 0) as wh_orders, m.sales as dash_sales, w.sales as wh_sales
from {{ ref('stg_dash__monthly') }} m
left join w using (month)
where m.orders <> coalesce(w.orders, 0) or abs(m.sales - coalesce(w.sales, 0)) > 0.01
