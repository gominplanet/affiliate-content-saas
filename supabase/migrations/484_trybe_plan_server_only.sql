-- ── 484: TRYBE MVP Plus can only be written by the server ─────────────────
-- Migration 479 added integrations.trybe_plan and trybe_plan_status, but the
-- billing guard (393, last redefined in 439) was never told about them. The
-- integrations row's policy lets a signed-in member write their own row, so a
-- free member could set trybe_plan = 'year' and trybe_plan_status = 'active'
-- from the browser and have TRYBE MVP Plus without paying. Every legitimate
-- write of these two columns is the Stripe webhook's, with the server key, so
-- for a signed-in session the trigger now keeps them as they were, and a new
-- row starts with no plan. Everything 439 pinned stays pinned.
--
-- The columns are added first if missing, so the function never names a
-- column that is not there. Safe to run twice.

alter table public.integrations add column if not exists trybe_plan text;
alter table public.integrations add column if not exists trybe_plan_status text;
alter table public.integrations add column if not exists subscribed_at timestamptz;
alter table public.integrations add column if not exists limits_cohort text;
alter table public.integrations add column if not exists legacy_creator_newsletter boolean not null default false;

create or replace function public.integrations_guard_billing()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    new.tier := 'trial';
    new.stripe_customer_id := null;
    new.stripe_subscription_id := null;
    new.subscription_status := null;
    new.subscription_period_start := null;
    new.subscription_period_end := null;
    new.limits_cohort := null;
    new.legacy_creator_newsletter := false;
    new.subscribed_at := null;
    new.trybe_plan := null;
    new.trybe_plan_status := null;
  else
    new.tier := old.tier;
    new.stripe_customer_id := old.stripe_customer_id;
    new.stripe_subscription_id := old.stripe_subscription_id;
    new.subscription_status := old.subscription_status;
    new.subscription_period_start := old.subscription_period_start;
    new.subscription_period_end := old.subscription_period_end;
    new.limits_cohort := old.limits_cohort;
    new.legacy_creator_newsletter := old.legacy_creator_newsletter;
    new.subscribed_at := old.subscribed_at;
    new.trybe_plan := old.trybe_plan;
    new.trybe_plan_status := old.trybe_plan_status;
  end if;
  return new;
end $$;

drop trigger if exists integrations_guard_billing on public.integrations;
create trigger integrations_guard_billing before insert or update on public.integrations
  for each row execute function public.integrations_guard_billing();

notify pgrst, 'reload schema';
