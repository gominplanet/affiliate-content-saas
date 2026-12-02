'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SAVE BRAND INFO TO MEMORY (lib/brand-memory; Seb, 2026-12-02: "Then let's
// just have a button that sends to memory all the brand's information. Just
// have it sent to memory for later use."). On TRYBE's Today page on the
// computer, where SCOUT reads TRYBE: one press reads, for every brand being
// worked with, the brief on its TRYBE page and its chat with the creator, and
// MVP keeps them (trybe-studio action remember). The phone and every script
// writer use them later (lib/brand-direction). Each brand's line says what was
// saved or why not.

import { useEffect, useRef, useState } from 'react'
import { Loader2, AlertTriangle, Check, Brain, Square } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readBrandCard } from '@/lib/trybe-brand-page'
import { findBrandChat } from '@/lib/studio-chat'
import { listChats, readChatMessages } from '@/components/labs/brand-chat'
import { brandsToRemember, memoryLine, memorySummary, readLastSaved, MEMORY_KEY, type MemoryResult } from '@/lib/brand-memory'
import type { PhoneBrand } from '@/lib/phone-studio'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const RED = '#DC2626'
const GREEN = '#15803D'
const soft = { color: 'var(--text-3)' }
const TONE = { ok: GREEN, warn: AMBER, bad: RED }

async function post(body: Record<string, unknown>, ms = 60_000) {
  const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  const d = await r.json().catch(() => ({}))
  return { ok: r.ok, status: r.status, d: d as Record<string, unknown> }
}

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export default function TrybeBrandMemory({ canRead }: { canRead: boolean }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [results, setResults] = useState<MemoryResult[] | null>(null)
  const [left, setLeft] = useState(0)
  const [stopped, setStopped] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [last, setLast] = useState<{ at: string; brands: number } | null>(null)
  const stop = useRef(false)

  useEffect(() => { try { setLast(readLastSaved(window.localStorage.getItem(MEMORY_KEY))) } catch { setLast(null) } }, [])

  async function save() {
    if (busy || !canRead) return
    stop.current = false
    setErr(null); setResults(null); setStopped(false); setLeft(0)
    try {
      setBusy('Finding the brands you work with')
      const b = await post({ action: 'phone_brands' }, 30_000)
      if (!b.ok) throw new Error(String(b.d.error || `MVP answered ${b.status}`))
      const { pick, left: out } = brandsToRemember(Array.isArray(b.d.brands) ? b.d.brands as PhoneBrand[] : [], Date.now())
      setLeft(out)
      if (!pick.length) { setResults([]); return }
      setBusy('Reading your chats on TRYBE')
      const chats = await listChats(5)
      const done: MemoryResult[] = []
      for (let i = 0; i < pick.length; i++) {
        if (stop.current) { setStopped(true); break }
        const brand = pick[i]
        setBusy(`Reading ${brand.name} (${i + 1} of ${pick.length})`)
        const r: MemoryResult = { id: brand.id, name: brand.name, brief: 'failed', chat: 'failed', saved: false }
        // The brief on the brand's own TRYBE page.
        let brief = '', briefUrl = ''
        try {
          const d = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/${encodeURIComponent(brand.id)}/details`)
          if (d.ok) {
            const c = readBrandCard(d.json)
            brief = c.brief?.trim() ?? ''; briefUrl = c.briefUrl ?? ''
            r.brief = brief || briefUrl ? 'saved' : 'none'; r.doc = !!briefUrl
          } else r.briefWhy = d.error || `TRYBE answered ${d.status}`
        } catch (e) { r.briefWhy = e instanceof Error ? e.message.slice(0, 120) : 'SCOUT did not answer' }
        // The chat with the brand: its messages, the latest last.
        let messages: Array<{ at: number; who: string; text: string }> | null = null
        if (!chats.ok) r.chatWhy = chats.why
        else {
          const chat = findBrandChat(chats.chats, brand)
          if (!chat) r.chat = 'none'
          else {
            try {
              const m = await readChatMessages(chat, chats.me, brand.name)
              if (m.ok) { messages = m.lines; const at = m.lines.map((l) => l.at).filter((n) => n > 0); r.chat = { messages: m.lines.length, latestAt: at.length ? Math.max(...at) : null } }
              else r.chatWhy = m.why
            } catch (e) { r.chatWhy = e instanceof Error ? e.message.slice(0, 120) : 'SCOUT did not answer' }
          }
        }
        // Kept by MVP.
        try {
          const s = await post({ action: 'remember', brandId: brand.id, brandName: brand.name, ...(brief ? { brief } : {}), ...(briefUrl ? { briefUrl } : {}), ...(messages ? { chat: { messages } } : {}) }, 120_000)
          r.saved = s.ok
          if (!s.ok) r.error = String(s.d.error || `MVP answered ${s.status}`)
          if (typeof s.d.linksWaiting === 'string') r.linksWaiting = s.d.linksWaiting
        } catch (e) { r.error = e instanceof Error ? (e.name === 'TimeoutError' ? 'MVP took too long' : e.message) : 'no answer' }
        done.push(r)
        setResults([...done])
      }
      const at = new Date().toISOString()
      const n = done.filter((x) => memoryLine(x).tone === 'ok').length
      setLast({ at, brands: n })
      try { window.localStorage.setItem(MEMORY_KEY, JSON.stringify({ at, brands: n })) } catch { /* shown on this page only */ }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No answer. Try again.')
    } finally { setBusy(null) }
  }

  const sum = results ? memorySummary(results, left, stopped) : null
  return (
    <section className="mb-4 rounded-2xl border p-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Brand info in memory">
      <div className="flex flex-wrap items-start gap-3">
        <span className="w-10 h-10 shrink-0 rounded-xl inline-flex items-center justify-center" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT }}><Brain size={20} /></span>
        <div className="flex-1 min-w-[14rem]">
          <h3 className="text-[16px] font-bold">Brand info in memory</h3>
          <p className="text-[13px]" style={soft}>One press reads every brand you work with: its brief on TRYBE, its chat with you and the documents they sent. MVP keeps it, so your phone and every script writer use it later, even without SCOUT.</p>
          {last && !busy && !results && <p className="text-[12.5px] mt-1" style={soft}>Last saved from this computer {when(last.at)}, {last.brands} {last.brands === 1 ? 'brand' : 'brands'}. Save again after a brand sends something new.</p>}
        </div>
        <div className="flex items-center gap-2">
          {busy && <button onClick={() => { stop.current = true }} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] font-semibold" style={{ borderColor: 'var(--border)' }}><Square size={13} /> Stop</button>}
          <button onClick={() => void save()} disabled={!!busy || !canRead} className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[14px] font-bold disabled:opacity-50" style={{ background: ACCENT, color: '#fff' }}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Brain size={15} />} Save brand info to memory
          </button>
        </div>
      </div>
      {!canRead && <p className="text-[12.5px] mt-2 inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> This needs SCOUT on this computer with TRYBE open: MVP reads each brand through it.</p>}
      {busy && <p className="text-[13px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> {busy}...</p>}
      {err && <p className="text-[13px] mt-2 inline-flex items-start gap-1.5" style={{ color: RED }}><AlertTriangle size={14} className="mt-0.5 shrink-0" /> Nothing more was saved: {err}</p>}
      {sum && !busy && <p className="text-[13.5px] mt-2 font-semibold inline-flex items-start gap-1.5" style={{ color: TONE[sum.tone] }}>{sum.tone === 'ok' ? <Check size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />} {sum.text}</p>}
      {results && results.length > 0 && (
        <ul className="mt-2 grid gap-1">
          {results.map((r) => {
            const l = memoryLine(r)
            return <li key={r.id} className="text-[12.5px] flex items-start gap-1.5"><span className="mt-1 w-2 h-2 shrink-0 rounded-full" style={{ background: TONE[l.tone] }} aria-hidden /><span><b>{r.name}:</b> <span style={{ color: l.tone === 'ok' ? 'var(--text)' : TONE[l.tone] }}>{l.text}</span></span></li>
          })}
        </ul>
      )}
    </section>
  )
}
