-- 502: close the full-rights functions that 501's wider look found still open.
--
-- Supabase grants EXECUTE on every new function in public to anon and
-- authenticated by name, so "revoke ... from public" alone (migrations 080,
-- 131, 228, 233, 305) left each one callable by anyone holding the site's
-- public key. Found by Seb's run of the open functions query, 2026-12-20.
--
-- Server only (MVP calls these with the service key alone):
--   truncate_cc_import   empties the Creator Connections import table.
--   dub_credits_balance  took the grant and period from the caller, so a
--                        member could grant themselves any number of credits.
--   dub_credits_spend    spent any account's credits by its id.
--                        lib/dub-credits calls both with the service key now.
--
-- Members and the server only, never the public key:
--   try_consume_post_quota, try_consume_generation_quota  (count only)
--   claim_shorts_render, claim_x_post  (claim_x_post took the account id from
--   the caller when no one was signed in, so the public key could use up any
--   member's X posts)
--
-- Left as is: is_accepted_member_of (row rules call it; it checks the signed
-- in member and answers false for a visitor) and handle_new_user (a trigger
-- function, which cannot be run outside its trigger).
--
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
        'truncate_cc_import','dub_credits_balance','dub_credits_spend'
      )
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;

  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'try_consume_post_quota','try_consume_generation_quota','claim_shorts_render','claim_x_post'
      )
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
