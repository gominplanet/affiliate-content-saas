// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR BEST HOOKS, READ THROUGH SCOUT (lib/trybe-my-hooks). Your videos with
// the best hook rate in the last 30 days (the same read as Analytics, shared
// and kept 5 minutes), then how each one opens (its script on TRYBE). Kept
// 15 minutes, so writing scripts for several brands reads them once. Never
// throws: no SCOUT, no ads, or no words is an empty list, and the writer
// writes as before.
'use client'

import { requestTrybeApi } from '@/lib/extension-frame'
import { readScript } from '@/lib/trybe-mybrands'
import { readAds } from '@/components/labs/useTrybeAds'
import { hookCandidates, openingLine, MY_HOOKS_MAX, type MyHook } from '@/lib/trybe-my-hooks'

const KEEP_MS = 15 * 60_000
let kept: { at: number; hooks: MyHook[] } | null = null

export async function readMyHooks(): Promise<MyHook[]> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.hooks
  try {
    const { read } = await readAds('30d')
    if (!read || read.source !== 'full') return []
    const hooks: MyHook[] = []
    for (const v of hookCandidates(read.videos)) {
      if (hooks.length >= MY_HOOKS_MAX) break
      if (!/^[A-Za-z0-9-]{6,80}$/.test(v.id)) continue
      const r = await requestTrybeApi('GET', `/backend/api/creator/v2/submissions/${encodeURIComponent(v.id)}/script`).catch(() => null)
      const line = r && r.ok ? openingLine(readScript(r.json)) : null
      if (line && !hooks.some((h) => h.line.toLowerCase() === line.toLowerCase())) hooks.push({ line, hookRate: v.hookRate as number, brand: v.brand })
    }
    kept = { at: Date.now(), hooks }
    return hooks
  } catch {
    return []
  }
}
