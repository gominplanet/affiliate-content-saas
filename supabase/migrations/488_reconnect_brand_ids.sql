-- RECONNECT WITH BRANDS, EVERY BRAND IN THE CREATOR'S MESSAGES (lib/reconnect
-- chatAudience; SCOUT 1.67.0): a brand can be messaged by Amazon's own brand id
-- (gcorId) with no product, SCOUT finding one of the creator's campaigns with
-- it. Safe to run twice.
alter table public.reconnect_targets add column if not exists gcor_id text;
alter table public.reconnect_targets alter column asin drop not null;
notify pgrst, 'reload schema';
