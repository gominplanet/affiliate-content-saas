// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHO A USAGE ROW BELONGS TO, PER REQUEST. The thumbnail and Co-Pilot routes
// kept the member and plan in one module variable that their helpers read
// when they record usage. A server instance serves several requests at once,
// so a second member's request overwrote it while the first was still waiting
// on an image, and the first member's pin or thumbnail was counted against
// the second (overnight audit, 2026-12-20). AsyncLocalStorage gives every
// request its own value; the helpers read it the same way as before.

import { AsyncLocalStorage } from 'node:async_hooks'

export interface UsageOwner { userId: string | null; tier: string | null }

export function requestTelemetry(): { readonly userId: string | null; readonly tier: string | null; set(v: UsageOwner): void } {
  const store = new AsyncLocalStorage<UsageOwner>()
  return {
    get userId() { return store.getStore()?.userId ?? null },
    get tier() { return store.getStore()?.tier ?? null },
    /** For the rest of this request only. */
    set(v: UsageOwner) { store.enterWith({ ...v }) },
  }
}
