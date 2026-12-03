select
    order_id::varchar        as order_id,
    line_no::integer         as line_no,
    sku::varchar             as sku,
    product_name::varchar    as product_name,
    product_short::varchar   as product_short,
    promo::varchar           as promo,
    qty::double              as qty,
    unit_price::double       as unit_price,
    discount::double         as discount,
    value_ex_vat::double     as value_ex_vat,
    line_incl_vat::double    as line_incl_vat,
    line_gross::double       as line_gross
from {{ source('raw', 'legacy_order_items') }}
