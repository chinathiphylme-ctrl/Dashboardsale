select
    return_row::integer                  as return_row,
    mc_no::varchar                       as mc_no,
    try_cast(return_date as date)        as return_date,
    try_cast(order_date as date)         as order_date,
    customer_id::varchar                 as customer_id,
    status::varchar                      as status,
    reason::varchar                      as reason,
    amount::double                       as amount,
    page::varchar                        as page,
    product::varchar                     as product,
    qty::double                          as qty
from {{ source('raw', 'legacy_returns') }}
