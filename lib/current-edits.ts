// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CURRENT EDITS (Seb, 2026-12-02: "I just finished creating on the phone all
// of my talking head and B-roll ... why would I have to click on Video Builder
// and then the brand and then the product all over again if I've already done
// that on the phone? ... a submenu says current edits, maybe with a little
// notification number"). The sets with something from the phone the computer
// has not used yet: parts recorded with the teleprompter, a whole take MVP cut
// into parts, B-roll clips (lib/voice-split CutJob, phone: true, until used or
// kept PHONE_TAKE_KEEP_MS). One line per set, opened at the Make step.
//
// Pure, so it is tested (scripts/test-current-edits.ts).

import { phoneTakes, CUT_STALE_MS, PHONE_TAKE_KEEP_MS, type CutJob } from './voice-split'

export interface ProjectLite { id: string; brand_id: string; brand_name: string | null; product: string; video_type: string | null; scripts: unknown; updated_at: string }

export interface EditSet {
  projectId: string
  brandId: string
  brandName: string
  product: string
  videoType: 'talking' | 'voiceover'
  hasScript: boolean
  hooks: number
  bodies: number
  ctas: number
  broll: number
  /** Recordings and clip batches sent from the phone, waiting. */
  takes: number
  /** A whole take MVP is still cutting into parts. */
  cutting: boolean
  /** When the latest thing came from the phone. */
  latestAt: string
  /** When the oldest waiting thing stops being kept. */
  keepUntil: string
}

const t = (iso: string) => { const x = Date.parse(iso); return Number.isFinite(x) ? x : 0 }

/** Every set with phone work waiting, the latest first. Sets not found among
 *  the creator's own projects are left out. Pure. */
export function currentEdits(jobs: Array<{ id: string; job: CutJob }>, projects: ProjectLite[], now = Date.now()): EditSet[] {
  const byId = new Map(projects.map((p) => [p.id, p]))
  const waiting = phoneTakes(jobs, now).filter(({ job }) => !(job.state === 'cutting' && now - t(job.at) > CUT_STALE_MS))
  const out = new Map<string, EditSet>()
  for (const { job } of waiting) {
    const p = byId.get(job.projectId)
    if (!p) continue
    let e = out.get(p.id)
    if (!e) {
      e = { projectId: p.id, brandId: p.brand_id, brandName: p.brand_name || 'A brand', product: p.product, videoType: p.video_type === 'voiceover' ? 'voiceover' : 'talking',
        hasScript: !!p.scripts && typeof p.scripts === 'object', hooks: 0, bodies: 0, ctas: 0, broll: 0, takes: 0, cutting: false, latestAt: job.at, keepUntil: new Date(t(job.at) + PHONE_TAKE_KEEP_MS).toISOString() }
      out.set(p.id, e)
    }
    e.takes++
    if (t(job.at) > t(e.latestAt)) e.latestAt = job.at
    const until = t(job.at) + PHONE_TAKE_KEEP_MS
    if (until < t(e.keepUntil)) e.keepUntil = new Date(until).toISOString()
    if (job.state === 'cutting') { e.cutting = true; continue }
    for (const part of job.parts) {
      if (!part.url) continue
      if (part.kind === 'hook') e.hooks++
      else if (part.kind === 'body') e.bodies++
      else if (part.kind === 'cta') e.ctas++
      else if (part.kind === 'broll') e.broll++
    }
  }
  return [...out.values()].sort((a, b) => t(b.latestAt) - t(a.latestAt))
}

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`

/** What waits in a set, in words. Pure. */
export function editWords(e: EditSet): string {
  const bits: string[] = []
  if (e.hooks) bits.push(n(e.hooks, 'hook', 'hooks'))
  if (e.bodies) bits.push(n(e.bodies, 'body', 'bodies'))
  if (e.ctas) bits.push(n(e.ctas, 'CTA', 'CTAs'))
  if (e.broll) bits.push(n(e.broll, 'B-roll clip', 'B-roll clips'))
  const list = bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}` : bits[0] ?? ''
  if (e.cutting) return list ? `${list} from your phone, and a take MVP is still cutting into parts` : 'A take from your phone that MVP is still cutting into parts'
  return list ? `${list} from your phone` : 'Something from your phone'
}

/** When it came and how long it is kept, in words. Pure. */
export function editWhen(e: EditSet, now = Date.now()): string {
  const ago = Math.max(0, now - t(e.latestAt))
  const mins = Math.round(ago / 60_000)
  const when = mins < 2 ? 'just now' : mins < 60 ? `${mins} minutes ago` : mins < 120 ? 'an hour ago' : mins < 48 * 60 ? `${Math.round(mins / 60)} hours ago` : `${Math.round(mins / 1440)} days ago`
  const until = new Date(t(e.keepUntil)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return `Sent ${when}. Kept until ${until}.`
}
