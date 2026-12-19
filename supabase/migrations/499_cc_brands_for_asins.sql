-- 499: Creator Connections brands for a list of products, in one fast read.
--
-- Match my Amazon (Seb, 2026-12-18) asks which Creator Connections campaigns
-- list the products in a creator's Amazon videos. Read with PostgREST's
-- "overlaps" filter, the shared catalog took 45 seconds for 7,265 products,
-- sent back every campaign's whole product list, and still did not finish.
-- This looks each product up on the catalog's own index (cc_catalog_asins_idx,
-- migration 161) and hands back only (product, brand) pairs.
--
-- Read only. Called by MVP's server alone (service role). Safe to run twice.

create or replace function public.cc_brands_for_asins(p_asins text[])
returns table(asin text, brand_name text)
language sql
stable
security definer
set search_path = public
as $$
  select distinct a.asin, c.brand_name
  from unnest(p_asins) as a(asin)
  join public.cc_campaign_catalog c on c.asins @> array[a.asin]
  where c.brand_name is not null and c.brand_name <> ''
$$;

revoke all on function public.cc_brands_for_asins(text[]) from public;
revoke all on function public.cc_brands_for_asins(text[]) from anon, authenticated;
grant execute on function public.cc_brands_for_asins(text[]) to service_role;

notify pgrst, 'reload schema';
