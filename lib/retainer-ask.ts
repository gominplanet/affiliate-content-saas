// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE RETAINER QUESTION IN THE MESSAGES THAT GO TO MANY BRANDS (Seb,
// 2026-12-17: "retainers is what creators that have been making videos for
// brands after a while will want to be able to ask about to different brands.
// So I just want to make sure that our messaging technique, messaging format
// has that option so we can send that out").
//
// Same rule as Sales tracking's one-brand ask (lib/brand-deals): ask, no
// amounts. The brand says its terms; the member may say how many videos a
// month they could commit to, and that number is the only commitment the
// message makes. Used by Reconnect (app/api/cc/reconnect, the nightly message
// to Creator Connections brands) and by Message Brand, one brand or many
// (app/api/campaigns/outreach). Pure, so it is tested without a database.

/** The most videos a month a member can say they could commit to. */
export const RETAINER_COMMIT_MAX = 60

/** The videos a month the member typed, as a whole number from 1 to
 *  RETAINER_COMMIT_MAX, or null when left empty or not a number. */
export function retainerCommit(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 1 && n <= RETAINER_COMMIT_MAX ? n : null
}

/** What a writer is told to ask. It names no amount itself, so a writer has
 *  none to copy. */
export function retainerAsk(commit: number | null): string {
  const c = retainerCommit(commit)
  // Seb, 2026-12-17: "asking plain and simply if they are interested in working with a retainer with us".
  return 'ask whether the brand would be interested in working with the creator on a monthly retainer, where the creator commits to a set number of videos a month, and how it would work on their side (how many videos a month, and the terms); '
    + 'never name an amount, a rate, a fee, a budget or a price for it, and let the brand say the terms'
    + (c ? `; say the creator could commit to ${c} ${c === 1 ? 'video' : 'videos'} a month` : '')
}

/** The first amount of money or percent a text names ("$500", "300 dollars",
 *  "€200", "1,000 USD", "20%"), or null. A count of videos is not an amount. */
export function amountIn(text: string): string | null {
  const s = String(text || '')
  const m = s.match(/[$€£]\s?\d[\d,.]*(?:\s?[kK]\b)?/)
    || s.match(/\b\d[\d,.]*\s?(?:k\s)?(?:usd|dollars?|bucks|euros?|pounds?|gbp|eur)\b/i)
    || s.match(/\b\d+(?:[.,]\d+)?\s?(?:%|percent\b)/i)
  return m ? m[0].trim() : null
}

/** Whether a written message carries the retainer question at all. */
export const mentionsRetainer = (text: string) => /\bretainers?\b/i.test(String(text || ''))
