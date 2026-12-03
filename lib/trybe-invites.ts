// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ACCEPTED, PENDING, DECLINED (Seb, 2026-10-08 upgrade 1). TRYBE's Discover
// Brands list (/backend/api/discovery/brands) carries, for the creator who is
// signed in, `hasPendingRequest` (they asked this brand and it has not
// answered) and `hasPendingInvite` (the brand invited them). Seen in MVP's
// copy of the list on 2026-10-08: both on every one of 6,115 entries.
//
// TRYBE has no accepted or declined flag there, so the rest is read with the
// inbox: a request no longer pending whose brand opened a chat was accepted;
// one no longer pending with no chat was declined or ran out. Without the
// inbox, a request no longer pending is left untagged rather than guessed.

export type RequestState = 'accepted' | 'pending' | 'declined'

export interface BrandFlags {
  brandId: string; name: string; pendingRequest: boolean; pendingInvite: boolean
  /** The entry's own id: the brand profile TRYBE's invite window reads (lib/trybe-invite-accept). */
  profileId?: string
  /** The open invite's id (TRYBE's inviteRequestId), when the entry carries it. */
  inviteId?: string
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const ID_OK = /^[A-Za-z0-9-]{6,80}$/

/** One page of Discover Brands: each brand's two flags, and how many pages
 *  TRYBE says there are (null when it does not say). */
export function readDiscoveryPage(json: unknown): { flags: BrandFlags[]; listed: number; totalPages: number | null } {
  const list = Array.isArray(json) ? json
    : isObj(json) ? (Array.isArray(json.data) ? json.data : Array.isArray(json.brands) ? json.brands : Array.isArray(json.items) ? json.items : [])
      : []
  const flags: BrandFlags[] = []
  for (const raw of list) {
    if (!isObj(raw)) continue
    const brand = isObj(raw.brand) ? raw.brand : null
    const brandId = str(raw.brandId ?? raw.brand_id ?? brand?.id)
    if (!brandId) continue
    // Seen on a brand profile (Seb's Chrome, 2026-12-03): id is the profile's,
    // inviteRequestId the open invite's; list entries carry the same fields.
    const profileId = str(raw.id), inviteId = str(raw.inviteRequestId)
    flags.push({
      brandId,
      name: str(brand?.name ?? brand?.brandName ?? raw.brandName ?? raw.name).slice(0, 120),
      pendingRequest: raw.hasPendingRequest === true,
      pendingInvite: raw.hasPendingInvite === true,
      ...(ID_OK.test(profileId) && profileId !== brandId ? { profileId } : {}),
      ...(raw.hasPendingInvite === true && ID_OK.test(inviteId) ? { inviteId } : {}),
    })
  }
  const pg = isObj(json) && isObj(json.pagination) ? json.pagination : null
  const totalPages = pg && Number(pg.totalPages) > 0 ? Number(pg.totalPages) : null
  return { flags, listed: list.length, totalPages }
}

/** Where a request MVP sent stands. Null when it cannot be told: the brand
 *  was not in the list read, or it is no longer pending and the inbox was
 *  not read, so accepted and declined cannot be told apart. */
export function requestState(flags: BrandFlags | undefined, chat: boolean | null): RequestState | null {
  if (!flags) return null
  if (flags.pendingRequest) return 'pending'
  if (chat === null) return null
  return chat ? 'accepted' : 'declined'
}

/** Accepted out of those TRYBE has answered (pending ones are not counted
 *  against the creator). Null until at least one has been answered. */
export function acceptRate(states: RequestState[]): number | null {
  const answered = states.filter(s => s !== 'pending')
  if (!answered.length) return null
  return Math.round(100 * answered.filter(s => s === 'accepted').length / answered.length)
}

/** Every page of TRYBE's brand list, read for the brands that invited the
 *  creator (the dashboard's own check, lib/trybe-alerts). `ask` is SCOUT's
 *  request (lib/extension-frame requestTrybeApi). Says how far it got: a read
 *  that stopped early is never "no invites". */
export async function readInvitePages(
  ask: (method: 'GET', path: string) => Promise<{ ok: boolean; status?: number; json?: unknown; error?: string }>,
  opts: { maxPages?: number; stop?: () => boolean } = {},
): Promise<{ invites: BrandFlags[]; pages: number; complete: boolean; stopped: string | null }> {
  const invites: BrandFlags[] = []
  let pages = 0, total: number | null = null
  for (let p = 1; p <= (opts.maxPages ?? 150); p++) {
    if (opts.stop?.()) return { invites, pages, complete: false, stopped: 'Stopped.' }
    const r = await ask('GET', `/backend/api/discovery/brands?limit=75&page=${p}`).catch(() => ({ ok: false, error: 'SCOUT did not answer.' } as { ok: boolean; status?: number; error?: string }))
    if (!r.ok) return { invites, pages, complete: false, stopped: r.error || `TRYBE answered ${r.status ?? 'nothing'}` }
    const page = readDiscoveryPage((r as { json?: unknown }).json)
    pages = p
    total = page.totalPages ?? total
    for (const f of page.flags) if (f.pendingInvite && !invites.some(x => x.brandId === f.brandId)) invites.push(f)
    if (!page.listed || (total && p >= total)) return { invites, pages, complete: true, stopped: null }
  }
  return { invites, pages, complete: false, stopped: 'TRYBE listed more pages than MVP reads.' }
}
