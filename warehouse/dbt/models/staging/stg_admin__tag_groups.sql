-- tag groups as the admin site stores them (empty on 2 Dec 2026)
select * from {{ source('raw', 'admin_tag_groups') }}
