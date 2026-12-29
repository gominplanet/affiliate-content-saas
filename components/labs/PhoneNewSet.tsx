'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A NEW VIDEO, STARTED ON THE PHONE (Seb, 2026-12-02: "they select their
// brand, they select their item, they get, if they want, a script"). Three
// taps: the brand (from what MVP keeps, lib/phone-studio: TRYBE samples as
// SCOUT read them on the computer, brands whose rules were read, sets made),
// the product (a sample still to film first, or typed), and how it is made
// (voiceover or talking to camera). The set is the same one the computer's
// Video Builder opens for that brand and product.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Loader2, AlertTriangle, ChevronRight, Mic, Video, Search, Check } from 'lucide-react'
import type { ModularScripts } from '@/lib/studio-scripts'
import type { PhoneBrand } from '@/lib/phone-studio'
import { dueWords } from '@/lib/trybe-sample-deadlines'
import { scrollToTop } from '@/components/labs/scroll-top'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const card = 'rounded-2xl border p-4'
const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }

export interface NewPhoneSet { id: string; brandId: string; brandName: string | null; product: string; videoType: 'talking' | 'voiceover'; scripts: ModularScripts | null; updatedAt: string }

async function post(body: Record<string, unknown>, ms = 30_000) {
  const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  const d = await r.json().catch(() => ({}))
  return { ok: r.ok, status: r.status, d: d as Record<string, unknown> }
}

export default function PhoneNewSet({ onMade, onBack }: { onMade: (s: NewPhoneSet) => void; onBack: () => void }) {
  const [brands, setBrands] = useState<PhoneBrand[] | null>(null)
  const [partial, setPartial] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [brand, setBrand] = useState<PhoneBrand | null>(null)
  const [product, setProduct] = useState('')
  const [typed, setTyped] = useState('')
  const [making, setMaking] = useState<'talking' | 'voiceover' | null>(null)
  // Picking the brand opens the product step at its top (on a phone the list can be long).
  const top = useRef<HTMLDivElement | null>(null)
  const firstStep = useRef(true)
  useEffect(() => { if (firstStep.current) { firstStep.current = false; return } scrollToTop(top.current) }, [brand?.id])

  useEffect(() => {
    post({ action: 'phone_brands' }).then(({ ok, status, d }) => {
      if (!ok) { setErr(String(d.error || `MVP answered ${status}`)); return }
      setBrands(Array.isArray(d.brands) ? d.brands as PhoneBrand[] : [])
      if (typeof d.partial === 'string') setPartial(d.partial)
    }).catch((e) => setErr(e instanceof Error ? e.message : 'no answer'))
  }, [])

  const shown = useMemo(() => (brands ?? []).filter((b) => !q.trim() || b.name.toLowerCase().includes(q.trim().toLowerCase())), [brands, q])
  const chosen = (product || typed).trim()

  async function make(videoType: 'talking' | 'voiceover') {
    if (!brand || !chosen || making) return
    setMaking(videoType); setErr(null)
    try {
      const a = await post({ action: 'project', brandId: brand.id, brandName: brand.name, product: chosen })
      const p = a.d.project as NewPhoneSet | undefined
      if (!a.ok || !p) throw new Error(String(a.d.error || `MVP answered ${a.status}`))
      // How it is made, saved on the set (the computer opens it the same way).
      const b = p.videoType === videoType ? a : await post({ action: 'video_type', projectId: p.id, videoType })
      const q2 = (b.d.project as NewPhoneSet | undefined) ?? p
      if (!b.ok) throw new Error(String(b.d.error || `MVP answered ${b.status}`))
      onMade({ ...q2, brandName: brand.name, videoType })
    } catch (e) { setErr(e instanceof Error ? e.message : 'The set was not made. Try again.') } finally { setMaking(null) }
  }

  const head = (title: string, back: () => void) => (
    <div className="flex items-center gap-2">
      <button onClick={back} className="w-11 h-11 -ml-2 rounded-full inline-flex items-center justify-center" style={{ color: ACCENT }} aria-label="Back"><ArrowLeft size={22} /></button>
      <h1 className="text-[21px] font-semibold leading-tight">{title}</h1>
    </div>
  )
  const steps = (
    <ol className="flex items-center gap-1.5 text-[13px] font-semibold" aria-label="Steps">
      {['Brand', 'Product', 'How'].map((s, i) => {
        const done = i === 0 ? !!brand : i === 1 ? !!brand && !!chosen : false
        const on = i === 0 ? !brand : i === 1 ? !!brand && !chosen : !!brand && !!chosen
        return <li key={s} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1" style={on ? { background: ACCENT, color: '#fff' } : done ? { background: 'rgb(var(--brand-rgb) / 0.12)', color: ACCENT } : { background: 'var(--surface-2, rgba(0,0,0,.05))', color: 'var(--text-3)' }}>{done && <Check size={12} />}{i + 1} {s}</li>
      })}
    </ol>
  )
  const problem = err && <p className="text-[14px] mt-3 flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {err}</p>

  // 1. THE BRAND
  if (!brand) {
    return (
      <div ref={top} className="grid gap-3">
        {head('New video', onBack)}
        {steps}
        <section className={card} style={cardStyle} aria-label="Pick the brand">
          <h2 className="text-[18px] font-semibold">Which brand?</h2>
          {!brands && !err && <p className="text-[14px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Reading your brands...</p>}
          {problem}
          {partial && <p className="text-[13px] mt-2" style={{ color: AMBER }}>{partial}</p>}
          {brands && brands.length === 0 && <p className="text-[15px] mt-2">No brands yet. They show here once SCOUT has read your TRYBE samples on your computer (open This week on TRYBE there once), or once you start a set in the Video Builder there.</p>}
          {brands && brands.length > 8 && (
            <label className="mt-3 flex items-center gap-2 rounded-xl border px-3 min-h-[48px]" style={{ borderColor: 'var(--border)' }}>
              <Search size={17} style={soft} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a brand" className="flex-1 bg-transparent outline-none text-[16px]" aria-label="Find a brand" />
            </label>
          )}
          {brands && brands.length > 0 && (
            <ul className="mt-3 grid gap-2">
              {shown.map((b) => {
                const due = b.products.find((p) => p.sample && p.due)
                const samples = b.products.filter((p) => p.sample).length
                return (
                  <li key={b.id}>
                    <button onClick={() => { setBrand(b); setProduct(b.products.length === 1 ? b.products[0].name : ''); setTyped('') }} className="w-full text-left rounded-xl border px-3.5 py-3 min-h-[60px] flex items-center gap-3" style={{ borderColor: 'var(--border)' }}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] font-semibold truncate">{b.name}</span>
                        <span className="block text-[13px]" style={due ? { color: AMBER } : soft}>
                          {due ? `${due.name} · ${dueWords(due.due, !due.estimated)}` : samples ? `${samples} sample${samples === 1 ? '' : 's'} to film` : b.products.length ? `${b.products.length} product${b.products.length === 1 ? '' : 's'}` : 'Type the product next'}{b.rules ? ' · scripts ready to write' : ''}
                        </span>
                      </span>
                      <ChevronRight size={18} style={soft} />
                    </button>
                  </li>
                )
              })}
              {shown.length === 0 && <li className="text-[14px]" style={soft}>No brand called that. Brands show here once SCOUT has read them on your computer.</li>}
            </ul>
          )}
        </section>
      </div>
    )
  }

  // 2. THE PRODUCT, THEN 3. HOW
  return (
    <div ref={top} className="grid gap-3">
      {head(brand.name, () => { setBrand(null); setProduct(''); setTyped('') })}
      {steps}
      <section className={card} style={cardStyle} aria-label="Pick the product">
        <h2 className="text-[18px] font-semibold">Which product?</h2>
        {brand.products.length > 0 && (
          <div className="mt-3 grid gap-2">
            {brand.products.slice(0, 12).map((p) => {
              const on = product === p.name
              return (
                <button key={p.name} onClick={() => { setProduct(on ? '' : p.name); setTyped('') }} className="w-full text-left rounded-xl border-2 px-3.5 py-3 min-h-[56px] flex items-center gap-3" style={{ borderColor: on ? ACCENT : 'var(--border)', background: on ? 'rgb(var(--brand-rgb) / 0.06)' : 'transparent' }} aria-pressed={on}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold">{p.name}</span>
                    {p.sample && <span className="block text-[13px]" style={p.due ? { color: AMBER } : soft}>{p.due ? dueWords(p.due, !p.estimated) : 'A sample to film'}</span>}
                  </span>
                  {on && <Check size={18} style={{ color: ACCENT }} />}
                </button>
              )
            })}
          </div>
        )}
        <label className="block mt-3">
          <span className="text-[14px] font-semibold" style={soft}>{brand.products.length ? 'Or type another product' : 'Type the product'}</span>
          <input value={typed} onChange={(e) => { setTyped(e.target.value); setProduct('') }} placeholder="The product's name" className="mt-1 w-full rounded-xl border px-3.5 min-h-[50px] text-[16px] bg-transparent" style={{ borderColor: 'var(--border)' }} maxLength={160} />
        </label>
      </section>

      {chosen && (
        <section className={card} style={cardStyle} aria-label="How is it made">
          <h2 className="text-[18px] font-semibold">How are you making it?</h2>
          <div className="mt-3 grid gap-2.5">
            {([
              ['voiceover', <Mic key="m" size={22} />, 'Voiceover', 'Your voice, read from the teleprompter, over shots of the product.'],
              ['talking', <Video key="v" size={22} />, 'Talking to camera', 'You on the front camera, the words scrolling by the lens.'],
            ] as Array<['voiceover' | 'talking', React.ReactNode, string, string]>).map(([t, icon, label, says]) => (
              <button key={t} onClick={() => void make(t)} disabled={!!making} className="w-full text-left rounded-2xl border-2 p-4 flex items-center gap-3.5 disabled:opacity-60" style={{ borderColor: 'var(--border)' }}>
                <span className="w-12 h-12 shrink-0 rounded-full inline-flex items-center justify-center" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT }}>{making === t ? <Loader2 size={22} className="animate-spin" /> : icon}</span>
                <span className="min-w-0 flex-1"><span className="block text-[17px] font-semibold">{label}</span><span className="block text-[13px]" style={soft}>{says}</span></span>
                <ChevronRight size={18} style={soft} />
              </button>
            ))}
          </div>
          {problem}
        </section>
      )}
    </div>
  )
}
