// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// useAccountTier: the plan of the account a page is working in. For a Virtual
// Assistant that is the owner's plan (read by the server through
// /api/agency/whoami), because the assistant works on the owner's features and
// their own row is usually the free one; the server routes already check the
// owner's plan (2026-12-07 full check). For everyone else it is
// useEffectiveTier (their own plan, or an admin's View as). null while loading,
// so a page never flashes an upgrade wall before it knows.

'use client'

import { useEffect, useState } from 'react'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import type { Tier } from '@/lib/tier'

export function useAccountTier(): Tier | null {
  const own = useEffectiveTier()
  const [owner, setOwner] = useState<Tier | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    fetch('/api/agency/whoami', { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { isVa?: boolean; ownerTier?: Tier | null } | null) => { if (!cancelled) setOwner(j?.isVa && j.ownerTier ? j.ownerTier : null) })
      .catch(() => { if (!cancelled) setOwner(null) })
    return () => { cancelled = true }
  }, [])
  if (own === null || owner === undefined) return null
  return owner ?? own
}
