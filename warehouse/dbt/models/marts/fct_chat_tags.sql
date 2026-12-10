-- Admin site: the first day each chat got each tag (conv_tag_seen). baseline = tag already there when tracking started.
select conversation_id, tag, cast(first_day as date) as first_day, baseline
from {{ source('raw', 'admin_conv_tag_seen') }}
where conversation_id is not null
