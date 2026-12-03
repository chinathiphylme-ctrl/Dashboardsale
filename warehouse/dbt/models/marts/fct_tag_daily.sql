select day, page_id, tag, color, tag_count from {{ ref('stg_admin__tag_daily') }}
