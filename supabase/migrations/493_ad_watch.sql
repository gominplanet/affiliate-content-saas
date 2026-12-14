-- AD WATCH (Seb, 2026-12-14): every Meta ad that runs one of a member's TRYBE
-- videos, read by SCOUT in the member's own browser from Meta's public Ad
-- Library, brand by brand (lib/ad-watch). Per member: one member's reads are
-- never shown to another. Other creators' ads are only counted, never kept.
-- Safe to run twice.

-- The member's names as Meta shows them on a partnership ad ("Gomin Planet").
create table if not exists public.ad_watch_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  meta_names text[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- Each brand scanned: its Meta pages, the last scan, and the tracking score.
create table if not exists public.ad_watch_brands (
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_key text not null,
  brand_id text,
  name text not null,
  page_ids text[] not null default '{}',
  last_scanned_at timestamptz,
  prev_scanned_at timestamptz,
  ads_read integer not null default 0,
  ads_expected integer,
  complete boolean not null default false,
  incomplete_why text,
  creator_ads integer not null default 0,
  creator_ads_with_id integer not null default 0,
  pays_on_spend boolean not null default false,
  not_connected boolean not null default false,
  other_advertisers jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, brand_key)
);

-- The ads kept: the member's, and brand-page ads with a Trybe ID (tied to the
-- member once MVP knows that ID). library_id is text: 15 to 17 digits.
create table if not exists public.ad_watch_ads (
  user_id uuid not null references auth.users(id) on delete cascade,
  library_id text not null,
  brand_key text not null,
  meta_page_id text,
  header text,
  kind text not null,
  creator_name text,
  started_on date,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  stopped_on date,
  landing_url text,
  landing_domain text,
  trybe_video_id text,
  ad_text text,
  cta text,
  media_url text,
  rule text,
  found_by text,
  grouped integer,
  primary key (user_id, library_id)
);
create index if not exists ad_watch_ads_brand on public.ad_watch_ads (user_id, brand_key);
create index if not exists ad_watch_ads_trybe on public.ad_watch_ads (user_id, trybe_video_id);

-- The member's Trybe video IDs, read from their TRYBE through SCOUT.
create table if not exists public.ad_watch_videos (
  user_id uuid not null references auth.users(id) on delete cascade,
  trybe_id text not null,
  id_from text not null,
  submission_id text,
  brand_id text,
  brand_name text,
  product text,
  thumbnail text,
  seen_at timestamptz not null default now(),
  primary key (user_id, trybe_id)
);

alter table public.ad_watch_settings enable row level security;
alter table public.ad_watch_brands enable row level security;
alter table public.ad_watch_ads enable row level security;
alter table public.ad_watch_videos enable row level security;

notify pgrst, 'reload schema';
