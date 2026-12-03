select
    customer_id::varchar          as customer_id,
    key_type::varchar             as key_type,
    first_order_date::date        as first_order_date
from {{ source('raw', 'legacy_customers') }}
