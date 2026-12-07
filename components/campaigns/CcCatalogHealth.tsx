'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The CC catalogue in numbers, for admins on Find Products (Seb, 2026-12-07:
// "are we able to see the current count of CC campaigns ... does it make sense
// for me to continue uploading that zip file"). Counted when the box loads;
// a figure MVP could not count says so instead of showing 0. Renders nothing
// for anyone who is not an admin (the route answers 403).

import { useEffect, useState } from 'react'
import { Database, Loader2, RefreshCw } from 'lucide-react'
import { uploadAgo } from '@/lib/cc-upload-due'
import { ccPruneWords, type CcPruneReport } from '@/lib/cc-prune'

interface Health {
  countedAt: string | null
  /** The live count ran out of time; these are the last counts that finished. */
  stale?: boolean
  running: number | null
  openSpots: number | null
  full: number | null
  noCount: number | null
  liveCheckedDay: number | null
  liveCheckedWeek: number | null
  liveFoundFullDay: number | null
  lastUploadAt: string | null
  uploadRunning: boolean
  uploadDue: boolean
  /** Why the figures could not be counted, when they could not. */
  countError?: string | null
  prune?: Partial<CcPruneReport> | null
}

const n = (v: number | null) => (v == null ? 'not counted' : v.toLocaleString())

export default function CcCatalogHealth() {
  const [h, setH] = useState<Health | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [hidden, setHidden] = useState(false)
  const [loading, setLoading] = useState(true)

  async function load() {
    setLoading(true); setErr(null)
    try {
      const res = await fetch('/api/admin/cc-catalog-health', { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
      if (res.status === 401 || res.status === 403) { setHidden(true); return }
      const j = await res.json().catch(() => null)
      if (!res.ok || !j?.ok) { setErr(j?.error || `MVP could not count the catalogue (${res.status}).`); return }
      setH(j as Health)
    } catch (e) {
      setErr(e instanceof Error && e.name === 'TimeoutError' ? 'Counting the catalogue took longer than a minute. Try again.' : 'MVP could not count the catalogue.')
    } finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  if (hidden) return null
  const now = Date.now()
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm" data-tour="cc-catalog-health">
      <div className="flex items-center justify-between gap-3 mb-2">
        <p className="font-semibold flex items-center gap-2"><Database size={15} /> CC catalogue right now <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-3)]">Admin</span></p>
        <button type="button" onClick={() => void load()} disabled={loading} className="text-xs text-[var(--text-3)] inline-flex items-center gap-1 disabled:opacity-50">
          {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Count again
        </button>
      </div>
      {err && <p className="text-xs text-[#b42318]">{err}</p>}
      {!err && !h && <p className="text-xs text-[var(--text-3)]">Counting…</p>}
      {h && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat label="Still running" value={n(h.running)} />
            <Stat label="Open spots in the last upload" value={n(h.openSpots)} tone="ok" />
            <Stat label="Full in the last upload" value={n(h.full)} />
            <Stat label="No spot count" value={n(h.noCount)} />
          </div>
          {h.countError && (h.stale && h.countedAt
            ? <p className="text-xs text-[#b45309]">MVP could not count the catalogue just now ({h.countError}) These are the counts from {uploadAgo(h.countedAt, now)}.</p>
            : <p className="text-xs text-[#b42318]">MVP could not count the catalogue: {h.countError}</p>
          )}
          {h.running != null && <p className="text-xs text-[var(--text-2)]">
            Checked live by members&rsquo; SCOUT: <b>{n(h.liveCheckedDay)}</b> in the last day ({n(h.liveFoundFullDay)} of them full), <b>{n(h.liveCheckedWeek)}</b> in the last week.
            Only campaigns members open get checked live, so most spot counts come from your upload.
          </p>}
          <p className="text-xs" style={{ color: h.uploadRunning ? '#b45309' : h.uploadDue ? '#b42318' : '#1c7a35' }}>
            {h.uploadRunning
              ? 'An upload is still being merged. The counts above change when it finishes.'
              : h.lastUploadAt
                ? `Last upload ${uploadAgo(h.lastUploadAt, now)}. ${h.uploadDue ? 'An upload is due: there has been none since the last Monday or Thursday, so the open spot counts are older than that.' : 'Not due yet: the next upload is due on Monday or Thursday.'}`
                : 'MVP has no record of an upload, so the spot counts may be old. An upload is due.'}
          </p>
          <p className="text-xs" style={{ color: h.prune?.outcome === 'failed' ? '#b42318' : 'var(--text-2)' }}>
            {ccPruneWords(h.prune, (iso) => uploadAgo(iso, now))}
          </p>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'ok' }) {
  return (
    <div className="rounded-xl bg-[var(--surface-2)] px-3 py-2">
      <p className="text-[10px] uppercase tracking-wide text-[var(--text-3)]">{label}</p>
      <p className="text-base font-bold" style={{ color: tone === 'ok' ? '#1c7a35' : 'var(--text-1)' }}>{value}</p>
    </div>
  )
}
