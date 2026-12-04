// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DO THIS NEXT, AND YOUR WEEK IN ONE LINE (Seb, 2026-12-04, after seeing
// TrybeDaily's new home: "yes to Do this next and the Your week line").
//
// Do this next: the one thing that matters most right now, from what MVP
// already reads for the home, then the two after it. A sample video close to
// its date comes first (the sample score brands see), then brand chats
// waiting, brands that invited you, samples to film, requests ready to send,
// and your best bet to ask. Each one names the brand and opens the page that
// deals with it. A count MVP could not read is never a step (null is not 0),
// so "all caught up" is only said when everything was read and nothing waits.
//
// Your week: how many of your brands changed this week and how many best bets
// MVP found for you, each one jumping to its list on the home.
// Pure, tested (scripts/test-trybe-next-step.ts).

export type NextTab = 'deadlines' | 'inbox' | 'invites' | 'week' | 'queue' | 'find'
export type NextTone = 'late' | 'soon' | 'warm' | 'calm'

export interface NextStep {
  key: string
  title: string
  line: string
  cta: string
  tab: NextTab
  tone: NextTone
}

export interface NextInput {
  /** The sample video owed soonest (TRYBE's date when Deadlines read it), days left (negative when late). */
  soonest: { brand: string; product: string; days: number } | null
  /** Sample videos late or due within 3 days, the soonest included. */
  urgent: number
  /** Brands inviting you on TRYBE; null when not read. */
  invites: number | null
  /** Brand chats waiting; null when the inbox was not read. */
  unread: number | null
  /** Samples here and not filmed; null when not read. */
  toFilm: number | null
  /** Requests written and ready to send. */
  queue: number
  /** Your best bet not on your list yet. */
  bestBet: { name: string } | null
}

const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`

/** "video due in 3 days", "video due today", "video 2 days late". Pure. */
export function dueWords(days: number): string {
  if (days < 0) return `video ${n(-days, 'day')} late`
  if (days === 0) return 'video due today'
  return `video due in ${n(days, 'day')}`
}

/** Every step that applies, most important first. Pure. */
export function nextSteps(x: NextInput): NextStep[] {
  const out: NextStep[] = []
  const s = x.soonest
  const urgentDue = s && s.days <= 3
  if (s && urgentDue) {
    const more = Math.max(0, x.urgent - 1)
    out.push({
      key: 'due', tone: s.days <= 0 ? 'late' : 'soon', tab: 'deadlines', cta: 'Open Deadlines',
      title: `${s.brand}: ${dueWords(s.days)}`,
      line: `${s.product}. ${more ? `${n(more, 'more sample video')} ${more === 1 ? 'is' : 'are'} late or due within 3 days.` : 'Sending it on time keeps your sample score up.'}`,
    })
  }
  if (x.unread != null && x.unread > 0) out.push({ key: 'chats', tone: 'warm', tab: 'inbox', cta: 'Open the inbox', title: `${n(x.unread, 'brand chat')} waiting`, line: 'Answer while they are interested.' })
  if (x.invites != null && x.invites > 0) out.push({ key: 'invites', tone: 'warm', tab: 'invites', cta: 'See the invites', title: `${n(x.invites, 'brand')} invited you`, line: 'The warmest leads you have: they asked first.' })
  if (s && !urgentDue) out.push({ key: 'due-later', tone: 'calm', tab: 'deadlines', cta: 'Open Deadlines', title: `${s.brand}: ${dueWords(s.days)}`, line: `${s.product}. Film it now and it is done before it is urgent.` })
  else if (!s && x.toFilm != null && x.toFilm > 0) out.push({ key: 'film', tone: 'calm', tab: 'week', cta: 'Plan them', title: `${n(x.toFilm, 'sample')} here to film`, line: 'Plan them on This week.' })
  if (x.queue > 0) out.push({ key: 'queue', tone: 'calm', tab: 'queue', cta: 'Send them', title: `${n(x.queue, 'request')} ready to send`, line: 'Written in your words, waiting for SCOUT.' })
  if (x.bestBet) out.push({ key: 'bet', tone: 'calm', tab: 'find', cta: 'Find brands', title: `Send ${x.bestBet.name} a request`, line: 'Your best bet this week, not on your list yet.' })
  return out
}

/** The step to show when nothing waits: caught up only when everything was
 *  read, else where to look. Pure. */
export function restStep(x: Pick<NextInput, 'unread' | 'invites' | 'toFilm'>): NextStep {
  const allRead = x.unread != null && x.invites != null && x.toFilm != null
  return allRead
    ? { key: 'rest', tone: 'calm', tab: 'find', cta: 'Find brands', title: 'You are all caught up', line: 'Nothing waits for you. A good time to find new brands.' }
    : { key: 'rest', tone: 'calm', tab: 'find', cta: 'Find brands', title: 'Nothing urgent that MVP can see', line: 'Part of your TRYBE was not read yet, so there may be more than this.' }
}

/** "7 of your brands changed, 3 best bets for you", or null when there is
 *  nothing to say. Pure. */
export function yourWeek(changes: Array<{ brand_id: string }>, picks: number): { brands: number; picks: number } | null {
  const brands = new Set(changes.map((c) => c.brand_id)).size
  return brands || picks ? { brands, picks } : null
}
