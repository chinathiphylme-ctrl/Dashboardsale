select
    order_id::varchar                       as order_id,
    dash_seq::integer                       as dash_seq,
    order_date::date                        as order_date,
    try_cast(created_at as timestamp)       as ordered_at,
    try_cast(purchase_at as timestamp)      as purchased_at,
    customer_id::varchar                    as customer_id,
    channel::varchar                        as channel,
    team::varchar                           as team,
    salesperson::varchar                    as salesperson,
    source_system::varchar                  as source_system,
    payment_method::varchar                 as payment_method,
    sales_ex_vat::double                    as sales_ex_vat,
    sales_incl_vat::double                  as sales_incl_vat,
    is_returning::boolean                   as is_returning,
    province::varchar                       as province
from {{ source('raw', 'legacy_orders') }}
