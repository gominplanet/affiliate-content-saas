-- RECONNECT WITH BRANDS, SENT BY SCOUT WITH THE PAGE CLOSED (SCOUT 1.68.0,
-- app/api/cc/reconnect/runner): who sends a run (the page or SCOUT), the hash
-- of SCOUT's key for that run (the key itself is never kept), when SCOUT last
-- checked in, and why a run paused itself. Safe to run twice.
alter table public.reconnect_runs add column if not exists runner text not null default 'page';
alter table public.reconnect_runs add column if not exists runner_key_hash text;
alter table public.reconnect_runs add column if not exists runner_seen_at timestamptz;
alter table public.reconnect_runs add column if not exists paused_reason text;
create unique index if not exists reconnect_runs_runner_key on public.reconnect_runs (runner_key_hash) where runner_key_hash is not null;
notify pgrst, 'reload schema';
