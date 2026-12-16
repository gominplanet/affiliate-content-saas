// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// VIDEO EDITING IS SWITCHED OFF (Seb, 2026-12-15: "Let's turn off anything
// that has to do with video editing. I think we're going to be sharing the
// Claude MVP kit instead. So let's turn off everything, even for Pro, anything
// that has to do with video editing. Anything else, uploads and all of that
// other stuff, still goes.").
//
// ONE SWITCH. While VIDEO_EDITING_OFF is true no member on any plan (Pro,
// TRYBE MVP Plus, TRYBE MVP Free, the legacy plans) can start an edit, that
// is, upload clips for MVP to cut into a finished video:
//
//   the Video Builder (TRYBE), with its looks, overlays, event packs, sound
//     effects, MVP's eyes, picture rules, long takes and music tracks
//   the Review Editor and Dead Space
//   editing from a TRYBE batch and the Edit Studio
//
// NOT EDITING, SO KEPT (Seb, 2026-12-16: "CTA burning, clip factory and all
// that, that's okay. We can keep all of that. What I want to take out is
// people uploading clips for video editing"): Clip Factory (Find moments,
// cutting, reframing, its burned in call to action), Live follow-up's clips,
// Drop's three clips, CTA Studio and Bulk Amazon upload's burned in call to
// action, and the QR burned into a YouTube video.
//
// DORMANT FOR EVERYONE, THE TEAM INCLUDED (Seb, 2026-12-16: "I want to make
// these features dormant for everybody. Don't delete the actual feature
// itself, just make it unaccessible from the website"). Admin accounts were
// let through on 2026-12-15; since 2026-12-16 no account is. The code of every
// tool stays as it was, so putting them back is this one word.
// lib/labs-preview reads the switch for the editing features it lists
// (EDITING_FEATURES there), lib/trybe-plan for the Video Builder, and the
// Review Editor's, the Video Builder's and the music routes ask
// videoEditingOpen.
//
// What stays for everyone: uploads (Drop, Bulk Amazon upload, TRYBE Upload,
// YouTube), Clip Factory and the rest above, the videos MVP already made
// (watch, download, send to TRYBE, remove), scripts, Brand scripts, thumbnails,
// Photobooth, Amazon Live prep, Co-Pilot and the rest of MVP. Videos already in
// line when the switch went off are finished, so no one is left with half a
// set. Pure.

export const VIDEO_EDITING_OFF: boolean = true

/** May this account start a video edit. No account while the switch is off,
 *  admin included. The tier is kept as an argument so every caller already
 *  asks per account, should a tier ever be let back in first. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function videoEditingOpen(tier: unknown): boolean {
  return !VIDEO_EDITING_OFF
}

/** The heading every closed editing page and refusal uses. */
export const VIDEO_EDITING_OFF_TITLE = 'Video editing is switched off'

/** What a member reads, on the page and from the server alike. It names no
 *  kit or date: say only what MVP does (CLAUDE.md). */
export const VIDEO_EDITING_OFF_WORDS = 'The Review Editor, Dead Space and the Video Builder are switched off in MVP for now, on every plan. Uploads, Clip Factory, scripts, thumbnails and everything else still work.'

/** Said where the videos already made are still listed. */
export const VIDEO_EDITING_OFF_KEPT = 'Videos MVP already made for you are kept here: you can still watch, download and send them.'

/** The code a refusal carries, so a page can tell it from an upgrade prompt. */
export const VIDEO_EDITING_OFF_CODE = 'video_editing_off'

/** The body of a refusal from any route that would start an edit. */
export function videoEditingOffBody(): { error: string; code: string; editingOff: true } {
  return { error: `${VIDEO_EDITING_OFF_TITLE}. ${VIDEO_EDITING_OFF_WORDS}`, code: VIDEO_EDITING_OFF_CODE, editingOff: true }
}

/** Said above a tool only where the switch is off and it is still shown,
 *  which no account is since 2026-12-16. Kept for a page that shows it. */
export const VIDEO_EDITING_TEAM_NOTE = 'Switched off on every plan (lib/video-editing).'
