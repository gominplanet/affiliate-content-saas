'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHY THE TOP 100 WINS (lib/trybe-templates; Seb, 2026-11-30): the winning
// templates MVP worked out from the whole words of TRYBE's Top 100, the same
// ones every script writer now writes a few scripts on. Read when opened.
// Not worked out yet, old, or failed to load is said, never an empty card.

import { useEffect, useState } from 'react'
import { Layers, Loader2, ChevronDown, ChevronUp } from 'lucide-react'
import type { TemplatesRead } from '@/lib/trybe-templates'

let kept: { templates: TemplatesRead | null; fresh: boolean } | null = null

const ago = (at: string) => {
  const h = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 3600_000))
  return h < 1 ? 'less than an hour ago' : h < 48 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.round(h / 24)} days ago`
}

export default function TrybeTemplates({ startOpen = false }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const [data, setData] = useState(kept)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const soft = { color: 'var(--text-soft)' }

  async function load() {
    if (loading) return
    setLoading(true); setError(null)
    try {
      const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'top100_templates_read' }), signal: AbortSignal.timeout(20_000) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      kept = { templates: d.templates ?? null, fresh: !!d.fresh }
      setData(kept)
    } catch (e) { setError(e instanceof Error ? e.message : 'no answer') } finally { setLoading(false) }
  }
  function toggle() { setOpen((o) => !o); if (!data) void load() }
  useEffect(() => { if (startOpen && !kept) void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const t = data?.templates
  return (
    <div className="rounded-xl border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
      <button type="button" onClick={toggle} className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left" aria-expanded={open}>
        <span className="inline-flex items-center gap-2 text-[14px] font-semibold" style={{ color: 'var(--text)' }}><Layers size={15} style={{ color: 'var(--accent)' }} /> Why the Top 100 wins: this week&rsquo;s winning templates</span>
        {open ? <ChevronUp size={15} style={soft} /> : <ChevronDown size={15} style={soft} />}
      </button>
      {open && (
        <div className="px-4 pb-4">
          {loading && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading the templates...</p>}
          {error && <p className="text-[12.5px]" style={{ color: '#B45309' }}>MVP could not load the templates: {error} <button type="button" onClick={() => void load()} className="underline font-semibold">Try again</button></p>}
          {!loading && !error && data && !t && <p className="text-[12.5px]" style={soft}>Not worked out yet. They come from the MVP team&rsquo;s Refresh everything, once enough Top 100 videos have their words in.</p>}
          {t && (
            <>
              <p className="text-[12.5px]" style={soft}>From the whole words of {t.scripts} Top 100 videos, worked out {ago(t.at)}{data && !data.fresh ? '. These are over 10 days old, so script writers no longer use them until the next refresh' : ''}. Script writers write a few scripts on these, keeping the skeleton and never the words.</p>
              {t.summary && <p className="text-[13px] mt-2" style={{ color: 'var(--text)' }}>{t.summary}</p>}
              <ol className="mt-3 grid gap-2.5">
                {t.templates.map((x, i) => (
                  <li key={i} className="rounded-lg border p-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>{x.name}</span>
                      <span className="text-[12px]" style={soft}>Used by {x.count} of {t.scripts}{x.fits.length ? ` · ${x.fits.join(', ')}` : ''}</span>
                    </div>
                    {x.why && <p className="text-[12.5px] mt-1" style={{ color: 'var(--text-2, var(--text))' }}>{x.why}</p>}
                    <p className="text-[12px] mt-1.5" style={soft}>Opening: {x.opening}</p>
                    <ol className="mt-1.5 flex flex-wrap gap-1.5">
                      {x.beats.map((b, j) => <li key={j} className="text-[11.5px] rounded-full px-2 py-0.5" style={{ background: 'var(--surface-2, rgba(0,0,0,0.04))', color: 'var(--text)' }}><b>{b.part}</b>{b.when ? ` (${b.when})` : ''}: {b.what}</li>)}
                    </ol>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}
    </div>
  )
}
