-- Migration 501: functions only MVP's server may run (overnight audit, 2026-12-20).
--
-- These run with full rights (security definer) and change rows without
-- checking who is asking. Each was still callable by any signed-in member,
-- and most by anyone holding the site's public key, because Postgres lets
-- everyone run a new function unless it is revoked:
--   delete_stale_creator_campaigns   deletes the shared Creator Connections catalogue
--   reclaim_stuck_scheduled_posts    resets or fails every member's posts in flight
--   merge_cc_catalog_* , reverify_cc_prices_step, backfill_cc_asins_step,
--   match_deal_radar_campaigns       rewrite the shared catalogue and Deal Radar
--   increment_broadcast_counter      bumps newsletter counters
--   dub_credits_add                  adds dub credits to any account
-- MVP's server calls every one of them with the service key, so nothing a
-- member does stops working. Found by name, so every signature is covered.
-- Safe to run twice.

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'delete_stale_creator_campaigns',
        'reclaim_stuck_scheduled_posts',
        'merge_cc_catalog_import',
        'merge_cc_catalog_step',
        'merge_cc_catalog_purge',
        'merge_cc_catalog_purge_step',
        'merge_cc_catalog_purge_cursor',
        'reverify_cc_prices_step',
        'backfill_cc_asins_step',
        'match_deal_radar_campaigns',
        'increment_broadcast_counter',
        'dub_credits_add'
      )
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
