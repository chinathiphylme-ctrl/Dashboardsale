-- campaign page (16 Dec 2026): every save = a new row, the newest one is served; older rows are the history
-- staff = everyone with a login sees it · admin = never sent to the staff password
CREATE TABLE IF NOT EXISTS hylme_dash.campaign_docs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  staff jsonb NOT NULL,
  admin jsonb NOT NULL DEFAULT '{}'::jsonb,
  by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hylme_dash.campaign_docs ENABLE ROW LEVEL SECURITY;