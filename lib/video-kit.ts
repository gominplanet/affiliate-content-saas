// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// THE MVP VIDEO KIT (Seb, 2026-12-20: "share the MVP Video Kit with all
// TrybeMVP Users.. as a link and banner that is prominent.. with details on
// what it is"). Seb's free kit for editing brand videos with Claude Code on
// the member's own Mac or Windows PC, kept in his public GitHub repository.
// MVP's own video editing is off (lib/video-editing); the kit is shared in its
// place and is never sold as part of a plan. Its words follow the kit's README
// so a member reads the same thing on the page the link opens.
//
// No imports: the win-back email (lib/winback-email) and the TRYBE banner
// (components/trybe/VideoKitBanner) both read it.

export const VIDEO_KIT_URL = 'https://github.com/gominplanet/mvp-video-kit'
export const VIDEO_KIT_NAME = 'MVP Video Kit'

/** The link names where it goes: GitHub (CLAUDE.md, links say where they go). */
export const VIDEO_KIT_LINK_TEXT = 'Download the MVP Video Kit on GitHub'
export const VIDEO_KIT_SHORT_LINK_TEXT = 'Get it free on GitHub'

export const VIDEO_KIT_TITLE = 'Edit your brand videos with Claude Code, free'
export const VIDEO_KIT_LINE =
  'Drop your clips in a folder and paste the brand\u2019s brief. The kit writes the scripts from the footage you really have, cuts the video to the words, adds captions, titles and music, and checks it before you post. It makes B-roll ads and talking heads, or finishes a video you cut yourself.'

/** Said where a member reads it, so "free" is never misread: the kit costs
 *  nothing, Claude Code needs a paid Claude plan from Anthropic. */
export const VIDEO_KIT_FACTS: readonly { key: string; title: string; line: string }[] = [
  { key: 'where', title: 'On your own computer', line: 'A Mac (macOS 13 or newer) or a Windows 10 or 11 PC with about 5 GB free. It runs there, not inside MVP.' },
  { key: 'needs', title: 'Needs Claude Code', line: 'With a Claude Pro or Max plan, paid to Anthropic. The kit itself is free.' },
  { key: 'you', title: 'You stay in charge', line: 'You approve every script before anything is made, and nothing is ever posted for you.' },
  { key: 'updates', title: 'It keeps getting better', line: 'Type /update-kit in Claude Code for the newest version. Your footage, brands and videos stay as they are.' },
]

export const VIDEO_KIT_DOWNLOAD_HINT =
  'On GitHub, press the green Code button, then Download ZIP. No GitHub account needed. The setup guide inside takes about 15 minutes, and your first video about 30.'

/** The one-line form the banner folds to; it never goes away entirely. */
export const VIDEO_KIT_SMALL_LINE = 'MVP Video Kit: edit your brand videos with Claude Code on your own computer, free.'

/** Where the banner remembers it was folded, per browser (a convenience only). */
export const VIDEO_KIT_BANNER_KEY = 'mvp-video-kit-banner'

// ── THE MVP HORIZONTAL VIDEO KIT (Seb, 2026-12-20) ─────────────────────────
// "This is what's going to replace any form of editing for YouTube videos and
// Amazon videos as well. So have this available to any paying MVP Pro
// affiliate." The partner of the kit above: 16:9 product reviews for YouTube
// and Amazon, edited with Claude Code on the member's own computer. Shown
// inside MVP to Pro members (and the team) only: on the dashboard, its own
// page (/video-kit), the Make videos menu, the closed Review Editor and Dead
// Space pages, Drop and Bulk Amazon upload. Its words follow its README.

export interface VideoKitInfo {
  key: 'vertical' | 'horizontal'
  url: string
  name: string
  linkText: string
  shortLinkText: string
  title: string
  line: string
  facts: readonly { key: string; title: string; line: string }[]
  downloadHint: string
  smallLine: string
  bannerKey: string
  /** Said above the title: where the kit comes from. */
  tag: string
}

export const HORIZONTAL_KIT_URL = 'https://github.com/gominplanet/mvp-horizontal-video-kit'

/** What the kit does, one line each, as its README lists it. */
export const HORIZONTAL_KIT_DOES: readonly { title: string; line: string }[] = [
  { title: 'Cuts the mistakes', line: 'Stumbles, restarts and dead air go, and your way of talking stays. Every cut lands in a real pause, so no word is clipped.' },
  { title: 'Opens with your disclosure', line: 'PRODUCT PROVIDED in exchange for review, your own words, or nothing.' },
  { title: 'Adds small title cards', line: 'Three to five facts, checked against the product\u2019s page, bottom left and away from your face.' },
  { title: 'Evens out colour and sound', line: 'A light, natural grade and the same loudness in every video.' },
  { title: 'Makes three thumbnails', line: 'A real frame, bright and sharp, with a bold title. Your face is never changed.' },
  { title: 'Checks its own work', line: 'It listens again around every cut and looks for black frames, frozen picture and wrong loudness.' },
  { title: 'Adds your B-roll, if you ask', line: 'Your own close-ups, placed where you talk about what they show.' },
]

/** Said plainly, so no member expects them: the kit's README says the same. */
export const HORIZONTAL_KIT_NOT_YET = 'Not in this version: captions and music.'

export const HORIZONTAL_KIT: VideoKitInfo = {
  key: 'horizontal',
  url: HORIZONTAL_KIT_URL,
  name: 'MVP Horizontal Video Kit',
  linkText: 'Download the MVP Horizontal Video Kit on GitHub',
  shortLinkText: 'Get it on GitHub',
  title: 'Edit your YouTube and Amazon reviews with Claude Code',
  line: 'Talk to the camera about a product, drop the clip in a folder and give Claude the product\u2019s name and ASIN. You get a clean 16:9 review for Amazon or YouTube, and three thumbnails.',
  facts: [
    { key: 'where', title: 'On your own computer', line: 'A Mac (macOS 13 or newer) or a Windows 10 or 11 PC with about 5 GB free. Your footage stays there.' },
    { key: 'needs', title: 'Needs Claude Code', line: 'With a Claude Pro or Max plan, paid to Anthropic. The kit comes with MVP Affiliate Pro.' },
    { key: 'you', title: 'You stay in charge', line: 'Ask for changes in plain words, like “the cut at 0:18 sounds tight, put it back”. Nothing is ever posted for you.' },
    { key: 'updates', title: 'It keeps getting better', line: 'Say \u201cupdate the kit\u201d in Claude Code for the newest version. Your footage, edits and videos stay as they are.' },
  ],
  downloadHint: 'On GitHub, press the green Code button, then Download ZIP. No GitHub account needed. Follow the setup guide inside once, then the quick start for your first review.',
  smallLine: 'MVP Horizontal Video Kit: edit your YouTube and Amazon reviews with Claude Code on your own computer.',
  bannerKey: 'mvp-horizontal-kit-banner',
  tag: 'with MVP Affiliate Pro',
}

export const VERTICAL_KIT: VideoKitInfo = {
  key: 'vertical',
  url: VIDEO_KIT_URL,
  name: VIDEO_KIT_NAME,
  linkText: VIDEO_KIT_LINK_TEXT,
  shortLinkText: VIDEO_KIT_SHORT_LINK_TEXT,
  title: VIDEO_KIT_TITLE,
  line: VIDEO_KIT_LINE,
  facts: VIDEO_KIT_FACTS,
  downloadHint: VIDEO_KIT_DOWNLOAD_HINT,
  smallLine: VIDEO_KIT_SMALL_LINE,
  bannerKey: VIDEO_KIT_BANNER_KEY,
  tag: 'free from MVP Affiliate',
}

/** Who MVP shows the horizontal kit to: a Pro member (their free week
 *  included) and the team. Takes the tier as a string so this file keeps no
 *  imports. */
export function horizontalKitFor(tier: string | null | undefined): boolean {
  return tier === 'pro' || tier === 'admin'
}
