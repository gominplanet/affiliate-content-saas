// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE EMAIL THAT BRINGS OLD MEMBERS BACK INTO TRYBE (Seb, 2026-12-20: "a
// proper email explaining what Tribe is, the opportunity here, and the free
// app that Tribe MVP is"). /admin/broadcast loads it with one press; Seb reads
// it, changes what he likes, sends himself a test, then picks who gets it.
//
// Every number is read from lib/trybe-free and lib/trybe-plan, so the email
// says what the plans give on the day it is sent. It claims only what MVP
// does (the /trybe-free page says the same), promises no earnings, sells no
// video editing (lib/video-editing), and every link names where it goes.
//
// EVERYONE IT GOES TO ALREADY HAS AN ACCOUNT, so its button signs in rather
// than signs up: a sign up with their address would only say "you already have
// an account". Every account but the old Amazon plan already has at least
// TRYBE MVP Free (lib/labs-preview trybeAccess); the picker marks those.
//
// Links are written [words](address): lib/broadcast-email draws a link that
// stands alone on its line as a button, and the plain text copy shows the
// words with the address after them.

import { FREE_DAILY_SENDS, FREE_SCRIPTS_MONTHLY, FREE_BRAND_SCRIPTS, TRYBE_SALES_PAGE, TRYBE_JOIN_URL } from './trybe-free'
import { TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE, TRYBE_TRIAL_DAYS, PAID_BRAND_SCRIPTS, PAID_DAILY_SENDS } from './trybe-plan'
import type { FromName } from './broadcast-picks'
import { VIDEO_KIT_URL } from './video-kit'

const SITE = 'https://www.mvpaffiliate.io'

/** For readers who have never heard of TRYBE (Seb, 2026-12-20: "we can also
 *  share the link ... for people that do not know about trybe"): the TRYBE
 *  section of the free guide, which explains it from the start. */
export const WINBACK_GUIDE_URL = `${SITE}/freeguide#trybe`

/** The MVP Video Kit: Seb's free kit for editing brand videos with Claude Code
 *  on the member's own computer (Seb, 2026-12-20: "add the github download
 *  link for users to install the MVP Editing Kit"). Named as its README names
 *  it, so the words match the page they land on. MVP's own video editing is
 *  off (lib/video-editing); this is the kit shared in its place, and the
 *  email says it needs a paid Claude plan so "free" is not misread. The
 *  address lives in lib/video-kit, which the TRYBE banner reads too. */
export { VIDEO_KIT_URL }

/** Who it is from in the inbox: MVP's TRYBE name, on MVP's own address. */
export const WINBACK_FROM: FromName = 'TRYBE MVP'

export const WINBACK_SUBJECT = "The free tool I've used on TRYBE for six weeks"

/** Subject lines to choose from; the broadcast page offers the others as
 *  one-press swaps once the email is loaded. */
export const WINBACK_SUBJECT_OPTIONS = [
  WINBACK_SUBJECT,
  '{first_name}, my first 4 weeks on TRYBE with a free tool',
  'TRYBE MVP is free on your MVP account',
] as const

/** Seb's own result, said as his and never as what a reader will earn
 *  (Seb, 2026-12-20: "I've been using it for the past 6 weeks ... get to in
 *  the first 4 weeks to just a little over $5,000 in commission"). Kept here
 *  so a check can hold the sentence beside it that says results vary. */
export const SEB_RESULT = 'just over $5,000 in commission'

export const WINBACK_BODY = `Hi {first_name},

It's Seb from MVP Affiliate. I want to tell you about the tool I've been using every day, because it's already on your MVP account and it's free to use.

It's called TRYBE MVP.

TRYBE is the marketplace where brands pay creators to make videos of their products. If you have filmed products for Amazon, you already know how to make the kind of video these brands want.

New to TRYBE? Read the [TRYBE section of the free guide on mvpaffiliate.io](${WINBACK_GUIDE_URL}) first. It explains how it works from the start.

I've used TRYBE MVP for the past six weeks. It's where I research brands, contact brands in bulk, get my script ideas and upload my videos. In my first four weeks I got to ${SEB_RESULT}. That's my own result, not a promise: what you earn depends on the brands you pick, the videos you make and how they sell. But fun times ahead for sure.

Here's what you can do with TRYBE MVP for free, no card needed:

• Research: every TRYBE brand, ranked by what it pays and how few creators are already on it
• Match my Amazon: the TRYBE brands whose products you already filmed for Amazon
• Contact brands in bulk: requests to ${FREE_DAILY_SENDS} brands a day, in your own words, with your intro video attached
• Every brand conversation in one inbox, so a yes never gets buried
• Script ideas: the Top 100 videos on TRYBE right now and the hooks they open with, plus ${FREE_SCRIPTS_MONTHLY} sets of brand scripts a month (${FREE_BRAND_SCRIPTS} scripts)
• Upload your finished videos to TRYBE straight from MVP
• Ad Watch: the clicks and earnings TRYBE counts on each of your videos, and the Meta ads running them

Sign in with this email address and you land straight in it:

[Open TRYBE MVP on mvpaffiliate.io](${SITE}/login?next=/trybe)

Forgot your password? Press "Forgot password?" on the sign in page and we email you a link to set a new one.

Two things to know before you start. TRYBE MVP works on a computer, in Google Chrome: the first step is adding SCOUT, our free Chrome extension, which connects your TRYBE account to MVP. And you need your own TRYBE account, since TRYBE is a separate service. Not on it yet? [Join TRYBE free on jointrybe.com](${TRYBE_JOIN_URL}).

When you want more, ${TRYBE_PLAN_NAME} gives you ${PAID_BRAND_SCRIPTS} brand scripts a month, written from each brand's brief ten at a time, suggested replies in your voice and up to ${PAID_DAILY_SENDS} requests a day. It's $${TRYBE_PLAN_PRICE.month} a month, and the first ${TRYBE_TRIAL_DAYS} days are free.

One more thing, for editing: I also share the MVP Video Kit for free. It edits your brand videos with Claude Code on your own Mac or Windows PC. You drop in your clips and paste the brand's brief, and it writes the scripts from your footage, cuts the video and adds captions, titles and music. You approve every script, and nothing is posted for you. It needs Claude Code with a Claude Pro or Max plan.

[Download the MVP Video Kit on GitHub](${VIDEO_KIT_URL})

On that page, press the green Code button, then Download ZIP, and follow the setup guide inside.

There's a short tour on the [TRYBE MVP page on mvpaffiliate.io](${SITE}${TRYBE_SALES_PAGE}) if you want to see it first.

Any questions, just reply. This comes straight to me.

Seb
MVP Affiliate`
