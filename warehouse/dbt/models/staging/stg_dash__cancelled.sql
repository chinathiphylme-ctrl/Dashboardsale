select
    order_id::varchar         as order_id,
    order_date::date          as order_date,
    how::varchar              as how,
    manual::boolean           as is_manual,
    team::varchar             as team,
    salesperson::varchar      as salesperson,
    sales_incl_vat::double    as sales_incl_vat,
    customer_id::varchar      as customer_id
from {{ source('raw', 'legacy_cancelled') }}
