-- 498: saved daily searches move to Meta-counted sales first (Seb,
-- 2026-12-18: "Move the saved daily to meta counted"). Find brands opens on
-- that order now, so a daily search saved on Best match, the old default,
-- or with no order at all, takes it too. A member who chose another order
-- (Best bets, Highest pay...) keeps theirs. lib/trybe-daily readDailySearch
-- reads a search with no order as Meta-counted from now on.
--
-- Safe to run twice: the second run finds nothing left on Best match.

update public.trybe_outreach_settings
set daily_search = jsonb_set(daily_search, '{sort}', '"metaCounted"', true)
where daily_search is not null
  and jsonb_typeof(daily_search) = 'object'
  and coalesce(daily_search->>'sort', 'match') = 'match';
