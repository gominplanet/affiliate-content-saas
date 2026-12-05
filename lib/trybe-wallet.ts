// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR TRYBE WALLET, ON MVP'S HOME (Seb, 2026-12-04: "Coming to you", after
// TrybeDaily's $0.00 from a refresh 51 days old). TRYBE's own wallet answer,
// GET /backend/api/creator/wallet/balance (Seb copied the address from
// TRYBE, 2026-12-05), read live through SCOUT (1.64.0):
//
//   { upcoming: { amount: 358.8, currency: 'usd' }, processing: { amount: 122.42, ... },
//     available: { amount: 38.74, ... }, total: { amount: 519.96, currency: 'USD' }, currencyContext: {...} }
//
// Said in TRYBE's own three words: Available (yours to pay out now),
// Processing (being paid out), Upcoming (earned, not paid yet).
// WHAT FAILURE LOOKS LIKE: an answer without the amounts is no wallet (null),
// and the tile says why, never $0.
// Pure, tested (scripts/test-trybe-wallet.ts).

export const WALLET_PATH = '/backend/api/creator/wallet/balance'

export interface Wallet {
  available: number | null
  processing: number | null
  upcoming: number | null
  /** TRYBE's own total; else the three added up when all three came. */
  total: number | null
  currency: string
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const amountOf = (v: unknown): number | null => {
  const n = isObj(v) ? v.amount : v
  const x = typeof n === 'number' ? n : typeof n === 'string' && n.trim() ? Number(n) : NaN
  return Number.isFinite(x) ? Math.round(x * 100) / 100 : null
}

/** TRYBE's wallet answer, by its own names, in or out of a data wrapper. Pure. */
export function readWallet(json: unknown): Wallet | null {
  const root = isObj(json) && isObj(json.data) && ('available' in json.data || 'total' in json.data) ? json.data : json
  if (!isObj(root)) return null
  const available = amountOf(root.available), processing = amountOf(root.processing), upcoming = amountOf(root.upcoming)
  const given = amountOf(root.total)
  if (available == null && processing == null && upcoming == null && given == null) return null
  const parts = [available, processing, upcoming]
  const total = given ?? (parts.every((p) => p != null) ? Math.round((parts as number[]).reduce((s, p) => s + p, 0) * 100) / 100 : null)
  const cur = [root.total, root.available, root.upcoming].map((x) => (isObj(x) && typeof x.currency === 'string' ? x.currency : null)).find(Boolean)
  return { available, processing, upcoming, total, currency: (cur || 'USD').toUpperCase() }
}

/** $38.74, with cents only when there are any. Pure. */
export function money(n: number, currency = 'USD'): string {
  const sym = currency === 'USD' ? '$' : ''
  const s = Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return sym ? `${sym}${s}` : `${s} ${currency}`
}

/** The tile's line, in TRYBE's words: "$38.74 available, $122.42 processing,
 *  $358.80 upcoming". A part TRYBE did not send is left out. Pure. */
export function walletLine(w: Wallet): string {
  const two = (n: number) => (w.currency === 'USD' ? `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : money(n, w.currency))
  return [
    w.available != null ? `${two(w.available)} available` : null,
    w.processing != null ? `${two(w.processing)} processing` : null,
    w.upcoming != null ? `${two(w.upcoming)} upcoming` : null,
  ].filter(Boolean).join(', ')
}
