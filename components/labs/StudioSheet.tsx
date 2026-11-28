'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE BRAND'S SHOOT SHEET AS THE SCRIPTS (lib/shoot-sheet; Seb, 2026-11-28:
// "i want MVP to work like my claude local editor works but for users of
// MVP"). The creator pastes the sheet the brand sent, or adds it as a PDF or
// a picture; MVP copies every line word for word with the brand's own
// numbering, and keeps the offer and the B-roll list. A line MVP could not
// find word for word in the sheet is named, so nothing is quietly reworded.

import { useState } from 'react'
import { Loader2, AlertTriangle, Check, FileText } from 'lucide-react'
import { readFacts } from '@/lib/shoot-sheet'
import type { VideoType } from '@/lib/studio-scripts'
import type { BuilderProject } from '@/components/labs/TrybeStudioScripts'

const ACCENT = 'var(--accent)'
const GREEN = '#16A34A'
const RED = '#DC2626'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold disabled:opacity-50'

async function call(body: Record<string, unknown>, ms: number) {
  const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
  return j
}

export default function StudioSheet({ project, type, onProject }: { project: BuilderProject; type: VideoType; onProject: (p: BuilderProject) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [said, setSaid] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)
  const facts = readFacts(project.options?.sheet)

  async function read(body: Record<string, unknown>) {
    setSaid(null)
    const j = await call({ action: 'sheet_read', projectId: project.id, videoType: type, ...body }, 290_000)
    onProject(j.project as BuilderProject)
    const f = readFacts((j.project as BuilderProject).options?.sheet)
    setSaid({ tone: f?.notVerbatim.length ? 'warn' : 'ok', text: j.words || 'Read.' })
  }

  async function paste() {
    if (busy || text.trim().length < 40) return
    setBusy('Reading the sheet, word for word. Usually under a minute.')
    try { await read({ text }); setText('') } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'The sheet was not read.' }) } finally { setBusy(null) }
  }

  async function file(list: FileList | null) {
    const f = list?.[0]
    if (!f || busy) return
    setBusy(`Uploading ${f.name}`)
    try {
      const u = await call({ action: 'file_url', bytes: f.size, name: f.name }, 60_000)
      const put = await fetch(u.uploadUrl, { method: 'PUT', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f, signal: AbortSignal.timeout(180_000) })
      if (!put.ok) throw new Error(`The upload stopped (${put.status}). Try again.`)
      setBusy('Reading the sheet, word for word. Usually under a minute.')
      await read({ path: u.path, name: f.name, type: f.type })
    } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'The sheet was not read.' }) } finally { setBusy(null) }
  }

  return (
    <div className="rounded-2xl border p-4 space-y-3" style={{ borderColor: 'var(--border)' }} aria-label="The brand's shoot sheet">
      <div>
        <p className="text-[14px] font-bold inline-flex items-center gap-1.5"><FileText size={15} style={{ color: ACCENT }} /> The brand&rsquo;s shoot sheet</p>
        <p className="text-[12.5px]" style={soft}>Paste the sheet the brand sent, or add it as a PDF or a picture. MVP copies every hook, body line and CTA word for word with the brand&rsquo;s numbering, and keeps the on-screen offer and the B-roll to film. Reading it again replaces the scripts below.</p>
      </div>
      <textarea rows={5} value={text} onChange={(e) => setText(e.target.value.slice(0, 40000))} disabled={!!busy} placeholder={'HOOK 1\nSay: ...\nFilm: ...\n\nBODY 1\n...'} className="w-full rounded-xl border bg-transparent px-3 py-2 text-[13px] font-mono" style={{ borderColor: 'var(--border)' }} />
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => void paste()} disabled={!!busy || text.trim().length < 40} className={btn} style={{ background: ACCENT, color: '#fff' }}>{busy ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />} Read the sheet</button>
        <label className={`${btn} cursor-pointer`} style={{ border: '1px solid var(--border)', color: ACCENT }}>
          Add the PDF or a picture
          <input type="file" accept="application/pdf,image/*,.txt" className="hidden" disabled={!!busy} onChange={(e) => { void file(e.target.files); e.target.value = '' }} />
        </label>
        {busy && <span className="text-[12.5px]" style={soft}>{busy}</span>}
      </div>
      {said && <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color: said.tone === 'ok' ? GREEN : said.tone === 'warn' ? AMBER : RED }}>{said.tone === 'ok' ? <Check size={13} className="mt-0.5 shrink-0" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0" />} {said.text}</p>}
      {facts && !said && (
        <div className="text-[12.5px] space-y-0.5" style={soft}>
          <p>The scripts below are {facts.from === 'Pasted' ? 'the sheet you pasted' : facts.from}, read {new Date(facts.readAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.{facts.offer ? ` On-screen offer: "${facts.offer}".` : ' The sheet has no on-screen offer.'}</p>
          {facts.anyWithAny && <p>The sheet says any hook works with any body. MVP checks every pair before making them (below).</p>}
          {facts.notVerbatim.length > 0 && <p style={{ color: AMBER }}>Not found word for word in the sheet: {facts.notVerbatim.join(', ')}. Check {facts.notVerbatim.length === 1 ? 'it' : 'them'} before you record.</p>}
        </div>
      )}
    </div>
  )
}
