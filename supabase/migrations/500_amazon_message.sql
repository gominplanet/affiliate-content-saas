-- 500: The member's own Amazon request (Match my Amazon, Labs).
--
-- Seb, 2026-12-19: a request to a brand he already filmed for Amazon should
-- not be his usual first message but one that says so ("we've produced
-- content before for you over on Amazon. We're now on Tribe. We'd love to
-- continue"), with the Amazon videos he picks linked. The words are his,
-- written once and kept here; MVP puts in each brand's name and the videos
-- (lib/amazon-request). Null: not written yet, MVP offers its starting words.
--
-- Safe to run twice.

alter table public.trybe_outreach_settings add column if not exists amazon_message text;

notify pgrst, 'reload schema';
