-- 508: why members cancel (lib/cancel-flow; Seb, 2026-12-25).
-- MVP's own cancel flow on Plan & Billing saves one row each time a member
-- cancels, keeps their plan, moves Pro to TRYBE MVP Plus, or undoes either,
-- with the reason they picked (optional) and their note. Read by the team
-- only: row level security is on with no policies, so only the server's
-- service key reads or writes it.
-- Safe to run twice.

create table if not exists public.plan_cancellations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null,
  billing_interval text,
  subscription_id text,
  status_at_start text,
  reason text,
  note text,
  outcome text not null,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists plan_cancellations_user_idx
  on public.plan_cancellations (user_id, created_at desc);

create index if not exists plan_cancellations_created_idx
  on public.plan_cancellations (created_at desc);

alter table public.plan_cancellations enable row level security;
