-- 486: how each Meta ad count was taken (Seb, 2026-12-09, Degree of Denim
-- read as running no Meta ads).
--
-- SCOUT counts a brand's active ads in Meta's Ad Library on the brand's own
-- Facebook Page when MVP knows it ('page'), else by the brand's name in the
-- words of ads ('name'). Brands rarely write their own name in an ad, so a
-- 0 by name says nothing: only a 0 on the brand's own Page means it runs none
-- (lib/trybe-pick metaZeroByName). Counts from before this have no basis and
-- a 0 among them reads as not counted until it is counted again.
--
-- Safe to run twice.

alter table public.trybe_directory add column if not exists meta_ads_basis text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'trybe_directory_meta_ads_basis_check') then
    alter table public.trybe_directory add constraint trybe_directory_meta_ads_basis_check check (meta_ads_basis is null or meta_ads_basis in ('page', 'name'));
  end if;
end $$;

comment on column public.trybe_directory.meta_ads_basis is 'How meta_ads was counted: page (the brand''s own Facebook Page) or name (its name in ad words). A 0 by name is not "no ads".';
