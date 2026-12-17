-- 497_retainers.sql
--
-- RETAINERS (lib/retainers; Seb, 2026-12-17: "a place where brands have
-- accepted to work with us with retainers, and the details or the spec of
-- what the retainer comprises, how many videos or how much money"). One row
-- per retainer a brand agreed with a member: videos a month, the pay as the
-- member typed it, the dates, the day videos are due, what is delivered, the
-- usage rights, how the brand pays, the contact and notes.
--
-- The member's own record: never shared with other members, never pooled,
-- never put in a message. Rows are read and written only through MVP's
-- server: row level security is on and no policy opens them. Safe to run
-- twice.

create table if not exists public.retainers (
  id               uuid          primary key default gen_random_uuid(),
  user_id          uuid          not null references auth.users(id) on delete cascade,
  brand_key        text          not null,
  brand_name       text          not null,
  trybe_brand_id   text,
  status           text          not null default 'active',
  videos_per_month integer,
  pay_amount       numeric(12,2),
  pay_currency     text          not null default 'USD',
  pay_per          text          not null default 'month',
  starts_on        date,
  ends_on          date,
  due_day          integer,
  deliverables     text,
  usage_rights     text,
  payment_terms    text,
  contact          text,
  notes            text,
  created_at       timestamptz   not null default now(),
  updated_at       timestamptz   not null default now()
);
create index if not exists retainers_user_idx on public.retainers (user_id, status);
alter table public.retainers enable row level security;
