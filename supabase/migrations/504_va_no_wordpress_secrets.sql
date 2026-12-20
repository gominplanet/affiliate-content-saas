-- © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
--
-- A team member (VA) never reads the owner's WordPress app password or
-- posting key (Seb, 2026-12-20: "The VA should never see the WordPress app
-- password and posting key").
--
-- Migration 116 let an accepted team member SELECT the owner's
-- wordpress_sites rows so the site picker would fill. A row is the whole row:
-- app_password (the WordPress Application Password) and api_token (the
-- posting key) came with it, readable straight from the browser with the
-- public key and the team member's own session. Most rows hold them
-- encrypted, but "which columns happen to be encrypted" is not an access rule
-- (the same reasoning as migration 320 for integrations).
--
-- Now the read is the owner's own rows only. The server still publishes and
-- lists sites for a team member: lib/wordpress-sites reads the owner's rows
-- with the service key, scoped by the owner id the server resolved, and the
-- sites list it returns to the browser leaves the password and key out.
--
-- Safe to run twice: the drops are `if exists` and the owner read is dropped
-- by name before it is created, inside one block, so a failed create cannot
-- leave the table with no read policy at all.

do $$
begin
  drop policy if exists "VAs see owner sites" on public.wordpress_sites;

  drop policy if exists wordpress_sites_select_own on public.wordpress_sites;
  create policy wordpress_sites_select_own on public.wordpress_sites
    for select
    to authenticated
    using (auth.uid() = user_id);
end $$;

comment on table public.wordpress_sites is
  'Connected WordPress sites, one row per blog. SELECT is the owner''s own rows ONLY: each row holds the WordPress Application Password (app_password) and the posting key (api_token), so a team member never reads it (migration 504). The server reads the owner''s rows with the service key when it acts for a team member, and never returns those two columns to a browser.';
