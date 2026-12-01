-- 482: how long MVP keeps a video file (lib/storage-retention; Seb, 2026-12-01).
--
-- Storage had reached about 132 GB against the Pro plan's 100 GB. The daily
-- clean-up (app/api/cron/storage-retention) removes video files whose job is
-- done: TRYBE and Drop uploads 14 days after they were sent (30 if never
-- sent), CTA copies after 7 days, dubs after 14, and Liftoff files nothing
-- points at. This adds:
--   drop_items.file_removed_at   when the upload's file was removed, so its
--                                card says so instead of looking broken;
--   storage_retention_candidates the files those rules look at, read from
--                                storage by the clean-up (service role only).
--
-- Safe to run twice.

alter table public.drop_items add column if not exists file_removed_at timestamptz;

create or replace function public.storage_retention_candidates(p_limit int default 1000)
returns table(name text, bytes bigint, created_at timestamptz)
language sql
stable
security definer
set search_path = public, storage
as $$
  select o.name, coalesce((o.metadata->>'size')::bigint, 0) as bytes, o.created_at
  from storage.objects o
  where o.bucket_id = 'instagram-videos'
    and o.created_at < now() - interval '2 days'
    and (
      split_part(o.name, '/', 2) ~* '^(trybe|drop|batch)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$'
      or split_part(o.name, '/', 2) ~* '^(cta|dub)-[0-9]{10,}\.mp4$'
    )
  order by o.created_at
  limit greatest(1, least(coalesce(p_limit, 1000), 5000));
$$;

revoke all on function public.storage_retention_candidates(int) from public, anon, authenticated;
grant execute on function public.storage_retention_candidates(int) to service_role;

notify pgrst, 'reload schema';
