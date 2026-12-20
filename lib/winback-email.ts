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

const SITE = 'https://www.mvpaffiliate.io'

/** For readers who have never heard of TRYBE (Seb, 2026-12-20: "we can also
 *  share the link ... for people that do not know about trybe"): the TRYBE
 *  section of the free guide, which explains it from the start. */
export const WINBACK_GUIDE_URL = `${SITE}/freeguide#trybe`

/** Who it is from in the inbox: MVP's TRYBE name, on MVP's own address. */
export const WINBACK_FROM: FromName = 'TRYBE MVP'

export const WINBACK_SUBJECT = 'You already film products. Brands on TRYBE pay for that.'

/** Subject lines to choose from; the broadcast page offers the others as
 *  one-press swaps once the email is loaded. */
export const WINBACK_SUBJECT_OPTIONS = [
  WINBACK_SUBJECT,
  '{first_name}, the free part of MVP is built for TRYBE',
  'MVP now finds you brand deals on TRYBE, free',
] as const

export const WINBACK_BODY = `Hi {first_name},

It's Seb from MVP Affiliate. You have an account with us, so I wanted you to hear this from me first: we built something new, and the main part of it is free.

It's called TRYBE MVP.

TRYBE is the marketplace where brands pay creators to make videos of their products. If you have filmed products for Amazon, you already know how to make the kind of video these brands pay for. The hard part on TRYBE is finding the brands worth your time and keeping up with the inbox. That's the part MVP now does for you.

New to TRYBE? Read the [TRYBE section of the free guide on mvpaffiliate.io](${WINBACK_GUIDE_URL}) first. It explains how it works from the start.

Here's what TRYBE MVP Free gives you, with no card:

• Every TRYBE brand, ranked by what it pays and how few creators are already on it
• Match my Amazon: the TRYBE brands whose products you already filmed for Amazon
• Requests to ${FREE_DAILY_SENDS} brands a day, in your own words, with your intro video attached
• Every brand conversation in one inbox, so a yes never gets buried
• The Top 100: TRYBE's best videos right now, and the hooks they open with
• ${FREE_SCRIPTS_MONTHLY} sets of brand scripts a month (${FREE_BRAND_SCRIPTS} scripts) to plan what you film
• Ad Watch: the clicks and earnings TRYBE counts on each of your videos, and the Meta ads running them

It's already on your MVP account, with nothing to buy. Sign in with this email address and you land straight in it:

[Open TRYBE MVP on mvpaffiliate.io](${SITE}/login?next=/trybe)

Forgot your password? Press "Forgot password?" on the sign in page and we email you a link to set a new one.

Two things to know before you start. TRYBE MVP works on a computer, in Google Chrome: the first step is adding SCOUT, our free Chrome extension, which connects your TRYBE account to MVP. And you need your own TRYBE account, since TRYBE is a separate service. Not on it yet? [Join TRYBE free on jointrybe.com](${TRYBE_JOIN_URL}).

When you want MVP to write your scripts too, ${TRYBE_PLAN_NAME} gives you ${PAID_BRAND_SCRIPTS} brand scripts a month, written from each brand's brief ten at a time, with suggested replies in your voice and up to ${PAID_DAILY_SENDS} requests a day. It's $${TRYBE_PLAN_PRICE.month} a month, and the first ${TRYBE_TRIAL_DAYS} days are free.

There's a short tour on the [TRYBE MVP page on mvpaffiliate.io](${SITE}${TRYBE_SALES_PAGE}) if you want to see it first.

Any questions, just reply. This comes straight to me.

Seb
MVP Affiliate`
