-- RECONNECT WITH BRANDS, UPDATE BRAND LIST (lib/reconnect campaignBrands;
-- Seb, 2026-12-10): SCOUT reads the creator's accepted campaigns from Amazon
-- page by page, and MVP keeps one row per brand (any one of its campaigns to
-- message through), plus how far the read got so SCOUT 1.69.0 can carry on
-- from there. Safe to run twice.
create table if not exists public.reconnect_brands (
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_key text not null,
  brand_name text not null,
  asin text,
  cc_campaign_id text,
  product text,
  seen_at timestamptz not null default now(),
  primary key (user_id, brand_key)
);
alter table public.reconnect_brands enable row level security;

create table if not exists public.reconnect_brand_reads (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'partial',
  campaigns_read int not null default 0,
  amazon_total int,
  next_token text,
  next_page int,
  first_campaign_id text,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  error text
);
alter table public.reconnect_brand_reads drop constraint if exists reconnect_brand_reads_status_check;
alter table public.reconnect_brand_reads add constraint reconnect_brand_reads_status_check check (status in ('partial', 'done', 'stuck'));
alter table public.reconnect_brand_reads enable row level security;

notify pgrst, 'reload schema';
