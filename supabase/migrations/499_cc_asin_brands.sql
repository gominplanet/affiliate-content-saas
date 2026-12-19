-- 499: What MVP has read from Creator Connections, product by product.
--
-- Match my Amazon (Seb, 2026-12-18) asks which Creator Connections brands list
-- each product in a creator's Amazon videos. The catalog holds about 800,000
-- campaigns, and cc_brands_for_asins (migration 381) looks products up one at
-- a time on its index: for Seb's 7,265 products that is longer than one page
-- load, and the SQL editor gave up waiting for it too.
--
-- So MVP keeps each answer here, the products with no campaign included (an
-- empty list), and reads a product again only after 30 days. Each Match reads
-- the products not kept yet, as many as its time allows, and the page carries
-- on by itself until all are read. The catalog is shared, so one creator's
-- read serves every creator who filmed the same product.
--
-- Only MVP's server reads and writes it: row level security is on and there
-- are no policies. Safe to run twice.

create table if not exists public.cc_asin_brands (
  asin       text primary key,
  brands     text[] not null default '{}',
  checked_at timestamptz not null default now()
);

alter table public.cc_asin_brands enable row level security;

notify pgrst, 'reload schema';
