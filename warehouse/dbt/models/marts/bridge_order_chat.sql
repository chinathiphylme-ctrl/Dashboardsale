select c.order_id, c.pancake_order_id, c.conversation_id, c.page_id, c.day, c.updated_at,
       p.confirmed_at,
       o.order_id is not null as in_fct_orders
from {{ ref('stg_admin__order_chats') }} c
left join {{ ref('stg_admin__pancake_orders') }} p using (order_id)
left join {{ ref('fct_orders') }} o using (order_id)
