-- 505 TRYBE'S TOP 100, ONE SHARED COPY A DAY, WITH ITS CREATORS (Seb, 2026-12-20:
-- "Save one shared copy of the Top 100 each day (date, rank, creatorId, name,
-- username, brand, category)").
--
-- What MVP already kept before this: trybe_directory_meta `top:YYYY-MM-DD`
-- holds each day's brands and their places (lib/trybe-topdays), with no
-- creators; trybe_top_scripts holds each video's best place ever, with no
-- day. Neither can say where a creator stood on a given day, so Top creators
-- search could not show "last seen", "best place ever" or "up since yesterday".
--
-- ONE ROW PER VIDEO PER DAY. Filled from the MVP team's own daily read of the
-- Top 100 (route action 'top100', admin only, the same rule as the rest of
-- the shared Top 100: a member's read could be forged, so it is shown to that
-- member and never saved for everyone). A second read the same day replaces
-- that day's rows. A day nobody on the team opened TRYBE has no rows, and the
-- screen says "not saved", never "out of the Top 100".
--
-- creator_place is the creator's place among that day's creators, counted the
-- way the page counts it (most videos in the Top 100 first, ties broken by
-- their best video's place; lib/trybe-creators topCreators).
--
-- No member's earnings are here: only what TRYBE's Top 100 itself shows.
-- Server only (row level security on, no policies): pages read it through
-- the TRYBE route.
--
-- Safe to run more than once.

create table if not exists public.trybe_top100_days (
  id               bigserial primary key,
  day              date not null,
  rank             integer,
  submission_id    text,
  creator_id       text,
  creator_name     text,
  creator_username text,
  creator_avatar   text,
  creator_place    integer,
  creator_videos   integer,
  brand_id         text,
  brand_name       text,
  category         text,
  saved_at         timestamptz not null default now()
);

create index if not exists trybe_top100_days_day_idx on public.trybe_top100_days (day);
create index if not exists trybe_top100_days_creator_id_idx on public.trybe_top100_days (creator_id);
create index if not exists trybe_top100_days_username_idx on public.trybe_top100_days (lower(creator_username));
create index if not exists trybe_top100_days_name_idx on public.trybe_top100_days (lower(creator_name));

alter table public.trybe_top100_days enable row level security;
