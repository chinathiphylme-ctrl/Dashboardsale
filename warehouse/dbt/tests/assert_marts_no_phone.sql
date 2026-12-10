-- No phone numbers outside customer_pii (marts must be safe to upload in phase 5).
-- depends_on: {{ ref('fct_orders') }}
-- depends_on: {{ ref('fct_order_items') }}
-- depends_on: {{ ref('dim_customers') }}
-- depends_on: {{ ref('fct_cancellations') }}
-- depends_on: {{ ref('fct_returns') }}
-- depends_on: {{ ref('dim_products') }}
-- depends_on: {{ ref('fct_conversations') }}
-- depends_on: {{ ref('fct_tag_daily') }}
-- depends_on: {{ ref('bridge_order_chat') }}
-- depends_on: {{ ref('fct_crm_calls') }}
-- depends_on: {{ ref('fct_crm_answers') }}
-- depends_on: {{ ref('fct_crm_messages') }}
-- depends_on: {{ ref('fct_ads_daily') }}
-- depends_on: {{ ref('fct_product_ads_daily') }}
-- depends_on: {{ ref('rpt_daily_kpis') }}
-- depends_on: {{ ref('fct_followups') }}
-- depends_on: {{ ref('fct_contact_events') }}
-- depends_on: {{ ref('fct_chat_tags') }}
-- depends_on: {{ ref('rpt_order_changes_weekly') }}
-- depends_on: {{ ref('fct_shipments') }}
-- depends_on: {{ ref('rpt_shipment_recon_monthly') }}
{% set marts = ['fct_orders', 'fct_order_items', 'dim_customers', 'fct_cancellations', 'fct_returns', 'dim_products',
                'fct_conversations', 'fct_tag_daily', 'bridge_order_chat', 'fct_crm_calls', 'fct_crm_answers',
                'fct_crm_messages', 'fct_ads_daily', 'fct_product_ads_daily', 'rpt_daily_kpis', 'fct_followups',
                'fct_contact_events', 'fct_chat_tags', 'rpt_order_changes_weekly', 'fct_shipments',
                'rpt_shipment_recon_monthly'] %}
{% set parts = [] %}
{% if execute %}
  {% for m in marts %}
    {% for c in adapter.get_columns_in_relation(ref(m)) %}
      {% if c.name[-3:] != '_id' and ('CHAR' in c.data_type | upper or 'TEXT' in c.data_type | upper or '[]' in c.data_type) %}
        {% do parts.append("select '" ~ m ~ "' as model, '" ~ c.name ~ "' as col, count(*) as hits from " ~ ref(m) ~
             " where regexp_matches(cast(\"" ~ c.name ~ "\" as varchar), '(^|[^0-9])0[689][0-9]{8}([^0-9]|$)')") %}
      {% endif %}
    {% endfor %}
  {% endfor %}
{% endif %}
select * from (
  {{ parts | join('\n  union all\n  ') if parts else "select null as model, null as col, 0 as hits" }}
) t where hits > 0
