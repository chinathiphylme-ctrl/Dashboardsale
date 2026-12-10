-- The team's MC return log (ตีคืน MC.xlsx, newest workbook; mycloud_pull.py). LOCAL ONLY: notes are free text
-- (phone numbers already masked as [เบอร์]). classification = CRM V3 owner-approved classifier (official/mc_returns.classify).
-- record_date is kept as typed: the ต.ค.69 sheet has day and month swapped in some rows, use sheet_month for the month.
select
    mc::varchar                                    as mc_no,
    sheet::varchar                                 as sheet,
    nullif(sheet_month, '')::varchar               as sheet_month,
    "row"::integer                                 as sheet_row,
    try_cast(record_date as date)                  as record_date,
    nullif(channel_page, '')::varchar              as channel_page,
    nullif(product, '')::varchar                   as product,
    nullif(promotion, '')::varchar                 as promotion,
    try_cast(amount_sheet as double)               as amount_sheet,
    nullif(payment, '')::varchar                   as payment,
    nullif(seller, '')::varchar                    as seller,
    nullif(note, '')::varchar                      as note,
    nullif(followup_state, '')::varchar            as followup_state,
    nullif(followup_note, '')::varchar             as followup_note,
    nullif(approver_note, '')::varchar             as approver_note,
    nullif(reshipped_flag, '')::varchar            as reshipped_flag,
    nullif(new_order_keyed_flag, '')::varchar      as new_order_keyed_flag,
    classification::varchar                        as classification,
    classification_reason::varchar                 as classification_reason,
    source_file::varchar                           as source_file
from {{ source('raw', 'mc_return_log') }}
