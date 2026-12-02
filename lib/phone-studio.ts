// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MAKING A VIDEO SET FROM THE PHONE (Seb, 2026-12-02: "if someone's on their
// phone, they are on MVP with TRYBE, and they select their brand, they select
// their item, they get, if they want, a script. The script is teleprompted.
// They can record their vocals one by one or in one go ... then send it to
// MVP. And then right after that, they can do their B-roll").
//
// The phone has no SCOUT, so its brands are the ones MVP already keeps: the
// member's TRYBE samples (as SCOUT read them on the computer), the brands
// whose rules MVP has read, and the sets already made. Parts recorded one by
// one are kept as they are (each is already its part), waiting for the
// computer's columns like a recording sent from the phone.
//
// Pure, so it is tested (scripts/test-teleprompter.ts).

export interface PhoneBrand {
  id: string
  name: string
  /** Products to pick, samples still to film first. */
  products: Array<{ name: string; due: string | null; estimated: boolean; sample: boolean }>
  /** MVP has read this brand's rules, so it can write scripts here. */
  rules: boolean
  /** The latest thing that happened with the brand, for the order. */
  last: string
}

type SampleRow = { brand_id: string | null; brand_name: string | null; product: string | null; due_at?: string | null; due_estimated?: boolean | null; submitted_at?: string | null; created_at?: string | null }
type RulesRow = { brand_id: string | null; brand_name: string | null; built_at?: string | null; updated_at?: string | null }
type SetRow = { brand_id: string | null; brand_name: string | null; product: string | null; updated_at?: string | null }

const BRAND_ID = /^[A-Za-z0-9_-]{4,80}$/
const clean = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const t = (iso: string | null | undefined) => { const x = Date.parse(String(iso || '')); return Number.isFinite(x) ? x : 0 }

/** The brands the phone offers: samples still to film first (soonest due),
 *  then the brands most recently worked on. Pure. */
export function brandsForPhone(samples: SampleRow[], rules: RulesRow[], sets: SetRow[]): PhoneBrand[] {
  const by = new Map<string, PhoneBrand & { dueAt: number }>()
  const get = (id: string | null, name: string | null) => {
    if (!id || !BRAND_ID.test(id)) return null
    let b = by.get(id)
    if (!b) { b = { id, name: clean(name, 120) || 'A brand', products: [], rules: false, last: '', dueAt: Infinity }; by.set(id, b) }
    else if (!b.name || b.name === 'A brand') b.name = clean(name, 120) || b.name
    return b
  }
  const addProduct = (b: PhoneBrand, name: string, due: string | null, sample: boolean, estimated = false) => {
    const n = clean(name, 160)
    if (!n) return
    const had = b.products.find((p) => p.name.toLowerCase() === n.toLowerCase())
    if (had) { had.sample = had.sample || sample; if (due && (!had.due || t(due) < t(had.due))) { had.due = due; had.estimated = estimated }; return }
    b.products.push({ name: n, due, estimated: !!due && estimated, sample })
  }
  const touch = (b: PhoneBrand, iso: string | null | undefined) => { if (t(iso) > t(b.last)) b.last = String(iso) }
  for (const s of samples) {
    const b = get(s.brand_id, s.brand_name)
    if (!b) continue
    const open = !s.submitted_at
    addProduct(b, s.product || '', open ? s.due_at ?? null : null, open, s.due_estimated === true)
    touch(b, s.created_at)
    if (open && s.due_at && t(s.due_at) < b.dueAt) b.dueAt = t(s.due_at)
  }
  for (const r of rules) { const b = get(r.brand_id, r.brand_name); if (!b) continue; if (r.built_at) b.rules = true; touch(b, r.updated_at ?? r.built_at) }
  for (const p of sets) { const b = get(p.brand_id, p.brand_name); if (!b) continue; addProduct(b, p.product || '', null, false); touch(b, p.updated_at) }
  const list = [...by.values()]
  for (const b of list) b.products.sort((x, y) => (Number(y.sample) - Number(x.sample)) || (t(x.due) || Infinity) - (t(y.due) || Infinity))
  return list
    .sort((a, b) => (a.dueAt - b.dueAt) || (t(b.last) - t(a.last)) || a.name.localeCompare(b.name))
    .slice(0, 80)
    .map(({ dueAt: _d, ...b }) => b)
}

export type RecordedKind = 'hook' | 'body' | 'cta'
export interface RecordedPart { label: string; kind: RecordedKind; url: string; seconds: number | null; bytes: number; video: boolean }

/** Parts recorded one by one, as sent by the phone, checked: the creator's own
 *  uploads only, each named as a part, video upright. The reason when not. Pure. */
export function recordedParts(raw: unknown, isOwn: (url: string) => boolean): { parts: RecordedPart[] } | { error: string } {
  const list = (Array.isArray(raw) ? raw : []).slice(0, 40) as Array<Record<string, unknown>>
  const parts: RecordedPart[] = []
  const seen = new Set<string>()
  for (const c of list) {
    const url = typeof c.url === 'string' ? c.url : ''
    if (!isOwn(url)) return { error: 'A part is not one of your uploads. Record it again.' }
    const kind = c.kind === 'hook' || c.kind === 'body' || c.kind === 'cta' ? c.kind : null
    const label = typeof c.label === 'string' && /^[A-Za-z]{1,3}\d{1,3}$/.test(c.label) ? c.label.toUpperCase() : ''
    if (!kind || !label) return { error: 'A part has no name. Record it again.' }
    if (seen.has(label)) continue
    seen.add(label)
    const w = Number(c.width), h = Number(c.height)
    const video = c.video === true
    if (video && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w > h) return { error: `${label} was filmed sideways. The Video Builder takes upright 9:16 video only: hold the phone upright and film it again.` }
    const secs = Number(c.seconds)
    parts.push({ label, kind, url, video, seconds: Number.isFinite(secs) && secs > 0 ? Math.round(secs * 10) / 10 : null, bytes: Math.max(0, Number(c.bytes) || 0) })
  }
  if (!parts.length) return { error: 'No part to keep.' }
  return { parts }
}

/** What the computer's banner calls a set of parts recorded one by one. Pure. */
export function recordedName(parts: Array<{ label: string }>): string {
  return `Recorded one by one: ${parts.map((p) => p.label).join(', ')}`.slice(0, 120)
}
