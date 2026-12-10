-- RECONNECT WITH BRANDS (lib/reconnect; Seb, 2026-12-10): one message to each
-- Creator Connections brand a member chooses (every brand on their accepted
-- campaigns, the brands they have talked with, or the ones never messaged),
-- sent by SCOUT in their own Amazon session during a night window, at most
-- 500 a day. A run holds the member's message versions and pace; a target is
-- one brand and what happened to it; the skip list is "don't contact".
-- Safe to run twice.

create table if not exists public.reconnect_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  audience text not null,
  versions jsonb not null default '[]'::jsonb,
  per_day int not null default 500,
  window_hours int not null default 6,
  start_hour int not null default 23,
  time_zone text not null default 'America/New_York',
  skip_days int not null default 90,
  status text not null default 'running',
  total int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reconnect_runs drop constraint if exists reconnect_runs_status_check;
alter table public.reconnect_runs add constraint reconnect_runs_status_check check (status in ('running', 'paused', 'done', 'stopped'));
alter table public.reconnect_runs drop constraint if exists reconnect_runs_per_day_check;
alter table public.reconnect_runs add constraint reconnect_runs_per_day_check check (per_day between 1 and 500);
create index if not exists reconnect_runs_user_idx on public.reconnect_runs (user_id, created_at desc);
alter table public.reconnect_runs enable row level security;

create table if not exists public.reconnect_targets (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.reconnect_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_key text not null,
  brand_name text not null,
  asin text not null,
  cc_campaign_id text,
  product text,
  rank int not null default 0,
  state text not null default 'queued',
  reason text,
  tries int not null default 0,
  leased_at timestamptz,
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.reconnect_targets drop constraint if exists reconnect_targets_state_check;
alter table public.reconnect_targets add constraint reconnect_targets_state_check check (state in ('queued', 'sending', 'sent', 'failed', 'skipped'));
create unique index if not exists reconnect_targets_one on public.reconnect_targets (run_id, brand_key);
create index if not exists reconnect_targets_next on public.reconnect_targets (run_id, state, rank);
create index if not exists reconnect_targets_sent on public.reconnect_targets (user_id, sent_at desc) where sent_at is not null;
alter table public.reconnect_targets enable row level security;

create table if not exists public.reconnect_skip (
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_key text not null,
  brand_name text,
  created_at timestamptz not null default now(),
  primary key (user_id, brand_key)
);
alter table public.reconnect_skip enable row level security;

notify pgrst, 'reload schema';
