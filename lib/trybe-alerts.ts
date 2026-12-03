// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE REPLY ALERTS (Seb, 2026-10-08 upgrade 4): a brand that answers on
// TRYBE shows on MVP without opening TRYBE Outreach, as a count on the menu
// item and an item in the Today list.
//
// MVP's server cannot reach TRYBE: only SCOUT can, from the creator's own
// Chrome. So whenever SCOUT reads the TRYBE inbox (the TRYBE Outreach page,
// or the light check the dashboard makes every half hour), the page tells
// MVP how many messages are unread and from whom. The menu and Today read
// that note, with the time it was taken, so an old count is never shown as
// a current one.

/** A count older than this is not shown: it may have been read on TRYBE. */
export const TRYBE_ALERT_FRESH_MS = 48 * 3600_000
/** How often the dashboard asks SCOUT for the inbox, at most. */
export const TRYBE_SHELL_CHECK_MS = 30 * 60_000
/** Set once the TRYBE inbox has been read in this browser: the dashboard
 *  only checks for a creator who uses it, so nobody else gets a TRYBE tab. */
export const TRYBE_INBOX_ON_KEY = 'mvp.trybe.inboxOn'
export const TRYBE_LAST_CHECK_KEY = 'mvp.trybe.lastCheck'
/** Fired on window with the snapshot, so the menu follows straight away. */
export const TRYBE_ALERT_EVENT = 'mvp:trybe-alerts'

export interface InboxSnapshot { unread: number; names: string[] }

/** Chats with unread messages, newest first, and who they are with. One
 *  chat is one, however many messages it holds, and group chats and TRYBE's
 *  community rooms are left out: nobody waits on a reply there (review
 *  2026-10-24: the badge counted every message of a 400 creator room). */
export function inboxSnapshot(convos: Array<{ name: string; unread: number; at: number }>): InboxSnapshot {
  const waiting = convos.filter(c => c.unread > 0 && !/\(group\)/i.test(c.name)).sort((a, b) => b.at - a.at)
  return {
    unread: waiting.length,
    names: waiting.map(c => String(c.name || '').slice(0, 80)).filter(Boolean).slice(0, 10),
  }
}

/** Shown only while fresh. Null when there is nothing current to show. */
export function freshUnread(row: { unread: number | null; checkedAt: string | null }, now = Date.now()): number | null {
  if (row.unread == null || !row.checkedAt) return null
  const t = Date.parse(row.checkedAt)
  if (!Number.isFinite(t) || now - t > TRYBE_ALERT_FRESH_MS) return null
  return Math.max(0, row.unread)
}

/** "Acme", "Acme and Oros", "Acme, Oros and 2 more". */
export function whoWrote(names: string[]): string {
  if (!names.length) return ''
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`
}

/** "just now", "20 minutes ago", "3 hours ago". */
export function checkedAgo(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  if (m < 2) return 'just now'
  if (m < 60) return `${m} minutes ago`
  const h = Math.round(m / 60)
  return h === 1 ? '1 hour ago' : `${h} hours ago`
}

let lastSent: { key: string; at: number } | null = null

/** Tell MVP what the inbox holds now. The same answer is sent again only
 *  after ten minutes, so the page's two minute polling stays one write.
 *  Says what happened: saved, skipped as unchanged, or why it failed, so a
 *  failed save never looks like a working alert. */
export async function reportTrybeInbox(convos: Array<{ name: string; unread: number; at: number }>): Promise<{ ok: true; skipped?: boolean } | { ok: false; error: string }> {
  if (typeof window === 'undefined') return { ok: true, skipped: true }
  const snap = inboxSnapshot(convos)
  try { localStorage.setItem(TRYBE_INBOX_ON_KEY, '1'); localStorage.setItem(TRYBE_LAST_CHECK_KEY, String(Date.now())) } catch { /* this browser only */ }
  try { window.dispatchEvent(new CustomEvent(TRYBE_ALERT_EVENT, { detail: snap })) } catch { /* old browser */ }
  const key = `${snap.unread}|${snap.names.join('|')}`
  if (lastSent && lastSent.key === key && Date.now() - lastSent.at < 10 * 60_000) return { ok: true, skipped: true }
  lastSent = { key, at: Date.now() }
  try {
    const r = await fetch('/api/labs/trybe/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snap), signal: AbortSignal.timeout(20_000) })
    if (r.ok) return { ok: true }
    lastSent = null // tried again on the next read
    const d = await r.json().catch(() => ({}))
    return { ok: false, error: d.error || `MVP answered ${r.status}` }
  } catch {
    lastSent = null
    return { ok: false, error: 'MVP did not answer' }
  }
}

// ── TRYBE INVITES (Seb, 2026-11-30: "number 2", the invite badge) ──────────
// The brands that invited the creator, as SCOUT last read TRYBE's brand list
// (lib/trybe-invites hasPendingInvite), noted on MVP the same way as the
// inbox, so the menu and the Today list show them on every page. The TRYBE
// page notes each read; the dashboard reads them itself at most every half
// hour for a creator who uses TRYBE in this browser. Since 2026-12-03 (Seb:
// "an alert system, just like we do with messages") that is one request to
// TRYBE's own Pending Requests box (lib/trybe-invites-inbox), not every page
// of TRYBE's brand list, which did not flag invites.

export interface InvitesSnapshot { invites: number; names: string[] }
/** Fired on window with the snapshot, so the menu follows straight away. */
export const TRYBE_INVITES_EVENT = 'mvp:trybe-invites'
/** When this browser last read TRYBE's list for invites. */
export const TRYBE_INVITES_CHECK_KEY = 'mvp.trybe.invitesCheck'
/** How often the dashboard reads TRYBE's list for invites, at most. */
export const TRYBE_INVITES_CHECK_MS = 30 * 60_000

/** How many brands invited the creator, and which. Pure. */
export function invitesSnapshot(invites: Array<{ name: string }>): InvitesSnapshot {
  return { invites: invites.length, names: invites.map(i => String(i.name || '').slice(0, 80)).filter(Boolean).slice(0, 10) }
}

/** The TRYBE menu item's badge: unread chats as a number, invites in words,
 *  both when both. Null when there is neither. Pure. */
export function trybeBadge(unread: number, invites: number, due = 0): number | string | null {
  const inv = invites > 0 ? `${invites} invite${invites === 1 ? '' : 's'}` : ''
  // Sample videos due within 3 days or a little late (lib/trybe-sample-deadlines; Seb, 2026-12-01).
  const dueW = due > 0 ? `${due} due` : ''
  if (!dueW) {
    if (unread > 0 && inv) return `${unread} + ${inv}`
    if (inv) return inv
    return unread > 0 ? unread : null
  }
  return [unread > 0 ? String(unread) : '', inv, dueW].filter(Boolean).join(' + ')
}

let lastInvites: { key: string; at: number } | null = null

/** Tell MVP which brands invited the creator now. Only a whole read, or one
 *  that found invites, is sent: a read that stopped early with none found is
 *  not "no invites". Says what happened, as reportTrybeInbox does. */
export async function reportTrybeInvites(snap: InvitesSnapshot, complete: boolean): Promise<{ ok: true; skipped?: boolean } | { ok: false; error: string }> {
  if (typeof window === 'undefined') return { ok: true, skipped: true }
  if (!complete && snap.invites === 0) return { ok: true, skipped: true }
  try { localStorage.setItem(TRYBE_INVITES_CHECK_KEY, String(Date.now())) } catch { /* this browser only */ }
  try { window.dispatchEvent(new CustomEvent(TRYBE_INVITES_EVENT, { detail: snap })) } catch { /* old browser */ }
  const key = `${snap.invites}|${snap.names.join('|')}`
  if (lastInvites && lastInvites.key === key && Date.now() - lastInvites.at < 10 * 60_000) return { ok: true, skipped: true }
  lastInvites = { key, at: Date.now() }
  try {
    const r = await fetch('/api/labs/trybe/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'invites', ...snap }), signal: AbortSignal.timeout(20_000) })
    if (r.ok) return { ok: true }
    lastInvites = null
    const d = await r.json().catch(() => ({}))
    return { ok: false, error: d.error || `MVP answered ${r.status}` }
  } catch {
    lastInvites = null
    return { ok: false, error: 'MVP did not answer' }
  }
}
