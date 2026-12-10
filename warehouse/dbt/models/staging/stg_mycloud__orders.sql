-- MyCloud parcels (mycloud_pull.py): one row per MC number, newest export wins. No customer data in the source.
-- MyCloud times are Bangkok time (+07:00): the first 19 characters are the local time.
select
    mc_no::varchar                                                            as mc_no,
    nullif(shop_order_no, '')::varchar                                        as shop_order_no,
    nullif(channel_order_no, '')::varchar                                     as channel_order_no,
    nullif(sale_channel, '')::varchar                                         as sale_channel,
    nullif(order_status, '')::varchar                                         as order_status,
    nullif(mkp_status, '')::varchar                                           as mkp_status,
    nullif(shipment_status, '')::varchar                                      as shipment_status,
    nullif(delivery_mode, '')::varchar                                        as delivery_mode,
    coalesce(is_cod, false)::boolean                                          as is_cod,
    nullif(carrier, '')::varchar                                              as carrier,
    try_cast(qty as double)                                                   as qty,
    try_cast(amount as double)                                                as amount,
    try_cast(substr(nullif(created_at, ''), 1, 19) as timestamp)              as created_at,
    try_cast(substr(nullif(fulfilled_at, ''), 1, 19) as timestamp)            as fulfilled_at,
    try_cast(substr(nullif(shipping_at, ''), 1, 19) as timestamp)             as shipping_at,
    try_cast(substr(nullif(shipped_at, ''), 1, 19) as timestamp)              as shipped_at,
    try_cast(substr(nullif(delivered_at, ''), 1, 19) as timestamp)            as delivered_at,
    nullif(tag_source, '')::varchar                                           as tag_source,
    coalesce(is_preorder, false)::boolean                                     as is_preorder,
    nullif(preorder_item, '')::varchar                                        as preorder_item,
    source_file::varchar                                                      as source_file
from {{ source('raw', 'mycloud_orders') }}
