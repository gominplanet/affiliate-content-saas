'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TOP SELLERS FOR THIS BRAND ON TRYBE, on the brand page (Seb, 2026-12-21).
// The brand's leaderboard, read just now through the member's own SCOUT:
// who sells most for it and the product each sells most, so a member sees
// which product is selling before they film. TRYBE sends places, not sales,
// so no sales number is shown. Nothing is saved to MVP (lib/trybe-top-sellers).

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RotateCcw, Trophy } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readTopSellers, topSellersPath, topSellersWhy, type TopSellersRead } from '@/lib/trybe-top-sellers'
import { ui, Section } from '@/components/labs/trybe-ui'

const SHOWN = 10

type State = { state: 'reading' } | { state: 'read'; read: TopSellersRead } | { state: 'odd'; keys: string } | { state: 'failed'; why: string }

export default function TrybeTopSellers({ brandId, name, canRead, isAdmin = false }: {
  brandId: string
  name: string
  /** SCOUT can read the brand on TRYBE in this Chrome. */
  canRead: boolean
  isAdmin?: boolean
}) {
  const [s, setS] = useState<State | null>(null)
  const [all, setAll] = useState(false)
  const path = topSellersPath(brandId)

  const read = useCallback(async () => {
    if (!canRead || !path) return
    setS({ state: 'reading' })
    const r = await requestTrybeApi('GET', path).catch((e) => ({ ok: false as const, status: 0, error: e instanceof Error ? e.message : 'SCOUT did not answer' }))
    if (!r.ok) { setS({ state: 'failed', why: topSellersWhy(r) }); return }
    const got = readTopSellers(r.json)
    if (!got) {
      const root = r.json && typeof r.json === 'object' ? ((r.json as { data?: unknown }).data ?? r.json) : null
      setS({ state: 'odd', keys: root && typeof root === 'object' ? Object.keys(root as object).slice(0, 12).join(', ') : typeof root })
      return
    }
    setS({ state: 'read', read: got })
  }, [canRead, path])
  useEffect(() => { void read() }, [read])

  const aside = s?.state === 'read' && s.read.sellers.length ? 'TRYBE’s leaderboard for it, read just now through SCOUT' : undefined
  const note = (text: string, spin = false, again = false) => (
    <div className="text-[13px] rounded-2xl p-4 flex items-center gap-2 flex-wrap" style={{ ...ui.card, ...ui.soft }}>
      {spin && <Loader2 size={13} className="animate-spin" />}
      <span>{text}</span>
      {again && <button type="button" onClick={() => void read()} className="inline-flex items-center gap-1 font-semibold" style={{ color: ui.accentText }}><RotateCcw size={12} /> Read again</button>}
    </div>
  )

  if (!path) return null
  if (!canRead) return <Section title="Top sellers for it on TRYBE">{note('Shows who sells most for it on TRYBE, and the product each sells most, once SCOUT can reach TRYBE in this Chrome.')}</Section>
  if (!s || s.state === 'reading') return <Section title="Top sellers for it on TRYBE">{note('SCOUT is reading its leaderboard on TRYBE...', true)}</Section>
  if (s.state === 'failed') return <Section title="Top sellers for it on TRYBE">{note(s.why, false, true)}</Section>
  if (s.state === 'odd') return <Section title="Top sellers for it on TRYBE">{note(`TRYBE answered, but MVP could not find a leaderboard in it.${isAdmin ? ` Admin: TRYBE sent ${s.keys || 'nothing'}.` : ''}`, false, true)}</Section>
  const { sellers, products } = s.read
  if (!sellers.length) return <Section title="Top sellers for it on TRYBE">{note(`TRYBE lists no top sellers for ${name} yet.`, false, true)}</Section>

  const named = sellers.filter((x) => x.product).length
  const shown = all ? sellers : sellers.slice(0, SHOWN)
  return (
    <Section title="Top sellers for it on TRYBE" aside={aside}>
      {products.length > 0 && (
        <div className="rounded-2xl p-4 flex flex-col gap-2" style={ui.card}>
          <p className="text-[11px] font-semibold uppercase" style={{ ...ui.soft, letterSpacing: '0.08em' }}>What its top sellers sell most</p>
          <div className="flex flex-col gap-1.5">
            {products.slice(0, 3).map((p) => (
              <div key={p.name} className="flex items-baseline justify-between gap-3">
                <span className="text-[13.5px] font-semibold leading-snug" style={ui.text}>{p.name}</span>
                <span className="text-[12px] shrink-0" style={{ ...ui.num, ...ui.soft }}>{p.sellers} of {named} {named === 1 ? 'creator' : 'creators'}</span>
              </div>
            ))}
          </div>
          {products.length > 3 && <p className="text-[12px]" style={ui.soft}>And {products.length - 3} more {products.length - 3 === 1 ? 'product' : 'products'} below.</p>}
        </div>
      )}
      <ol className="rounded-2xl overflow-hidden" style={ui.card}>
        {shown.map((x, i) => (
          <li key={`${x.place}-${x.name}`} className="flex items-center gap-3 px-4 py-2.5" style={i ? { borderTop: '1px solid var(--border)' } : undefined}>
            <span className="w-7 shrink-0 text-[13px] font-bold text-right inline-flex items-center justify-end gap-0.5" style={{ ...ui.num, color: x.place <= 3 ? '#B45309' : 'var(--text-2)' }}>
              {x.place <= 3 && <Trophy size={11} aria-hidden />}{x.place}
            </span>
            {x.photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={x.photo} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-8 h-8 rounded-full object-cover shrink-0" style={{ border: '1px solid var(--border)' }} />
              : <span className="w-8 h-8 rounded-full shrink-0 inline-flex items-center justify-center text-[12px] font-bold" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>{x.name.slice(0, 1).toUpperCase()}</span>}
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold truncate" style={ui.text}>{x.name}</p>
              <p className="text-[12px] truncate" style={ui.soft}>{x.product ? <>Sells most: <span style={ui.mid}>{x.product}</span></> : 'TRYBE names no product for them'}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-between gap-3 flex-wrap text-[12px]" style={ui.soft}>
        <span>TRYBE shows each creator&rsquo;s place and top product here, not their sales, so MVP shows no sales numbers.</span>
        <span className="inline-flex items-center gap-3">
          {sellers.length > SHOWN && <button type="button" onClick={() => setAll((v) => !v)} className="font-semibold" style={{ color: ui.accentText }}>{all ? 'Show the top 10' : `Show all ${sellers.length}`}</button>}
          <button type="button" onClick={() => void read()} className="inline-flex items-center gap-1 font-semibold" style={{ color: ui.accentText }}><RotateCcw size={12} /> Read again</button>
        </span>
      </div>
    </Section>
  )
}
