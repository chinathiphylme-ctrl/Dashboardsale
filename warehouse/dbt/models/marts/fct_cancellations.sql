select order_id, order_date, how, is_manual, team, salesperson, sales_incl_vat, customer_id
from {{ ref('stg_dash__cancelled') }}
