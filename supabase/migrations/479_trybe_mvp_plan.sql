-- Migration 479: TRYBE MVP, the paid TRYBE plan (lib/trybe-plan).
--
-- Seb, 2026-11-30: "$24 for the tribe feature per month and $240 per year".
-- Not a tier: the account's tier stays a free one, so nothing outside TRYBE
-- opens. The plan lives in these columns, written by the Stripe webhook:
--   trybe_plan         'month' or 'year' while the plan is on, null when not;
--   trybe_plan_status  the Stripe subscription's status ('active', 'past_due',
--                      'canceled', ...), so a lapsed plan reads as lapsed.
-- The subscription itself sits in stripe_subscription_id like any plan's.
--
-- Safe to run twice.

alter table public.integrations add column if not exists trybe_plan text;
alter table public.integrations add column if not exists trybe_plan_status text;

create index if not exists integrations_trybe_plan_idx
  on public.integrations (trybe_plan)
  where trybe_plan is not null;
