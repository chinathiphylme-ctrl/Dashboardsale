"""Weekly CRM numbers from the warehouse (Mon–Sun weeks). Usage: python week.py [YYYY-MM-DD week start]
Counts only — no customer data is printed."""
import sys, duckdb
sys.stdout.reconfigure(encoding='utf-8')
WS = sys.argv[1] if len(sys.argv) > 1 else '2026-11-30'
con = duckdb.connect(r'private/warehouse/hylme.duckdb', read_only=True)
q = lambda s: con.sql(s.replace('{WS}', WS)).df().to_string(index=False)
print('round', con.sql('select round, built_at from build_info').fetchone())
print('\n== orders by week (this + 3 previous), same weekdays so far ==')
print(q("""
with d as (select max(order_date) mx from fct_orders),
w as (select unnest(range(0, 4)) k)
select date '{WS}' - 7*k::int as week_start,
       count(o.order_id) orders, round(sum(o.sales_incl_vat)) sales,
       count(*) filter (where o.is_returning) returning_orders,
       round(sum(o.sales_incl_vat) filter (where o.is_returning)) returning_sales
from w cross join d
left join fct_orders o on o.order_date >= date '{WS}' - 7*k::int
     and o.order_date <= d.mx - 7*k::int
group by 1 order by 1"""))
print('\n== this week by team / channel ==')
print(q("""select team, channel, count(*) orders, round(sum(sales_incl_vat)) sales,
       count(*) filter (where is_returning) ret from fct_orders where order_date >= date '{WS}'
       group by all order by sales desc"""))
print('\n== this week by day ==')
print(q("""select order_date, count(*) orders, round(sum(sales_incl_vat)) sales from fct_orders
       where order_date >= date '{WS}' group by 1 order by 1"""))
print('\n== this week product mix (lines) ==')
print(q("""select coalesce(product_short, product_name) product, sum(qty) qty, round(sum(line_incl_vat)) sales
       from fct_order_items i join fct_orders o using(order_id) where o.order_date >= date '{WS}'
       group by 1 order by sales desc limit 15"""))
print('\n== cancellations / returns this week ==')
print(q("""select count(*) cancelled, round(sum(sales_incl_vat)) cancelled_value from fct_cancellations where order_date >= date '{WS}'"""))
print(q("""select status, count(*) n from fct_returns where return_date >= date '{WS}' group by 1 order by 2 desc"""))
print(q("""select reason, count(*) n from fct_returns where return_date >= date '{WS}' group by 1 order by 2 desc limit 10"""))
print('\n== chats (admin site) this week ==')
print(q("""select count(*) conversations from fct_conversations where day >= date '{WS}'"""))
print(q("""select tag, sum(n) n from fct_tag_daily where day >= date '{WS}' group by 1 order by 2 desc limit 20"""))
