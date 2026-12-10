-- Every time the team reached out to a customer, from every system, in one table (owner 3 Dec 2026: "เอาเข้าแล้วรวม"):
--   crm_call (CRM V3 calls) · crm_message (CRM V3 messages marked sent) · admin_followup (admin-site follow-up rounds)
-- customer_id links them to orders; null = could not be matched to a dashboard customer.
select call_id as event_id, 'crm_call' as source, called_at as event_at, day, week, staff, customer_id,
       'call' as kind, outcome, won_amount as amount
from {{ ref('fct_crm_calls') }}
union all
select message_id, 'crm_message', sent_at, day, week, staff, customer_id, coalesce(template, 'message'), outcome, null
from {{ ref('fct_crm_messages') }}
where outcome = 'sent'
union all
select event_id, 'admin_followup', event_at, day, cast(date_trunc('week', day) as date), staff, customer_id,
       kind || coalesce(' ' || round_no, ''), result, null
from {{ ref('fct_followups') }}
where kind in ('round', 'order', 'status')
