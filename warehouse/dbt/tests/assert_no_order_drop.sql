-- A half-broken export (fake DOM) shows up as missing orders: fail if > 1% fewer orders than the last good build.
select count(*) as orders, {{ var('prev_orders') }} as prev_orders
from {{ ref('fct_orders') }}
having count(*) < {{ var('prev_orders') }} * 0.99
