// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SAVE BRAND INFO TO MEMORY (Seb, 2026-12-02: "Then let's just have a button
// that sends to memory all the brand's information. Just have it sent to
// memory for later use."). One press on the computer, where SCOUT can read
// TRYBE: for each brand the creator works with, its brief on TRYBE, the brief
// document, its chat with them and what they sent, kept by MVP
// (trybe_brand_rules, action remember) for the phone and every script writer
// (lib/brand-direction). Which brands, and what each line on screen says.
//
// Pure, so it is tested (scripts/test-brand-memory.ts).

import type { PhoneBrand } from './phone-studio'

/** The most brands one press reads (each is a few reads of TRYBE through SCOUT). */
export const MEMORY_MAX = 40
/** Brands worked on within this many days are read; samples still to film always. */
export const MEMORY_DAYS = 60
/** Where this computer keeps when it last saved (a convenience only). */
export const MEMORY_KEY = 'mvp.trybe.brandMemory.v1'

/** The brands to read: every one with a sample still to film, then the ones
 *  worked on lately, in the phone's order; how many were left out. Pure. */
export function brandsToRemember(brands: PhoneBrand[], now: number, max = MEMORY_MAX): { pick: Array<{ id: string; name: string }>; left: number } {
  const recent = (b: PhoneBrand) => { const t = Date.parse(b.last || ''); return Number.isFinite(t) && now - t <= MEMORY_DAYS * 86_400_000 }
  const want = brands.filter((b) => b.products.some((p) => p.sample) || recent(b))
  return { pick: want.slice(0, max).map((b) => ({ id: b.id, name: b.name })), left: Math.max(0, want.length - max) }
}

export interface MemoryResult {
  id: string
  name: string
  /** The brief on the brand's TRYBE page: saved, none there, or not read. */
  brief: 'saved' | 'none' | 'failed'
  briefWhy?: string | null
  /** A brief document link was on the page. */
  doc?: boolean
  /** The chat: the brand's messages saved, no chat found, or not read. */
  chat: { messages: number; latestAt: number | null } | 'none' | 'failed'
  chatWhy?: string | null
  /** MVP kept it (the save answered). */
  saved: boolean
  error?: string | null
  linksWaiting?: string | null
}

const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** One brand's line: what was saved, or why not, never silence. Pure. */
export function memoryLine(r: MemoryResult): { tone: 'ok' | 'warn' | 'bad'; text: string } {
  if (!r.saved) return { tone: 'bad', text: `Not saved: ${r.error || 'MVP did not answer'}.` }
  const bits: string[] = []
  if (r.brief === 'saved') bits.push(r.doc ? 'Brief and its document saved' : 'Brief saved')
  else if (r.brief === 'none') bits.push('No brief on their TRYBE page')
  else bits.push(`Brief not read (${r.briefWhy || 'SCOUT could not read their page'})`)
  const c = r.chat
  if (c === 'none') bits.push('no chat with them on TRYBE yet')
  else if (c === 'failed') bits.push(`chat not read (${r.chatWhy || 'SCOUT could not read it'})`)
  else if (c.messages === 0) bits.push('no messages from them in your chat yet')
  else bits.push(`${c.messages} ${c.messages === 1 ? 'message' : 'messages'} from them saved${c.latestAt ? ` (latest ${day(c.latestAt)})` : ''}`)
  const text = `${bits.join(', ')}.${r.linksWaiting ? ` ${r.linksWaiting}` : ''}`
  const got = r.brief === 'saved' || (typeof c === 'object' && c.messages > 0)
  const failed = r.brief === 'failed' || c === 'failed'
  return { tone: failed ? (got ? 'warn' : 'bad') : got ? 'ok' : 'warn', text }
}

/** The sentence over the list. Pure. */
export function memorySummary(results: MemoryResult[], left: number, stopped: boolean): { tone: 'ok' | 'warn' | 'bad'; text: string } {
  if (!results.length) return { tone: 'warn', text: stopped ? 'Stopped before any brand was saved.' : 'No brands to save yet: they show here once you have a sample, rules or a video set for them.' }
  const lines = results.map(memoryLine)
  const good = lines.filter((l) => l.tone === 'ok').length
  const bad = lines.filter((l) => l.tone === 'bad').length
  const head = `${stopped ? 'Stopped. ' : ''}Saved for ${good} of ${results.length} ${results.length === 1 ? 'brand' : 'brands'}.`
  const tail = `${bad ? ` ${bad} could not be saved: see below.` : ''}${left ? ` ${left} older ${left === 1 ? 'brand was' : 'brands were'} left out.` : ''} Your phone and every script writer use what was saved.`
  return { tone: bad ? (good ? 'warn' : 'bad') : good === results.length ? 'ok' : 'warn', text: `${head}${tail}` }
}

/** What this computer remembers about the last press, read safely. Pure. */
export function readLastSaved(raw: string | null): { at: string; brands: number } | null {
  try {
    const o = JSON.parse(String(raw || '')) as { at?: unknown; brands?: unknown }
    return typeof o.at === 'string' && Number.isFinite(Date.parse(o.at)) && typeof o.brands === 'number' ? { at: o.at, brands: o.brands } : null
  } catch { return null }
}
