-- One row per order the dashboard counts as a sale (after cancel / return / cross-system duplicates).
-- Every value comes from the dashboard calculator (legacy_orders); no rule is re-implemented here.
select order_id, dash_seq, order_date, ordered_at, purchased_at, customer_id, channel, team, salesperson, source_system,
       payment_method, sales_ex_vat, sales_incl_vat, is_returning, province
from {{ ref('stg_dash__orders') }}
