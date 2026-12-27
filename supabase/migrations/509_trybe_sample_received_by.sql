-- WHO SAID A SAMPLE CAME (Seb: "trybe saying delivered means nothing to
-- some.. make sure to ask the user to double check that the sample is in
-- their hand in reality"). MVP no longer ticks a sample as here from TRYBE's
-- "delivered"; every tick is the member's own. received_by:
--   'member'   the member said it came (any tick on Samples or This week)
--   'trybe'    MVP once ticked it from TRYBE's word; the member checks it
--   'not_here' the member said it has not come, though TRYBE says delivered
-- Safe to run twice: the column is added once, and only rows with no
-- received_by yet are marked.

alter table public.trybe_samples add column if not exists received_by text;

-- Samples brought in from TRYBE and ticked as here with nothing done since
-- (no scripts, not filmed, not sent): MVP may have ticked them from TRYBE's
-- word, so each member is asked once whether they are in their hands.
update public.trybe_samples
set received_by = 'trybe'
where received_by is null
  and received_at is not null
  and requested_at is not null
  and filmed_at is null
  and submitted_at is null
  and ideas is null;

notify pgrst, 'reload schema';
