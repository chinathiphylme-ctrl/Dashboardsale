"""NY2027 olive gift-basket call list: tiers A/B/C/D/X read from the warehouse (phase 1 proof).

    warehouse/.venv/Scripts/python analysis/2026-12-ny-olive/tiers.py [--as-of 2026-12-02] [--list]

Same rules as private/campaign/scripts/build_list.mjs (owner campaign, 1 Dec 2026):
  olive = SKU HM-OL-01, orders before the as-of day, customers identified by phone
  score: +3 olive bought 3+ times (+2 if twice) · +1 last olive order was 1 bottle · +1 last olive order came through Telesales
  tier: X ever refused / returned (MC return page) · D last olive order < 21 days ago · A score>=3 · B 2 · C 1 · D 0
Prints counts only. --list writes the per-customer list WITH names/phones to private/analysis/ (never into git).
"""
import argparse
import pathlib

import duckdb

ROOT = pathlib.Path(__file__).resolve().parents[2]
DB = ROOT / 'private' / 'warehouse' / 'hylme.duckdb'
OLIVE = 'HM-OL-01'

SQL = """
with olive as (
    select o.customer_id, o.order_id, o.order_date, o.dash_seq, o.channel,
           sum(i.qty) filter (where upper(trim(i.sku)) = $olive) as olq
    from fct_orders o
    join dim_customers c using (customer_id)
    left join fct_order_items i using (order_id)
    where c.key_type = 'P' and o.order_date < $asof
    group by all
    having coalesce(sum(i.qty) filter (where upper(trim(i.sku)) = $olive), 0) > 0
), last as (   -- latest olive order; same day -> the first one in the dashboard list (as build_list.mjs does)
    select customer_id, arg_min(olq, [epoch(order_date) * -1, dash_seq]) as last_q,
           arg_min(channel, [epoch(order_date) * -1, dash_seq]) as last_ch,
           max(order_date) as last_date, count(*) as n_olive
    from olive group by 1
), refused as (
    select customer_id, count(*) as n_ref from fct_returns where customer_id is not null group by 1
)
select l.customer_id, l.n_olive, l.last_q, l.last_ch, l.last_date,
       date_diff('day', l.last_date, $asof::date) as rec,
       (case when n_olive >= 3 then 3 when n_olive = 2 then 2 else 0 end)
         + (case when last_q = 1 then 1 else 0 end)
         + (case when last_ch like '%Telesales%' then 1 else 0 end) as score,
       coalesce(r.n_ref, 0) as n_ref
from last l left join refused r using (customer_id)
"""


def tiers(con, as_of):
    q = f"""select *, case when n_ref > 0 then 'X' when rec < 21 then 'D' when score >= 3 then 'A'
                         when score >= 2 then 'B' when score >= 1 then 'C' else 'D' end as tier
            from ({SQL})"""
    return con.execute(q, {'asof': as_of, 'olive': OLIVE}).df()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--as-of', default='2026-12-02')
    ap.add_argument('--db', default=str(DB))
    ap.add_argument('--list', action='store_true')
    a = ap.parse_args()
    con = duckdb.connect(a.db, read_only=True)
    df = tiers(con, a.as_of)
    rnd = con.execute('select round from build_info').fetchone()[0]
    print(f'round {rnd} as of {a.as_of}:', ' '.join(f'{t}={int((df.tier == t).sum())}' for t in 'ABCDX'))
    if a.list:
        out = ROOT / 'private' / 'analysis' / f'ny2027_tiers_{a.as_of}.csv'
        out.parent.mkdir(parents=True, exist_ok=True)
        con.register('t', df)
        con.execute(f"copy (select t.*, p.name, p.phone, p.province from t left join customer_pii p using (customer_id) "
                    f"order by tier, score desc) to '{str(out).replace(chr(92), '/')}' (header)")
        print('list written to', out)


if __name__ == '__main__':
    main()
