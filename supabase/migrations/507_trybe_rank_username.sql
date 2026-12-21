-- 507: one @username in the MVP creator ranking once (Seb, 2026-12-21).
-- TRYBE no longer says who a creator is (its profile and contexts answer
-- 404), so a member may type their TRYBE @username when they join. This keeps
-- two MVP accounts from showing under the same one. Case does not matter.
-- Safe to run twice.

create unique index if not exists trybe_rank_members_username
  on public.trybe_rank_members (lower(trybe_username))
  where trybe_username is not null;
