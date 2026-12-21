'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR SALES BY BRAND, at the top of Earnings by brand (Seb, 2026-12-21:
// "let's do your sales by brand page for members, 100%"). For each brand that
// paid you in the last 7, 14 or 30 days: the sales TRYBE counted, its share of
// your sales, the brand's commission and what you earned (lib/trybe-sales-by-
// brand). Read fresh from your own TRYBE through SCOUT; MVP keeps none of it
// and shows it to no one else. A read that failed says so, never "no sales".

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RotateCcw, ShoppingCart } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { salesByBrand, salesMoney, SALES_PERIODS, type SalesPeriod, type SalesRead, type SalesRow } from '@/lib/trybe-sales-by-brand'
import { BrandName } from '@/components/labs/trybe-dossier-context'

const GREEN = '#15803D'
const AMBER = '#B45309'
const PERIOD_WORDS: Record<SalesPeriod, string> = { '7d': '7 days', '14d': '14 days', '30d': '30 days' }
const why = (r: { status?: number; error?: string }) => (r.status ? `TRYBE answered ${r.status}` : r.error || 'SCOUT did not answer')

export default function TrybeSalesByBrand({ canRead }: { canRead: boolean }) {
  const [period, setPeriod] = useState<SalesPeriod>('30d')
  const [read, setRead] = useState<SalesRead | null>(null)
  const [listed, setListed] = useState(true)
  const [statsRead, setStatsRead] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (p: SalesPeriod) => {
    setLoading(true); setError(null); setRead(null)
    try {
      const [a, s] = await Promise.all([
        requestTrybeApi('GET', `/backend/api/creator/v2/analytics?period=${p}`),
        requestTrybeApi('GET', `/backend/api/creator/v2/brands/stats?period=${p}`),
      ])
      if (!a.ok) { setError(`MVP could not read your sales from TRYBE just now (${why(a)}).`); return }
      const data = a.json && typeof a.json === 'object' && 'data' in (a.json as object) ? (a.json as { data?: unknown }).data : a.json
      setListed(!!data && typeof data === 'object' && Array.isArray((data as { earningsByBrand?: unknown }).earningsByBrand))
      setStatsRead(s.ok)
      setRead(salesByBrand(a.json, s.ok ? s.json : null))
    } catch (e) {
      setError(`MVP could not read your sales from TRYBE just now (${e instanceof Error ? e.message : 'no answer'}).`)
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (canRead) void load(period) }, [canRead, load, period])

  const soft = { color: 'var(--text-soft)' }
  const pctWords = (r: SalesRow) => r.commission != null ? `${Number(r.commission.toFixed(2))}%` : statsRead ? 'No % shown' : 'Not read'
  const salesCell = (r: SalesRow) => r.basis === 'sales'
    ? <>
        <span className="font-semibold tabular-nums">{salesMoney(r.salesInWords as number)}</span>
        {r.rounded && <span className="block text-[11px]" style={soft}>rounded by TRYBE</span>}
      </>
    : <>
        <span style={soft}>No sales shown</span>
        {r.basis === 'spend' && r.spend != null && <span className="block text-[11px]" style={soft}>TRYBE shows {salesMoney(r.spend)} ad spend</span>}
      </>

  return (
    <section data-tour="sb-sales" className="rounded-2xl border p-4 mb-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Your sales by brand">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <ShoppingCart size={16} style={{ color: 'var(--accent)' }} />
        <p className="text-[15px] font-semibold flex-1">Your sales by brand</p>
        <div className="inline-flex rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border)' }} role="group" aria-label="Period">
          {SALES_PERIODS.map((p) => (
            <button key={p} type="button" onClick={() => setPeriod(p)} aria-pressed={period === p}
              className="px-2.5 py-1 text-[12px] font-semibold"
              style={period === p ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text-soft)' }}>{PERIOD_WORDS[p]}</button>
          ))}
        </div>
        {canRead && <button type="button" onClick={() => void load(period)} disabled={loading} aria-label="Read again from TRYBE" className="rounded-lg border p-1.5 disabled:opacity-50" style={{ borderColor: 'var(--border)' }}>{loading ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}</button>}
      </div>
      <p className="text-[12.5px] mb-3 max-w-[75ch]" style={soft}>The sales TRYBE counted for each brand that paid you, its commission and what you earned, read from your own TRYBE. Only you see this, and MVP keeps none of it.</p>

      {!canRead ? <p className="text-[13px]" style={soft}>Allow SCOUT on TRYBE and MVP reads your sales by brand.</p>
        : error ? <p className="text-[13px]" style={{ color: AMBER }}>{error}</p>
          : !read ? <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your sales on TRYBE...</p>
            : !listed ? <p className="text-[13px]" style={{ color: AMBER }}>TRYBE answered but did not list your earnings by brand for the last {PERIOD_WORDS[period]}, so MVP cannot show your sales by brand.</p>
              : !read.rows.length ? <p className="text-[13px]" style={soft}>No brand paid you in the last {PERIOD_WORDS[period]}, as TRYBE shows it.</p>
                : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
                      <div className="rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
                        <p className="text-[11px] font-semibold uppercase" style={{ ...soft, letterSpacing: '0.06em' }}>Sales TRYBE counted</p>
                        <p className="text-[18px] font-bold tabular-nums" style={{ color: read.withSales ? GREEN : 'var(--text)' }}>{read.withSales ? `${read.rounded ? 'About ' : ''}${salesMoney(read.sales)}` : 'None shown'}</p>
                        <p className="text-[11.5px]" style={soft}>{read.withSales} of {read.ofBrands} brand{read.ofBrands === 1 ? '' : 's'} show sales</p>
                      </div>
                      <div className="rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
                        <p className="text-[11px] font-semibold uppercase" style={{ ...soft, letterSpacing: '0.06em' }}>You earned</p>
                        <p className="text-[18px] font-bold tabular-nums">{read.earned != null ? salesMoney(read.earned) : 'Not shown'}</p>
                        <p className="text-[11.5px]" style={soft}>last {PERIOD_WORDS[period]}</p>
                      </div>
                      {read.top3Share != null && (
                        <div className="rounded-xl border px-3 py-2 col-span-2 sm:col-span-1" style={{ borderColor: 'var(--border)' }}>
                          <p className="text-[11px] font-semibold uppercase" style={{ ...soft, letterSpacing: '0.06em' }}>Your top 3 brands</p>
                          <p className="text-[18px] font-bold tabular-nums">{Math.round(read.top3Share * 100)}%</p>
                          <p className="text-[11.5px]" style={soft}>of your sales</p>
                        </div>
                      )}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-[13px]" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        <thead>
                          <tr className="text-left text-[11px] uppercase" style={{ ...soft, letterSpacing: '0.06em' }}>
                            <th className="py-1.5 pr-3 font-semibold">Brand</th>
                            <th className="py-1.5 pr-3 font-semibold">Sales TRYBE counted</th>
                            <th className="py-1.5 pr-3 font-semibold">Share</th>
                            <th className="py-1.5 pr-3 font-semibold">Commission</th>
                            <th className="py-1.5 font-semibold">You earned</th>
                          </tr>
                        </thead>
                        <tbody>
                          {read.rows.map((r) => (
                            <tr key={r.id} className="border-t align-top" style={{ borderColor: 'var(--border)' }}>
                              <td className="py-2 pr-3 min-w-[9rem]">
                                <BrandName id={r.id} name={r.name} className="font-semibold" />
                                {r.bonus && <span className="ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ background: 'color-mix(in srgb, #15803D 14%, transparent)', color: GREEN }}>Bonus</span>}
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">{salesCell(r)}</td>
                              <td className="py-2 pr-3 whitespace-nowrap">{r.share != null ? `${Math.round(r.share * 100)}%` : <span style={soft}>None</span>}</td>
                              <td className="py-2 pr-3 whitespace-nowrap">{pctWords(r)}</td>
                              <td className="py-2 whitespace-nowrap font-semibold">{r.earned != null ? salesMoney(r.earned) : <span style={soft}>Not shown</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[12px] mt-3 max-w-[75ch]" style={soft}>
                      Sales are the numbers TRYBE writes beside each brand, added up. MVP never estimates a sale.
                      {read.rounded ? ' TRYBE rounds some of them ($10K), so the total is close, not exact.' : ''}
                      {read.spendBrands ? ` ${read.spendBrands} brand${read.spendBrands === 1 ? '' : 's'} show ad spend instead of sales on TRYBE, so ${read.spendBrands === 1 ? 'it adds' : 'they add'} nothing to your sales.` : ''}
                      {!statsRead ? ' MVP could not read your brands\u2019 commission from TRYBE this time.' : ''}
                    </p>
                  </>
                )}
    </section>
  )
}
