-- 496_brand_deals.sql
--
-- YOUR OWN AD SET, AND A MONTHLY RETAINER (lib/brand-deals; Seb,
-- 2026-12-17). Beside the attribution question, Sales tracking drafts two
-- more asks the member sends themselves: whether the brand runs creator ads
-- in ABO or CBO and could give them their own ad set, and whether it offers a
-- monthly retainer for a set number of videos a month (never an amount).
-- The asks use attribution_requests (kind 'ad_set' or 'retainer'); this
-- table keeps the brand's answers, never overwritten: a newer one marks the
-- older one superseded.
--
-- Ad set answers are shared with other members as facts about the brand
-- (campaign type, own ad set, the number of videos), only when the member
-- left sharing on. Retainer answers are never shared (shared stays false).
--
-- Rows are read and written only through MVP's server: row level security is
-- on and no policy opens them. Safe to run twice.

create table if not exists public.brand_deal_answers (
  id               uuid        primary key default gen_random_uuid(),
  user_id          uuid        not null references auth.users(id) on delete cascade,
  brand_key        text        not null,
  brand_name       text        not null,
  kind             text        not null,
  campaign         text        not null default 'unknown',
  own_ad_set       text        not null default 'unknown',
  videos_min       integer,
  videos_max       integer,
  retainer         text        not null default 'unknown',
  videos_per_month integer,
  quote            text,
  channel          text,
  answered_at      timestamptz not null default now(),
  superseded_by    uuid,
  shared           boolean     not null default false,
  created_at       timestamptz not null default now()
);
create index if not exists brand_deal_answers_user_idx on public.brand_deal_answers (user_id, brand_key);
create index if not exists brand_deal_answers_brand_idx on public.brand_deal_answers (brand_key);

alter table public.brand_deal_answers enable row level security;
