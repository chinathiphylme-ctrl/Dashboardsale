-- One row per day: sales, customers, ad cost and CRM work side by side (the scorecards / time series in Looker)
with days as (
    select unnest(range(date '2025-11-01', current_date + 1, interval 1 day))::date as day
),
o as (
    select order_date as day, count(*) as orders, sum(sales_incl_vat) as sales,
           count(*) filter (where is_returning) as returning_orders,
           sum(sales_incl_vat) filter (where is_returning) as returning_sales
    from {{ ref('fct_orders') }} group by 1
),
nc as (
    select first_order_date as day, count(*) as new_customers from {{ ref('dim_customers') }} group by 1
),
ad as (
    select day, sum(cost) as ads_cost, sum(inq) as ads_chats from {{ ref('fct_ads_daily') }} group by 1
),
c as (
    select day, count(*) as calls, count(*) filter (where talked) as calls_talked,
           count(*) filter (where outcome = 'won') as calls_won, sum(won_amount) as calls_won_amount
    from {{ ref('fct_crm_calls') }} group by 1
),
m as (
    select day, count(*) filter (where outcome = 'sent') as crm_messages from {{ ref('fct_crm_messages') }} group by 1
)
select
    d.day,
    cast(date_trunc('week', d.day) as date)  as week,
    strftime(d.day, '%Y-%m')                 as month,
    coalesce(o.orders, 0)                    as orders,
    coalesce(o.sales, 0)                     as sales,
    coalesce(o.returning_orders, 0)          as returning_orders,
    coalesce(o.returning_sales, 0)           as returning_sales,
    coalesce(nc.new_customers, 0)            as new_customers,
    coalesce(ad.ads_cost, 0)                 as ads_cost,
    coalesce(ad.ads_chats, 0)                as ads_chats,
    coalesce(c.calls, 0)                     as calls,
    coalesce(c.calls_talked, 0)              as calls_talked,
    coalesce(c.calls_won, 0)                 as calls_won,
    coalesce(c.calls_won_amount, 0)          as calls_won_amount,
    coalesce(m.crm_messages, 0)              as crm_messages
from days d
left join o  using (day)
left join nc using (day)
left join ad using (day)
left join c  using (day)
left join m  using (day)
where d.day <= (select max(order_date) from {{ ref('fct_orders') }})
