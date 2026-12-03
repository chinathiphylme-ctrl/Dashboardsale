select day::date as day, page_id::varchar as page_id, tag::varchar as tag, color::varchar as color, "count"::integer as tag_count
from {{ source('raw', 'admin_tag_daily') }}
