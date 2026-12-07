-- 485: clear ended Creator Connections campaigns nobody uses (Seb, 2026-12-07).
--
-- The catalogue had grown to 1.54 million campaigns (3.7 GB of the 4.9 GB
-- database): an "add only" upload never deletes, so every campaign from every
-- zip stayed, 567,707 of them already ended. This removes campaigns that ended
-- more than p_days ago, and only those no member has anything tied to:
--   - not in any member's joined campaigns (cc_accepted_campaigns)
--   - not in any member's campaign library (campaigns.cc_campaign_id)
-- Nothing has a foreign key to the catalogue (the "replace" upload already
-- deletes rows the same way).
--
-- Called by the daily cron app/api/cron/prune-cc-catalog, in batches, so no
-- single statement runs long. Server only: members and the anon key cannot
-- call it.
--
-- Also: one fast count for the admin CC catalogue box (cc_catalog_health_counts).
--
-- Safe to run twice.

create index if not exists cc_accepted_campaigns_campaign_idx
  on public.cc_accepted_campaigns (campaign_id);

create index if not exists campaigns_cc_campaign_id_idx
  on public.campaigns (cc_campaign_id) where cc_campaign_id is not null;

create or replace function public.prune_ended_cc_campaigns(p_days int default 7, p_limit int default 10000)
returns table(deleted int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cutoff date := (now() - make_interval(days => greatest(coalesce(p_days, 7), 1)))::date;
  v_limit int := greatest(least(coalesce(p_limit, 10000), 50000), 1);
begin
  return query
  with cand as (
    select c.campaign_id
    from cc_campaign_catalog c
    where c.ends_at < v_cutoff
      and not exists (select 1 from cc_accepted_campaigns a where a.campaign_id = c.campaign_id)
      and not exists (select 1 from campaigns m where m.cc_campaign_id = c.campaign_id)
    order by c.ends_at
    limit v_limit
  ), del as (
    delete from cc_campaign_catalog c
    using cand k
    where c.campaign_id = k.campaign_id
    returning 1
  )
  select count(*)::int from del;
end $$;

revoke all on function public.prune_ended_cc_campaigns(int, int) from public, anon, authenticated;
grant execute on function public.prune_ended_cc_campaigns(int, int) to service_role;

-- THE ADMIN CC BOX COULD NOT COUNT (Seb, 2026-12-07: every figure read "not
-- counted"). It ran seven separate counts at once, each reading the whole
-- 3.7 GB table, and each ran out of time. One pass over a small index that
-- holds just the three columns it needs answers all seven.
create index if not exists cc_campaign_catalog_health_idx
  on public.cc_campaign_catalog (ends_at) include (available_slot, last_live_at);

create or replace function public.cc_catalog_health_counts()
returns table(running bigint, open_spots bigint, full_now bigint, no_count bigint,
              live_day bigint, live_week bigint, live_full_day bigint)
language sql
stable
security definer
set search_path = public
as $$
  select
    count(*),
    count(*) filter (where available_slot > 0),
    count(*) filter (where available_slot = 0),
    count(*) filter (where available_slot is null),
    count(*) filter (where last_live_at >= now() - interval '1 day'),
    count(*) filter (where last_live_at >= now() - interval '7 days'),
    count(*) filter (where last_live_at >= now() - interval '1 day' and available_slot <= 0)
  from cc_campaign_catalog
  where ends_at >= current_date;
$$;

revoke all on function public.cc_catalog_health_counts() from public, anon, authenticated;
grant execute on function public.cc_catalog_health_counts() to service_role;

notify pgrst, 'reload schema';
