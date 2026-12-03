select
    day::date                               as day,
    conversation_id::varchar                as conversation_id,
    page_id::varchar                        as page_id,
    try_cast(first_at as timestamptz)       as first_at,
    try_cast(last_at as timestamptz)        as last_at,
    msg_count::integer                      as msg_count,
    first_kind::varchar                     as first_kind,
    has_phone::boolean                      as has_phone,
    tags,
    topics
from {{ source('raw', 'admin_conversations') }}
