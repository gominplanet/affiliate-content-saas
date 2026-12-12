-- RECONNECT WITH BRANDS, UP TO 1,000 A DAY (Seb, 2026-12-12: "could we have a
-- maximum of 1,000 message per 24 hours?"). The day's amount may now be 1 to
-- 1000 (it was 1 to 500 in migration 487). Brands still go at least 30 seconds
-- apart, so 1,000 needs a window of 10 hours or more. Safe to run twice.
alter table public.reconnect_runs drop constraint if exists reconnect_runs_per_day_check;
alter table public.reconnect_runs add constraint reconnect_runs_per_day_check check (per_day between 1 and 1000);

notify pgrst, 'reload schema';
