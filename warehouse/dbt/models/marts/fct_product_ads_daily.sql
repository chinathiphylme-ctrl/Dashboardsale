-- MKT cost per product row per day (pub.productAds) — rows like การรับรู้ / โปรคละ have no SKU.
-- page = 'ทุกเพจ' for the brand-level rows; per-page rows (pub.productAdsPage, CSV imports only) have the page name.
select cast("date" as date) as day, 'ทุกเพจ' as page, product, cost
from {{ source('raw', 'dash_product_ads') }}
where "date" is not null
union all
select cast("date" as date), page, product, cost
from {{ source('raw', 'dash_product_ads_page') }}
where "date" is not null
