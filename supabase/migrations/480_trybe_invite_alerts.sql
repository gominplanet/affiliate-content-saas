-- 480: TRYBE invite alerts (Seb, 2026-11-30). MVP's server cannot reach
-- TRYBE, so each time SCOUT reads the creator's TRYBE brand list the page
-- notes how many brands invited them, which, and when it looked
-- (lib/trybe-alerts.ts). The menu badge and the Today list read this note,
-- and show it only while it is recent.
-- Safe to run twice.
alter table public.trybe_outreach_settings add column if not exists invites_count integer;
alter table public.trybe_outreach_settings add column if not exists invites_names text[] not null default '{}';
alter table public.trybe_outreach_settings add column if not exists invites_checked_at timestamptz;
notify pgrst, 'reload schema';
