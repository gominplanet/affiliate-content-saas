// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS: ONE THING LIT UP AT A TIME (Seb, 2026-12-04: "i like these
// types of tours where things get highlighted and explained step by step.
// possible to achieve to help new users?"). The page goes dim, one part of it
// is ringed, and a card beside it says what it is: "2 of 9", Back, Next,
// Skip tour. components/tour/SpotlightTour draws it; this file holds the
// steps and the sums, pure and tested (scripts/test-spotlight-tour.ts).
//
// A step points at an element by its data-tour name. When the page has none
// of the names a step lists (a menu laid out the other way, a card a plan
// does not show), the step is left out, never pointed at nothing. A step
// with no target is a card in the middle of the screen (the welcome).

export interface TourStep {
  /** What to light up, the first one on the page wins; none for a card in
   *  the middle. A plain lowercase name ("do-next") is an element's data-tour
   *  name; anything else is a CSS selector (section[aria-label="Needs attention"]). */
  target?: string[]
  title: string
  body: string
}

/** The CSS selector for a target: a plain name is a data-tour name. Pure. */
export function tourSelector(target: string): string {
  return /^[a-z0-9-]+$/.test(target) ? `[data-tour="${target}"]` : target
}

/** Where the browser remembers that tours should not open by themselves. */
export const TOURS_OFF_KEY = 'mvp_tours_off'

export interface Tour { id: string; steps: TourStep[] }

/** Where the browser remembers a tour was seen or skipped. */
export const tourSeenKey = (id: string) => `mvp_tour_seen_${id}`

/** A new account sees a tour by itself this many days after it was made. */
export const TOUR_NEW_DAYS = 14

/** Made within TOUR_NEW_DAYS. An account whose date is not known is not new
 *  (it never opens on someone by surprise). Pure. */
export function isNewAccount(createdAt: string | null | undefined, now = Date.now()): boolean {
  const t = createdAt ? Date.parse(createdAt) : NaN
  return Number.isFinite(t) && now - t >= 0 && now - t < TOUR_NEW_DAYS * 86_400_000
}

/** The steps this page can show: each with the first of its names found, a
 *  step whose names are all missing left out, and a name already lit by an
 *  earlier step not lit twice. Pure. */
export function resolveSteps(steps: TourStep[], has: (name: string) => boolean): Array<TourStep & { at: string | null }> {
  const used = new Set<string>()
  const out: Array<TourStep & { at: string | null }> = []
  for (const s of steps) {
    if (!s.target?.length) { out.push({ ...s, at: null }); continue }
    const at = s.target.find((n) => has(n) && !used.has(n))
    if (!at) continue
    used.add(at)
    out.push({ ...s, at })
  }
  return out
}

export interface Box { top: number; left: number; width: number; height: number }
export interface CardPlace { top: number; left: number; side: 'below' | 'above' | 'right' | 'left' | 'over'; arrowX: number; /** Where the arrow sits on a card beside the part. */ arrowY: number }

/** Where the card goes for a lit box: below it when there is room, else
 *  above, else beside it (right, then left: a tall menu), else over the
 *  bottom of the screen; never off the screen; the arrow at the middle of
 *  the box. Pure. */
export function placeCard(box: Box, card: { width: number; height: number }, view: { width: number; height: number }, gap = 14, edge = 12): CardPlace {
  const left = Math.min(Math.max(edge, box.left + box.width / 2 - card.width / 2), Math.max(edge, view.width - card.width - edge))
  const arrowX = Math.min(Math.max(22, box.left + box.width / 2 - left), card.width - 22)
  const below = box.top + box.height + gap
  if (below + card.height <= view.height - edge) return { top: below, left, side: 'below', arrowX, arrowY: 0 }
  const above = box.top - gap - card.height
  if (above >= edge) return { top: above, left, side: 'above', arrowX, arrowY: 0 }
  // Beside it, level with the middle of the part that shows on screen.
  const shownTop = Math.max(box.top, 0), shownBottom = Math.min(box.top + box.height, view.height)
  const mid = (shownTop + shownBottom) / 2
  const top = Math.min(Math.max(edge, mid - card.height / 2), Math.max(edge, view.height - card.height - edge))
  const arrowY = Math.min(Math.max(22, mid - top), card.height - 22)
  const right = box.left + box.width + gap
  if (right + card.width <= view.width - edge) return { top, left: right, side: 'right', arrowX: 0, arrowY }
  const leftSide = box.left - gap - card.width
  if (leftSide >= edge) return { top, left: leftSide, side: 'left', arrowX: 0, arrowY }
  return { top: Math.max(edge, view.height - card.height - edge), left, side: 'over', arrowX, arrowY: 0 }
}

// ── TRYBE's home, for a new member ───────────────────────────────────────
// Only what every plan has, said plainly (sales copy claims only what MVP does).

export const TRYBE_HOME_TOUR: Tour = {
  id: 'trybe-home-v1',
  steps: [
    { title: 'Welcome to TRYBE on MVP', body: 'A one minute look at where everything is. Next and Back move through it, and Skip tour closes it.' },
    { target: ['your-week'], title: 'Your week, in one line', body: 'What changed for your brands this week, the best bets MVP found for you, replies waiting and messages ready to send. Press any part to open it.' },
    { target: ['home-tiles'], title: 'Your money at a glance', body: 'What is coming to you from TRYBE, what you earned in the last 7 days against the 7 before, your last 30 days a day, and how many of your videos brands approved. Press any card to open it. Under it: what needs you, your brands’ pay changes and where to focus.' },
    { target: ['do-next'], title: 'Do this next', body: 'The one thing that matters most right now: a sample video close to its date, a brand waiting on your reply, an invite. Its button opens the page that deals with it.' },
    { target: ['nav-home'], title: 'Deadlines and invites', body: 'Under Home: every sample video you owe with its due date and your sample score, and the brands that invited you. A red number means something waits.' },
    { target: ['nav-find', 'nav-get'], title: 'Find brands', body: 'Search every brand on TRYBE, ranked for your channel, and ask the ones you like to work with you, in your own words.' },
    { target: ['nav-messages', 'nav-get'], title: 'Messages', body: 'Brand replies, requests ready to send and the ones you sent. The red number is replies waiting on you.' },
    { target: ['nav-videos', 'nav-make'], title: 'Videos', body: 'Write the scripts for a brand, upload your videos to TRYBE and see where each one stands.' },
    { target: ['nav-earnings', 'nav-track'], title: 'Earnings', body: 'What you earned on TRYBE, by brand, and how your videos do as ads.' },
    { target: ['tour-again'], title: 'See this again any time', body: 'Press Take the tour and it starts over.' },
  ],
}
