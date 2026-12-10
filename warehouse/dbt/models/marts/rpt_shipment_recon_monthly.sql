-- กระทบยอดการจัดส่ง MyCloud รายเดือน: one row per month x pay type x state x money state.
-- month = the month the parcel left the warehouse; parcels not shipped yet (On hold / cancelled before shipping) use the
-- month they were created (month_basis tells which).
-- ส่งถึง = shipped and not in the return log (owner 8 Dec 2026); parcels_by_return_log = how many of them have no
-- MyCloud delivery and count as delivered only because the team has not logged them as returned.
-- customers = distinct dashboard customers (marketplace parcels have no phone -> not countable, see parcels_no_customer).
select
    coalesce(ship_month, created_month)                        as month,
    case when ship_month is null then 'created' else 'shipped' end as month_basis,
    pay_type,
    state,
    money_state,
    count(*)                                                    as parcels,
    count(distinct customer_id)                                 as customers,
    count(*) filter (where customer_id is null)                 as parcels_no_customer,
    round(sum(amount), 2)                                       as amount,
    count(*) filter (where delivery_basis = 'ไม่อยู่ในตีคืน')   as parcels_by_return_log,
    round(sum(amount) filter (where delivery_basis = 'ไม่อยู่ในตีคืน'), 2) as amount_by_return_log
from {{ ref('fct_shipments') }}
group by all
