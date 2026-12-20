-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 503: articles no longer use one of the new blog posts.
--
-- Seb, 2026-12-20: "20 new blog posts is the cap ... a cap of 10 articles a
-- month." Articles have their own allowance (lib/tier articlesPerMonth, Pro 10,
-- counted by checkArticlesUsage). The gate that guards the new blog posts
-- counted every blog_posts row, articles included, so each article used one
-- article AND one blog post. This is migration 131's function with articles
-- left out of the count. The meters (lib/tier NOT_ARTICLE) count the same way.
--
-- A row with no post_type is a review, so it is kept by name: a plain
-- post_type <> 'article' would drop it (null is never unequal in SQL).
--
-- Safe to run twice: create or replace, and the grants are idempotent. The
-- anon revoke keeps what migration 502 closed.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.try_consume_generation_quota(
  p_user uuid,
  p_monthly integer,
  p_window_start timestamptz,
  p_units integer default 1
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  piece_cnt int;
begin
  perform pg_advisory_xact_lock(hashtext('generation_quota:' || p_user::text));
  if p_monthly is null then
    return true;
  end if;
  select count(*) into piece_cnt
    from public.blog_posts
    where user_id = p_user
      and published_at >= p_window_start
      and coalesce(post_type, '') <> 'article';
  return (piece_cnt + coalesce(p_units, 1)) <= p_monthly;
end
$$;

revoke all on function public.try_consume_generation_quota(uuid, integer, timestamptz, integer) from public;
revoke execute on function public.try_consume_generation_quota(uuid, integer, timestamptz, integer) from anon;
grant execute on function public.try_consume_generation_quota(uuid, integer, timestamptz, integer)
  to authenticated, service_role;
