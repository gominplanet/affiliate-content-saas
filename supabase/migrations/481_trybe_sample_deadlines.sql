-- SAMPLE DEADLINES AND THE SAMPLE SCORE (Seb, 2026-12-01: "is there a way to
-- see the sample score and have mvp alert users when submission deadlines are
-- approaching"). TRYBE's delivered and due dates on each sample, read from the
-- creator's own sample requests through SCOUT (lib/trybe-sample-deadlines),
-- and the latest sample score. Safe to run twice.

alter table public.trybe_samples add column if not exists due_at timestamptz;
alter table public.trybe_samples add column if not exists due_estimated boolean not null default false;
alter table public.trybe_samples add column if not exists delivered_at timestamptz;
alter table public.trybe_samples add column if not exists trybe_status text;
alter table public.trybe_samples add column if not exists trybe_fulfilled boolean;

alter table public.trybe_outreach_settings add column if not exists sample_score integer;
alter table public.trybe_outreach_settings add column if not exists sample_fulfilled integer;
alter table public.trybe_outreach_settings add column if not exists sample_total integer;
alter table public.trybe_outreach_settings add column if not exists sample_score_from text;
alter table public.trybe_outreach_settings add column if not exists sample_checked_at timestamptz;

notify pgrst, 'reload schema';
