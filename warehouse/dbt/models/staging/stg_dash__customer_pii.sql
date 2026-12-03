select
    customer_id::varchar   as customer_id,
    name::varchar          as name,
    phone::varchar         as phone,
    address::varchar       as address,
    province::varchar      as province
from {{ source('raw', 'legacy_customer_pii') }}
