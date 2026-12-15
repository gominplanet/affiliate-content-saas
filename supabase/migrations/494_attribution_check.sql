-- 494_attribution_check.sql
--
-- ATTRIBUTION CHECK (lib/attribution-check; Seb, 2026-12-15): MVP drafts a
-- short question asking each brand how its program counts the member's sales
-- (Trybe attribution or platform attribution, and which window), the member
-- sends it, and MVP keeps the answer with its date and the brand's own words.
--
-- brand_programs        one row per brand program, shared by every member:
--                       its pay basis and listing, read from Trybe.
-- attribution_answers   each answer a member recorded, never overwritten: a
--                       newer one marks the older one superseded. Shared
--                       with other members only as facts about the brand
--                       (model, window, stores, date), and only when the
--                       member left sharing on.
-- attribution_requests  each question the member sent (MVP never sends), its
--                       follow-ups and whether it was answered.
-- attribution_settings  the member's sharing choice (on by default).
--
-- Rows are read and written only through MVP's server: row level security is
-- on and no policy opens them. Safe to run twice.

create table if not exists public.brand_programs (
  id            uuid        primary key default gen_random_uuid(),
  brand_key     text        not null,
  program_key   text        not null,
  brand_id      text,
  brand_name    text        not null,
  name          text,
  pay_basis     text        not null default 'unknown',
  rates_raw     text,
  rates         jsonb       not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (brand_key, program_key)
);

create table if not exists public.attribution_answers (
  id                  uuid        primary key default gen_random_uuid(),
  brand_program_id    uuid        not null references public.brand_programs(id) on delete cascade,
  user_id             uuid        not null references auth.users(id) on delete cascade,
  attribution_model   text        not null,
  pay_basis           text,
  platform_window_raw text,
  click_days          integer,
  view_days           integer,
  engaged_view        boolean,
  channels            text[]      not null default '{}',
  stores              jsonb       not null default '[]'::jsonb,
  quote               text,
  answered_by_role    text,
  channel             text,
  answered_at         timestamptz not null default now(),
  superseded_by       uuid,
  shared              boolean     not null default true,
  created_at          timestamptz not null default now()
);
create index if not exists attribution_answers_program_idx on public.attribution_answers (brand_program_id);
create index if not exists attribution_answers_user_idx on public.attribution_answers (user_id);

create table if not exists public.attribution_requests (
  id                uuid        primary key default gen_random_uuid(),
  user_id           uuid        not null references auth.users(id) on delete cascade,
  brand_program_id  uuid        not null references public.brand_programs(id) on delete cascade,
  brand_key         text        not null,
  kind              text        not null,
  trigger           text,
  draft_text        text        not null,
  status            text        not null default 'sent',
  channel           text,
  created_at        timestamptz not null default now(),
  sent_at           timestamptz,
  last_sent_at      timestamptz,
  follow_ups        integer     not null default 0,
  next_follow_up_at timestamptz,
  closed_at         timestamptz
);
create index if not exists attribution_requests_user_idx on public.attribution_requests (user_id, brand_key);

create table if not exists public.attribution_settings (
  user_id    uuid        primary key references auth.users(id) on delete cascade,
  share      boolean     not null default true,
  updated_at timestamptz not null default now()
);

alter table public.brand_programs enable row level security;
alter table public.attribution_answers enable row level security;
alter table public.attribution_requests enable row level security;
alter table public.attribution_settings enable row level security;
