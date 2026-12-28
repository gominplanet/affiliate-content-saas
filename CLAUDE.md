# Working agreements for this repo

## Shipping: fast-forward main every time, without asking

Vercel deploys production from `main`. A commit that stops on a feature branch
is a commit Seb cannot test, and he tests on the live site.

So after pushing the feature branch, ALSO fast-forward `main` to it:

```
git push origin origin/<branch>:main
```

Check it is a clean fast-forward first (`git merge-base --is-ancestor
origin/main origin/<branch>`), and never force.

Do not stop to ask. Anything risky lives behind the Labs section, which only
Seb can see, so the cost of shipping early is near zero and the cost of not
shipping is real: ten commits once sat unreleased for a whole evening while he
tested a four hour old build and reported bugs that had already been fixed in
code he could not run. Half a session of confusion came from that alone.

If a change genuinely should not be live yet, put it behind Labs rather than
leaving it off `main`.

## Migrations: ALWAYS paste the SQL, never point at a file

Seb runs SQL by pasting it into the Supabase SQL editor. He does not open files
in the repo, does not run `npm`, and does not have the migration on his machine.

So whenever a change needs a migration, or a migration is referenced at all:

- Paste the **full SQL in the message**, in a code block, ready to copy.
- Never write "run migration 318" or "the migration I printed earlier" and
  leave it there. If it is worth mentioning, it is worth pasting again.
- This applies to re-mentions too. Repeating the paste costs nothing; making
  him scroll back through a day of messages to find it costs him time and has
  gone wrong more than once.
- Same rule for verification and diagnostic queries: paste them.
- Say plainly whether it is safe to run twice (it should be: prefer
  `add column if not exists`, `create or replace`, `drop ... if exists`).

The schema audit query (`npm run schema:audit` prints it) is the way to confirm
what is actually missing from the database. Paste that too rather than
describing it.

## Facts to get right

MVP sells two plans: **Pro** and **TRYBE MVP Plus** (below). Since 2026-12-16
(Seb) Pro is **$99/month ($990/year)** for everyone, members who joined at
$199 included, with smaller allowances (20 new blog posts a month plus
unlimited post updates in the member's own words, since 2026-12-20
10 informational articles a month of their own that no longer use one of
the 20 posts (lib/tier articlesPerMonth, migration 503), 30 X posts, 75 thumbnails,
100 pins, 100 Instagram designs, 30 find moments, 400 assistant messages,
and since 2026-12-20 100 sets of TRYBE brand scripts, 1,000 scripts; lib/trybe-free
PRO_SCRIPTS_MONTHLY) and
a $75 AI ceiling counted by the member's billing month (Seb, 2026-12-20), not the
calendar month. The drop goes live the moment its Stripe price ids
are in lib/price-schedule (PRO_99_PRICE_IDS); until then Pro is $199/month
($1,999/year) at its old allowances, and a member's allowances fall only from
their next billing month. The **March 15 rise to $299 is cancelled**
(PRICE_RISE_CANCELLED): no page, video or answer may announce it or count
down to it.

Since 2026-10-19 the **monthly** plan starts with **7 days free**: the card is
taken at signup, nothing is charged until day 8, and cancelling before then
costs nothing. One free week per creator (matched on card and email). The
**yearly** plan has no free week and is charged at signup. There is no refund;
members who paid on day one between 2026-10-18 and the free week keep the
7-day refund they joined with. The first 7 days run at a quarter of each
monthly allowance; a yearly member gets the full month from day 1 (Seb,
2026-12-20; lib/intro-allowance introStart). A TRYBE MVP Plus member who moves to Pro
monthly gets the same free week if they never had one (lib/plus-pro-week). A
Pro member whose payment failed is limited until paid: new AI work pauses,
nothing they made goes (lib/billing-alert pastDueLimits). Pins made from blog
posts and, since 2026-12-22, from Deal Radar count in the 100 pins
(lib/blog-pin-cap). A team member (a VA the owner
invited on the Team page) uses the owner's allowance for everything they do,
Co-Pilot included, never one of their own; in TRYBE they stay on their own plan
(Seb, 2026-12-20; lib/team-allowance, lib/billing-owner), except in Sales
tracking, where they work on the owner's TRYBE records on the owner's plan
(Seb, 2026-12-22). A failed card pauses
new AI work on any paid plan, TRYBE MVP Plus included (lib/billing-alert). There are no voice credits
(Seb, 2026-12-20).
Since 2026-11-19 there is **TRYBE MVP Free**: an account with no plan and no card,
and a member still on the legacy Creator or Studio plan, gets TRYBE (find brands, requests from their own message, 20 a day, the inbox
by hand, upload, earnings, the Top 100, 3 sets of brand scripts a month, and
since 2026-12-15 Ad Watch with the Paid link check and Sales tracking, whose
AI read of a brand's reply stays Pro and Plus; lib/labs-preview
TRYBE_FREE_ALSO). It
is the one free part of MVP (sign up at `/signup?for=trybe`; lib/trybe-free),
said as TRYBE MVP Free, never as a plan beside Pro. Since 2026-12-19 TRYBE MVP
Free and Plus members see MVP as the **TRYBE-only app** (lib/trybe-frame,
components/layout/TrybeFrame): no left menu, a top bar, and one button up
to the next plan, never two: a Free member is offered TRYBE MVP Plus, a Plus
member MVP Affiliate Pro (Seb: "I should only be asked to upgrade to the $39
one"). Every lock and cap a Free member meets says what Plus gives in its
place (lib/trybe-upsell, components/trybe/PlusNudge; Seb, 2026-12-20): a
locked page or part lists what it shows on Plus, a cap says Plus's number,
and nothing Pro-only is offered to a Free member in the TRYBE-only app. **TRYBE MVP Plus** (named so on
2026-11-30, first sold as TRYBE MVP; TRYBE MVP Free was TRYBE Free) is priced
since 2026-12-16 at **$39/month, monthly only**: no yearly plan, no sale price
(Seb: "just straight up priced at $39/month"). It goes back on sale the moment
its $39 Stripe price id is in lib/trybe-plan (`TRYBE_MONTH_PRICE_ID`, or the
env var STRIPE_PRICE_TRYBE_MONTH); `TRYBE_PLAN_LIVE` follows that id, and until
then the button says it opens soon. Members who bought it earlier at $24, $45
or $240/$450 a year keep their price (TRYBE_LEGACY_PRICES). Since 2026-12-03 the
**monthly** plan starts with **3 days free** (lib/trybe-plan TRYBE_TRIAL):
card at signup, charged on day 4, cancel before costs nothing, one trial per
creator (card and email, table trybe_plan_trials). The 3 days run on 20 brand
scripts, 10 brief reads, 10 suggested replies, 10 AI reads of brand replies and
50 requests a day; the full month opens on day 4. It is sold **without the
Video Builder** while video editing is off: TRYBE MVP Free plus 50 sets of
brand scripts a month (500 scripts, 10 at a time; lib/trybe-plan
PAID_BRAND_SCRIPTS), 500 brief reads, 250 suggested replies, 100 AI reads of
what brands answer about how they count sales, 200 requests a day from the
creator's own message (AI-written requests stay Pro), and since 2026-12-19
every TRYBE page, Star brands and What changed included (lib/trybe-plan
PLUS_TABS). Its AI has a monthly
ceiling (TRYBE_PLAN_AI_CEILING_USD, $30) that every Plus action counts against,
its sets and brief reads included, so a member never costs more than they pay;
full use is about $22.50. It stays $39 when Pro's price changes.

Brand scripts are **10 quick scripts at a time** (Seb, 2026-12-16): the batch
door ("as many as the brand asks for, 10, 25, 50, 100, 300") is gone for every
plan. Batches made before stay listed under the brand to open.

Since 2026-12-15 **video editing is switched off** for every member on every
plan, Pro included (Seb: "we're going to be sharing the Claude MVP kit
instead"). Video editing means uploading clips for MVP to cut into a finished
video: the Video Builder and its extras, the Review Editor and Dead Space.
Clip Factory, Live follow-up's clips, Drop's clips, CTA burning and the video
QR are not editing and stay (Seb, 2026-12-16: "CTA burning, clip factory and
all that, that's okay"). One switch, lib/video-editing (VIDEO_EDITING_OFF). Since
2026-12-16 the tools are **dormant for everyone, the team (admin) included**
(Seb: "Don't delete the actual feature itself, just make it unaccessible from
the website"): their code stays, and no menu row, search result, dashboard
card, tour step or link leads into them. Uploads, videos already made, scripts
and the rest still work.
The **MVP Video Kit** (lib/video-kit) is shared in its place: Seb's free kit on
GitHub that edits brand videos with Claude Code on the member's own computer
(it needs a paid Claude plan). Every TRYBE member sees it at the top of TRYBE
(Seb, 2026-12-20), since 2026-12-22 as one Video Kit button that opens what it
is (components/trybe/VideoKitButton): in the TRYBE-only app's top bar, beside
Your week for Pro; the phone page keeps its one line. It is never sold as part
of a plan. The TRYBE page starts with its menu (Seb, 2026-12-22, option B): no
big header above it; the plan box opens from the top bar's counter, and the
tour and the join link sit in a New here? row for a member's first days
(lib/trybe-new-here).
Its partner, the **MVP Horizontal Video Kit** (lib/video-kit HORIZONTAL_KIT;
Seb, 2026-12-20: "what's going to replace any form of editing for YouTube
videos and Amazon videos ... available to any paying MVP Pro affiliate"),
edits 16:9 reviews the same way. MVP shows it to Pro members and the team
only (horizontalKitFor): the dashboard, Video Kits (/video-kit) in the Make
videos menu, Drop, Bulk Amazon upload and the closed Review Editor and Dead
Space pages. It is not on the public pages until Seb says so.
While it is off no page, plan list or answer may sell editing, and TRYBE MVP
Plus is sold on its scripts alone (above). Pro includes all of TRYBE MVP Plus. It is a plan on a free tier (integrations.trybe_plan), never a
tier, and the only plan besides Pro. There is no other free plan,
and no Amazon, Creator or Studio plan to quote. Those
tier names still exist in `lib/tier.ts` for legacy accounts; never present
them as plans in reports, comparisons, copy or answers.

## Links say where they go

Every link a customer can see and click names where it leads (Seb,
2026-10-19). An Amazon link says Amazon in its visible words ("Check today's
price on Amazon", "See it on Amazon"); a Walmart, Best Buy, Target, TikTok
Shop or brand store link names that store. A short or cloaked link (Passport,
Geniuslink, Bitly) hides the store in its address, so its words or the
sentence around it must name the store. Never a bare "Buy now", "Click here"
or "Shop now" when the store is known. A QR code holds no product link; it
leads to the creator's own page, and that page names the store on every link
and carries the disclosure. Every Amazon link in a post is followed by a small
"(Amazon affiliate link)" unless its own words or the words right after it
already name Amazon (Seb, 2026-12-20, Amazon's rule): the WordPress service
adds it to every post body it sends (lib/amazon-link-note), and MVP marks the
short links it makes for Amazon products with data-store="amazon".

## Design: unslop every screen

The unslop skill is in the repo (.claude/skills/unslop, by Damir Sokolovsky;
Seb, 2026-12-28: "make sure all of our product looks designed skillfully and
not AI slop"). Use it whenever a screen is built or its look is changed: check
it against the skill's list of signs and fix what the change touches.

- A new screen or a redesign: show Seb the audit and the direction, or a
  mockup, first, as the skill says, and wait for his answer.
- A small change to a screen that exists: polish mode. Keep that screen's
  palette, type and layout, and do not restyle the rest of the page in passing.
- This file wins where the two differ. Links still name where they go, the
  Amazon affiliate note stays, product facts and plan names are never reworded
  for style, and what Seb chose on purpose stays until he says otherwise (the
  TRYBE menu's colourful cards, for one).
- Many checks in scripts/ match a screen's exact words. Changing copy for style
  means updating those checks in the same commit.

## Writing style

No em-dashes, en-dashes, or spaced-hyphen sentence breaks in anything
user-facing: messages, commit messages, PR bodies, UI copy. Rewrite the
sentence instead.

Never put the current year in a generated title or copy string.

## Reporting

Prefer reporting what actually happened over what was intended. Several bugs in
this codebase were invisible because a UI reported the plan rather than the
result: a post that "used Passport" while containing a geni.us link, a badge
that called every Passport link a plain Amazon link, a garment check whose
silence looked identical to a pass. When adding a feature, ask what its failure
looks like on screen, and make it distinguishable from success.
