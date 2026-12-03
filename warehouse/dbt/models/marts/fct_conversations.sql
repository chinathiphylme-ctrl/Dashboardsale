select day, conversation_id, page_id, first_at, last_at, msg_count, first_kind, has_phone, tags, topics
from {{ ref('stg_admin__conversations') }}
