-- ── 483: one TRYBE MVP Plus free trial per creator ─────────────────────────
-- Seb, 2026-12-03: "build the trial like you explained it". The monthly
-- TRYBE MVP Plus plan starts with 3 days free, card at signup, charged on
-- day 4 unless cancelled (lib/trybe-plan TRYBE_TRIAL). One trial per creator:
-- every trial started is written here with the card and email it started on,
-- and a signup matching an earlier one is charged on the day it joins
-- (app/api/stripe/webhook trybeTrialAtSignup). Server only. Safe to run twice.

create table if not exists public.trybe_plan_trials (
  user_id uuid primary key,
  email_norm text,
  card_fingerprint text,
  stripe_customer_id text,
  stripe_subscription_id text,
  -- false when the trial was refused at signup and the month charged at once
  trial boolean not null default true,
  reason text,
  started_at timestamptz not null default now()
);
create index if not exists trybe_plan_trials_email_idx on public.trybe_plan_trials (email_norm);
create index if not exists trybe_plan_trials_card_idx on public.trybe_plan_trials (card_fingerprint);
alter table public.trybe_plan_trials enable row level security;
revoke all on public.trybe_plan_trials from anon, authenticated;

notify pgrst, 'reload schema';
