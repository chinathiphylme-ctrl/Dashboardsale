-- Orders whose state changed between two consecutive weekly snapshots (history/orders_<YYYY>-W<ww>.parquet, saved by run.py).
-- change: counted → cancelled · counted → gone (taken out: return decision, merged duplicate, file removed)
--         new_counted (appeared, incl. late uploads for old dates) · sales_changed (order edit) · cancelled → counted
-- Use it after the mid-month reconciliation: which orders that were counted later stopped counting, and how much.
with h as (
    select snapshot_week, state, order_id, order_date, sales_incl_vat, channel, team
    from {{ source('raw', 'history_orders') }}
),
weeks as (
    select snapshot_week, lag(snapshot_week) over (order by snapshot_week) as prev_week
    from (select distinct snapshot_week from h)
),
pairs as (select snapshot_week, prev_week from weeks where prev_week is not null),
b as (select p.snapshot_week as pair_week, p.prev_week, h.* exclude (snapshot_week) from pairs p join h on h.snapshot_week = p.prev_week),
c as (select p.snapshot_week as pair_week, p.prev_week, h.* exclude (snapshot_week) from pairs p join h on h.snapshot_week = p.snapshot_week),
j as (
    select
        coalesce(c.prev_week, b.prev_week)          as prev_week,
        coalesce(c.pair_week, b.pair_week)          as snapshot_week,
        coalesce(c.order_id, b.order_id)            as order_id,
        coalesce(c.order_date, b.order_date)        as order_date,
        coalesce(b.channel, c.channel)              as channel,
        coalesce(b.team, c.team)                    as team,
        b.state as prev_state, c.state as new_state,
        b.sales_incl_vat as prev_sales, c.sales_incl_vat as new_sales
    from b full outer join c on c.pair_week = b.pair_week and c.order_id = b.order_id
)
select * from (
select *,
    case
        when prev_state = 'counted' and new_state = 'cancelled'                                        then 'counted → cancelled'
        when prev_state = 'counted' and new_state is null                                              then 'counted → gone'
        when prev_state is null and new_state = 'counted'                                              then 'new_counted'
        when prev_state = 'counted' and new_state = 'counted' and abs(prev_sales - new_sales) > 0.01    then 'sales_changed'
        when prev_state = 'cancelled' and new_state = 'counted'                                        then 'cancelled → counted'
    end as change,
    coalesce(case when new_state = 'counted' then new_sales end, 0)
      - coalesce(case when prev_state = 'counted' then prev_sales end, 0) as sales_delta
from j
) t
where change is not null
