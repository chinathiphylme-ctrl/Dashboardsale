-- The ONLY table with name / phone / address. Never upload it (phase 5 uploads everything else).
select customer_id, name, phone, address, province from {{ ref('stg_dash__customer_pii') }}
