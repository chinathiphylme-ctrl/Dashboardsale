select
    'PK-' || order_id::varchar              as order_id,          -- dashboard id of the Pancake order
    order_id::varchar                       as pancake_order_id,
    conversation_id::varchar                as conversation_id,
    page_id::varchar                        as page_id,
    day::date                               as day,
    try_cast(updated_at as timestamptz)     as updated_at
from {{ source('raw', 'admin_order_chats') }}
