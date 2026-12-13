// THE LOOK, ONE PART AT A TIME (Seb, 2026-12-13: "make it easier to
// understand as far as editing the look"). The look editor showed every
// choice at once, five groups in one long column. Now it shows the parts as
// tiles, each with its name and how it is set right now ("Top left", "Off",
// "Written by MVP"), and only the part picked below them. The summary on the
// page opens the editor on the part its Change link is beside.
//
// Pure: the page draws these, the checks read them.

import { POSITION_WORDS, TITLE_LOOK_WORDS, cleanSettings, type EditSettings, type VideoKind } from '@/lib/review-edit'

export type LookPart = 'editing' | 'logo' | 'title' | 'callouts' | 'pictures'

export interface LookPartView { key: LookPart; name: string; state: string }

const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)

/** The parts of the look for this kind of video (kind null: the look every
 *  new video starts from), each with how it is set now. A TRYBE ad has no
 *  logo part: the brand runs it as its own ad. Pure. */
export function lookParts(s: EditSettings, kind: VideoKind | null): LookPartView[] {
  const ad = kind === 'trybe'
  const on = [
    s.broll && 'B-roll',
    s.smoothCuts !== false && 'smooth cuts',
    s.zooms && 'slow zooms',
    s.color && 'colour boost',
    kind !== 'review' && s.captions && (kind === null ? 'captions on ads' : 'captions'),
  ].filter(Boolean) as string[]
  const editing = on.length ? on.join(', ') : 'Plain cuts only'
  const t = s.title
  const cl = s.calloutLook ?? cleanSettings(s).calloutLook
  const pics = s.pictures.filter((p) => p.on).length
  const parts: LookPartView[] = [
    { key: 'editing', name: 'Editing', state: editing.charAt(0).toUpperCase() + editing.slice(1) },
    ...(ad ? [] : [{ key: 'logo' as const, name: 'Logo', state: !s.logo ? 'None added' : !s.logo.on ? 'Off' : POSITION_WORDS[s.logo.position] }]),
    { key: 'title', name: ad ? 'Hook on screen' : 'Title', state: !t.on ? 'Off' : t.text ? `“${short(t.text, 22)}”` : 'Written by MVP' },
    { key: 'callouts', name: 'Product titles', state: `${TITLE_LOOK_WORDS[cl.look]}, ${cl.color}` },
    { key: 'pictures', name: 'Pictures', state: pics ? `${pics} on` : 'None' },
  ]
  return parts
}

/** The part to show: the one asked for, or Editing when this kind of video
 *  has no such part. Pure. */
export function shownPart(parts: LookPartView[], want: LookPart | null | undefined): LookPart {
  return want && parts.some((p) => p.key === want) ? want : 'editing'
}
