select return_row, mc_no, return_date, order_date, customer_id, status, reason, amount, page, product, qty
from {{ ref('stg_dash__returns') }}
