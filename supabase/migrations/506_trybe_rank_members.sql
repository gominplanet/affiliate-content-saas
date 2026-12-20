-- 506: the MVP creator ranking (Seb, 2026-12-20). One row per member who
-- chose to share: their TRYBE name, @username and id, and their 30-day sales
-- as their own TRYBE shows them, read by SCOUT in their own tab
-- (lib/trybe-ranking). Read and written only by MVP's server: no policies,
-- so no member reads another's row. Leaving deletes the row.
-- Safe to run twice.

create table if not exists public.trybe_rank_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  trybe_creator_id text,
  trybe_name text,
  trybe_username text,
  sales_30d numeric,
  sales_from text,
  read_at timestamptz,
  joined_at timestamptz not null default now()
);

-- One TRYBE account in the ranking once, whichever MVP account shares it.
create unique index if not exists trybe_rank_members_creator
  on public.trybe_rank_members (trybe_creator_id)
  where trybe_creator_id is not null;

alter table public.trybe_rank_members enable row level security;
