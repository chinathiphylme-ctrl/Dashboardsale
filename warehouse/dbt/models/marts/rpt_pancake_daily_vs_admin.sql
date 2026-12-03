-- Report only (never fails the build): Pancake orders per day in fct_orders vs orders the admins uploaded to the
-- admin site. Evidence for phase 2 (one order path).
with w as (
    select order_date as day, count(*) as wh_orders, sum(sales_incl_vat) as wh_sales
    from {{ ref('fct_orders') }} where order_id like 'PK-%' group by 1
), a as (
    select day, count(*) as admin_orders, sum(amount) as admin_amount,
           count(*) filter (where order_id in (select order_id from {{ ref('fct_orders') }})) as admin_in_wh
    from {{ ref('stg_admin__pancake_orders') }} group by 1
)
select coalesce(w.day, a.day) as day, coalesce(wh_orders, 0) as wh_orders, wh_sales,
       coalesce(admin_orders, 0) as admin_orders, admin_amount, coalesce(admin_in_wh, 0) as admin_in_wh
from w full outer join a on w.day = a.day
where coalesce(w.day, a.day) >= (select min(day) from {{ ref('stg_admin__pancake_orders') }})
order by 1
