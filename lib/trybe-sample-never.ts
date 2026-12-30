// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A SAMPLE THAT NEVER CAME (Seb, with his Deadlines page: "we also need a way
// to let the system know that the item was NEVER received and to forget about
// it or to remind the brand about never sending it").
//
// TRYBE keeps a video owed for every sample it calls delivered, so one that
// never reached the creator sat on Deadlines as late for good. The creator
// now says so, and picks one of two things:
//   REMIND THE BRAND  a note is written and their chat opens; they read it
//                     and press Send themselves. The sample stays listed.
//   FORGET IT         it comes off Deadlines, Samples, This week and the
//                     alerts on MVP, kept as received_by 'never' on its row,
//                     so reading TRYBE again cannot bring it back. It can be
//                     brought back from the Never came list.
//
// WHAT MVP CANNOT DO, AND SAYS: TRYBE's own sample score still counts it
// until the brand cancels the request. Only the brand can do that, which is
// why the reminder asks for it. Pure, no imports.

export const NEVER = 'never'

type Named = { brand_name: string; product: string }

/** One key per brand and product, the same however each page spells it. */
export function neverKey(brand: string, product: string): string {
  const n = (t: string) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return `${n(brand)}|${n(product)}`
}

/** The list split in two: the samples every page shows, and the forgotten ones. */
export function splitNever<T extends { received_by?: string | null }>(rows: T[]): { samples: T[]; never: T[] } {
  const samples: T[] = [], never: T[] = []
  for (const r of rows) (r && r.received_by === NEVER ? never : samples).push(r)
  return { samples, never }
}

/** The keys of the forgotten ones, to leave them out of what TRYBE sends. */
export function neverKeys(never: Named[]): Set<string> {
  return new Set(never.map((r) => neverKey(r.brand_name, r.product)))
}

/** Whether TRYBE's sample (brand and product) is one the creator forgot. */
export function isForgotten(keys: Set<string>, brand: string | null | undefined, product: string | null | undefined): boolean {
  return keys.size > 0 && keys.has(neverKey(brand || '', product || ''))
}

/** The filter that leaves forgotten samples out of a query on trybe_samples. */
export const NOT_NEVER = 'received_by.is.null,received_by.neq.never'

/** The note to the brand, in the creator's voice. Never about pay. */
export function neverCameNote(brand: string, product: string): string {
  return `Hi ${brand} team! The ${product} sample never reached me, and TRYBE still shows a video owed for it. Could you send it again, or cancel the sample request on your side if it is not coming? I would love to film it once it is here. Thank you!`
}

/** What forgetting does and does not do, said before the press. */
export const FORGET_WORDS = 'Forget it takes this sample off your Deadlines, Samples and This week on MVP. TRYBE still counts it against your sample score until the brand cancels the request, so remind the brand first if you have not.'

/** Said after it is forgotten. */
export function forgottenWords(brand: string, product: string): string {
  return `Forgotten: ${product} from ${brand}. It is off your lists on MVP. TRYBE still counts it until ${brand} cancels the request.`
}
