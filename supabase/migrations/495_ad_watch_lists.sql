-- 495_ad_watch_lists.sql
--
-- AD WATCH, ROUND 2 (lib/ad-watch; Seb, 2026-12-17): Ad Watch reads every
-- page of a brand's list of the member's videos from TRYBE (100 a page, up to
-- 20 pages) and keeps, per brand, how many videos TRYBE listed and whether MVP
-- read to the end of the list. Where a list may leave videos out, a Trybe ID
-- MVP does not know there stays amber and is never called someone else's.
--
-- Without these columns Ad Watch still works: brands with 100 or more videos
-- are treated as possibly cut, and the page says the lists were not kept.
--
-- Safe to run twice.

alter table public.ad_watch_brands add column if not exists videos_listed integer;
alter table public.ad_watch_brands add column if not exists videos_complete boolean;
alter table public.ad_watch_brands add column if not exists videos_read_at timestamptz;

notify pgrst, 'reload schema';
