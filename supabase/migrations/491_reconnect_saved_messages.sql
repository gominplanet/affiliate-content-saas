-- RECONNECT WITH BRANDS, SAVED MESSAGES (Seb, 2026-12-11: "we also want to be
-- able to save the outgoing message so users can go back and use it.. save up
-- to 5 different messages"): each saved message keeps its versions as written,
-- at most 5 a member (app/api/cc/reconnect keeps the count). Safe to run twice.
create table if not exists public.reconnect_saved_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  versions text[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reconnect_saved_messages_user on public.reconnect_saved_messages (user_id, created_at);
alter table public.reconnect_saved_messages enable row level security;

notify pgrst, 'reload schema';
