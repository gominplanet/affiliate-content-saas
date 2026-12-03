'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The invites on the TRYBE menu item (lib/trybe-alerts.ts, Seb 2026-11-30:
// "number 2"). The count is read from MVP every two minutes and on each page
// change, and follows the TRYBE page straight away through its event. For a
// creator who uses TRYBE in this browser, the dashboard reads TRYBE's own
// Pending Requests box (lib/trybe-invites-inbox: one request, 2026-12-03; it
// was every page of TRYBE's brand list, which did not flag invites) at most
// every half hour while a page is in view, so an invite shows without opening
// TRYBE. SCOUT reads it from a TRYBE tab behind this one.

import { useEffect, useRef, useState } from 'react'
import { requestTrybeAccess, requestTrybeApi } from '@/lib/extension-frame'
import { scoutAtLeast, SCOUT_TRYBE_INBOX_MIN_VERSION } from '@/lib/scout-version'
import { TRYBE_INVITES_INBOX_PATH, readInboxInvites } from '@/lib/trybe-invites-inbox'
import {
  reportTrybeInvites, invitesSnapshot, TRYBE_INVITES_EVENT, TRYBE_INVITES_CHECK_KEY, TRYBE_INVITES_CHECK_MS, TRYBE_INBOX_ON_KEY, type InvitesSnapshot,
} from '@/lib/trybe-alerts'

export function useTrybeInvites(enabled: boolean, pathname: string): { invites: number; due: number } {
  const [invites, setInvites] = useState(0)
  // Sample videos due soon, from the same read (lib/trybe-sample-deadlines).
  const [due, setDue] = useState(0)
  // Read at each check, so moving between pages never stops a read halfway.
  const where = useRef(pathname)
  where.current = pathname

  useEffect(() => {
    if (!enabled) { setInvites(0); setDue(0); return }
    let cancelled = false
    const load = async () => {
      try {
        const r = await fetch('/api/labs/trybe/alerts', { signal: AbortSignal.timeout(20_000) })
        if (!r.ok || cancelled) return
        const d = await r.json()
        if (!cancelled) { setInvites(Number(d?.invites) || 0); setDue(Number(d?.samplesDue) || 0) }
      } catch { /* transient: the interval tries again */ }
    }
    void load()
    const t = setInterval(load, 120_000)
    const on = (e: Event) => { const d = (e as CustomEvent<InvitesSnapshot>).detail; if (d && typeof d.invites === 'number') setInvites(d.invites) }
    window.addEventListener(TRYBE_INVITES_EVENT, on)
    return () => { cancelled = true; clearInterval(t); window.removeEventListener(TRYBE_INVITES_EVENT, on) }
  }, [enabled, pathname])

  useEffect(() => {
    if (!enabled) return
    let busy = false
    const tick = async () => {
      if (busy || document.visibilityState !== 'visible') return
      // The TRYBE page reads the list itself when it opens.
      if (where.current.startsWith('/trybe')) return
      let on = false, last = 0
      try { on = localStorage.getItem(TRYBE_INBOX_ON_KEY) === '1'; last = Number(localStorage.getItem(TRYBE_INVITES_CHECK_KEY)) || 0 } catch { return }
      if (!on || Date.now() - last < TRYBE_INVITES_CHECK_MS) return
      busy = true
      // Claimed before asking, so two MVP tabs never read together.
      try { localStorage.setItem(TRYBE_INVITES_CHECK_KEY, String(Date.now())) } catch { /* this browser only */ }
      try {
        const access = await requestTrybeAccess(false)
        if (access.state !== 'granted' || !scoutAtLeast(access.version ?? null, SCOUT_TRYBE_INBOX_MIN_VERSION)) return
        const r = await requestTrybeApi('GET', TRYBE_INVITES_INBOX_PATH)
        const got = r.ok ? readInboxInvites(r.json) : null
        // Nothing read (signed out of TRYBE, SCOUT busy, an answer MVP does not
        // know): nothing reported, so no read is ever taken for "no invites".
        if (got) await reportTrybeInvites(invitesSnapshot(got.invites), true)
        else try { localStorage.setItem(TRYBE_INVITES_CHECK_KEY, String(Date.now() - TRYBE_INVITES_CHECK_MS + 10 * 60_000)) } catch { /* this browser only */ }
      } catch { /* SCOUT busy or gone: the next check tries again */ } finally { busy = false }
    }
    const first = setTimeout(() => void tick(), 45_000)
    const t = setInterval(() => void tick(), 10 * 60_000)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [enabled])

  return { invites, due }
}
