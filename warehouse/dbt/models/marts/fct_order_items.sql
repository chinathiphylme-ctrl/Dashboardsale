select order_id, line_no, sku, product_name, product_short, promo, qty, unit_price, discount,
       value_ex_vat, line_incl_vat, line_gross
from {{ ref('stg_dash__order_items') }}
