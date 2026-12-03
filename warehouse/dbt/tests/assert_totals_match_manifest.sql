-- All-time orders / sales equal the dashboard all-teams totals recorded by the export.
with w as (select count(*) as orders, sum(sales_incl_vat) as sales from {{ ref('fct_orders') }})
select m.all_orders, w.orders, m.all_sales, w.sales
from {{ source('raw', 'dash_manifest') }} m, w
where m.all_orders <> w.orders or abs(m.all_sales - w.sales) > 0.01
