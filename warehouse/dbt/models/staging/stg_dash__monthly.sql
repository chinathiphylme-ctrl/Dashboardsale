select month::varchar as month, orders::integer as orders, sales::double as sales
from {{ source('raw', 'legacy_monthly') }}
