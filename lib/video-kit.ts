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
