select
    'PK-' || order_id::varchar              as order_id,
    order_id::varchar                       as pancake_order_id,
    day::date                               as day,
    try_cast(confirmed_at as timestamptz)   as confirmed_at,
    admin::varchar                          as admin,
    source::varchar                         as source,
    page_id::varchar                        as page_id,
    amount::double                          as amount,
    discount::double                        as discount,
    cod::boolean                            as is_cod,
    status::varchar                         as status
from {{ source('raw', 'admin_pancake_orders') }}
