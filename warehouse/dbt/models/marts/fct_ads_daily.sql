-- MKT cost per Facebook page per day, exactly as the dashboard holds it (pub.ads). inq = chats started.
select cast("date" as date) as day, page, cost, inq
from {{ source('raw', 'dash_ads') }}
where "date" is not null
