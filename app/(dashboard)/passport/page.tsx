'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Passport Links dashboard — clicks + countries + top products from the creator's
// geo-routing links. Reads /api/passport/analytics and renders totals, a trend, a
// country breakdown, top products, and sources.

import { useCallback, useEffect, useState } from 'react'
import { countryName, countryFlag } from '@/lib/passport-analytics-labels'
import PageHero from '@/components/layout/PageHero'
import { Loader2, Globe, MousePointerClick, MapPin, Package, TrendingUp, Store, Smartphone, Monitor, Tablet, TriangleAlert } from 'lucide-react'
import PassportLinksCard from '@/components/brand/PassportLinksCard'
import PassportQuickLink from '@/components/passport/PassportQuickLink'
import PassportPowerToggle from '@/components/passport/PassportPowerToggle'
import PassportGroups from '@/components/passport/PassportGroups'
import PassportLinksList from '@/components/passport/PassportLinksList'
import ExternalNetworksCards from '@/components/integrations/ExternalNetworksCards'
import { ChevronDown, Settings2 } from 'lucide-react'

const COUNTRY: Record<string, { name: string; flag: string }> = {
  US: { name: 'United States', flag: '🇺🇸' }, GB: { name: 'United Kingdom', flag: '🇬🇧' },
  CA: { name: 'Canada', flag: '🇨🇦' }, DE: { name: 'Germany', flag: '🇩🇪' },
  FR: { name: 'France', flag: '🇫🇷' }, IT: { name: 'Italy', flag: '🇮🇹' },
  ES: { name: 'Spain', flag: '🇪🇸' }, NL: { name: 'Netherlands', flag: '🇳🇱' },
  IE: { name: 'Ireland', flag: '🇮🇪' },
  SE: { name: 'Sweden', flag: '🇸🇪' }, PL: { name: 'Poland', flag: '🇵🇱' },
  BE: { name: 'Belgium', flag: '🇧🇪' }, JP: { name: 'Japan', flag: '🇯🇵' },
  AU: { name: 'Australia', flag: '🇦🇺' }, IN: { name: 'India', flag: '🇮🇳' },
  MX: { name: 'Mexico', flag: '🇲🇽' }, BR: { name: 'Brazil', flag: '🇧🇷' },
  SG: { name: 'Singapore', flag: '🇸🇬' }, AE: { name: 'UAE', flag: '🇦🇪' },
  SA: { name: 'Saudi Arabia', flag: '🇸🇦' }, TR: { name: 'Türkiye', flag: '🇹🇷' },
}
// COUNTRY is a hand-kept table of the markets MVP routes to, so it carries a
// friendly short name ("United States") for those. It was also the ONLY source
// of names and flags, which is why a visitor from RU, PY or SX showed a grey
// globe next to a bare code: the table simply had no row. Now the table is a
// preference and not a limit — anything it does not know is derived from the
// ISO code itself, so every country a creator ever reaches reads as a country.
const cn = (c: string) => COUNTRY[c] || { name: countryName(c), flag: countryFlag(c) }

interface Analytics {
  total: number; botClicks?: number; days: number
  byGroup?: { id: string | null; name: string; count: number }[]
  uniqueProducts?: number; uniqueCountries?: number
  byCountry: { country: string; count: number }[]
  byMarketplace?: { store: string; count: number }[]
  byDevice?: { device: string; count: number }[]
  byBrowser?: { browser: string; count: number }[]
  bySource: { source: string; count: number; label?: string }[]
  topProducts: { code: string; count: number; asin: string | null; label: string | null; kind?: 'product' | 'link' }[]
  /** How much of the traffic the device/browser panel actually accounts for. */
  coverage?: { known: number; unclassified: number }
  coverageNote?: string | null
  /** True when the click table itself could not be read. The totals in this
   *  response are placeholders, not measurements. */
  unavailable?: boolean
  byDay: { date: string; count: number }[]
}

const DEVICE_ICON: Record<string, React.ReactNode> = {
  Mobile: <Smartphone size={13} />, Tablet: <Tablet size={13} />, Desktop: <Monitor size={13} />,
}

export default function PassportPage() {
  const [data, setData] = useState<Analytics | null>(null)
  /** Set when the numbers could not be loaded, so the page can say so instead
   *  of rendering zeros that read as a real answer. */
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [days, setDays] = useState(30)
  const [group, setGroup] = useState('') // '' all · 'none' ungrouped · else group id
  const [reloadKey, setReloadKey] = useState(0) // bump to refresh group counts
  const [setupOpen, setSetupOpen] = useState(false)
  const [canUse, setCanUse] = useState<boolean | null>(null)
  // A check that failed is not a member without Passport. A timeout used to
  // show a paying member the "paid feature" upsell.
  const [accessError, setAccessError] = useState(false)

  const checkAccess = useCallback(() => {
    setAccessError(false)
    fetch('/api/passport')
      .then((r) => r.json().then((d) => ({ status: r.status, d })))
      .then(({ status, d }) => {
        if (d?.ok) { setCanUse(!!d.canUse); return }
        if (status === 401 || status === 403) { setCanUse(false); return }
        setAccessError(true)
      })
      .catch(() => setAccessError(true))
  }, [])
  useEffect(() => { checkAccess() }, [checkAccess])

  const load = useCallback(async (d: number, g: string) => {
    setLoading(true)
    // A failed load and an account with no clicks used to render identically,
    // as a confident row of zeros. They are different things and the creator
    // can only act on one of them, so the error is now kept and shown.
    setLoadError(null)
    try {
      const res = await fetch(`/api/passport/analytics?days=${d}${g ? `&group=${encodeURIComponent(g)}` : ''}`)
      const j = await res.json()
      if (j?.ok) {
        setData(j)
        // The table itself could not be read. Not a zero either, and not
        // something a creator can fix, but they should not be told they have
        // no clicks when nobody actually looked.
        if (j.unavailable) setLoadError('Your click data is not available right now. This is a problem on our side, not a sign that your links have no clicks.')
      } else {
        setData(null)
        setLoadError(typeof j?.error === 'string' ? j.error : 'We could not load your click data just now. This is a problem on our side, not a sign that your links have no clicks.')
      }
    } catch {
      setData(null)
      setLoadError('We could not reach the server to load your click data. Check your connection and try again.')
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (canUse) void load(days, group) }, [days, group, load, canUse])

  const total = data?.total ?? 0
  const countriesReached = data?.byCountry.length ?? 0
  const topCountry = data?.byCountry[0]
  const topProduct = data?.topProducts[0]
  const peakDay = data?.byDay.reduce((m, d) => Math.max(m, d.count), 0) || 1

  return (
    <>
      <PageHero title="Passport Links" subtitle="Where your clicks come from, which products drive them, and how your geo-routing links are performing across every country." />

      {accessError ? (
        <div className="card p-8 text-center">
          <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Passport Links did not load</p>
          <p className="text-[13px] mt-1" style={{ color: 'var(--text-3)' }}>The server did not answer. Your links still work while this page is down.</p>
          <button type="button" onClick={checkAccess} className="inline-flex items-center gap-1.5 mt-4 px-4 py-2 rounded-lg text-[13px] font-semibold text-white" style={{ background: 'var(--accent)' }}>
            Try again
          </button>
        </div>
      ) : canUse === false ? (
        <div className="card p-8 text-center">
          <Globe size={28} className="mx-auto mb-3 text-[#7C3AED]" />
          <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Passport Links is a paid feature</p>
          <p className="text-[13px] mt-1 max-w-md mx-auto" style={{ color: 'var(--text-3)' }}>
            Geo-routing links, the click dashboard, and one-paste link creation are available on the Amazon and Pro plans. Upgrade to turn every link into a worldwide-earning Passport Link.
          </p>
          <a href="/pricing" className="inline-flex items-center gap-1.5 mt-4 px-4 py-2 rounded-lg text-[13px] font-semibold text-white" style={{ background: 'var(--accent)' }}>
            See plans
          </a>
        </div>
      ) : (
      <>
      {/* The numbers could not be loaded. Shown ABOVE the stats rather than in
          place of them, because the rest of the page (the toggle, link
          creation, the link list) still works and is still worth having. The
          point is only that the figures below are not an answer. */}
      {loadError && !loading && (
        <div
          className="mb-5 rounded-lg px-4 py-3 flex items-start gap-2.5"
          role="status"
          style={{ background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.25)' }}
        >
          <TriangleAlert size={15} className="mt-0.5 shrink-0" style={{ color: '#DC2626' }} />
          <div>
            <p className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>Click data did not load</p>
            <p className="text-[12.5px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-3)' }}>{loadError}</p>
            <button
              onClick={() => void load(days, group)}
              className="mt-2 text-[12px] font-semibold underline underline-offset-2"
              style={{ color: 'var(--accent)' }}
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Big, obvious ON/OFF switch — the primary control. */}
      <div data-tour="pp-power" className="mb-5">
        <PassportPowerToggle />
      </div>

      {/* Quick create — paste ANY link, get a Passport Link back now. */}
      <div data-tour="pp-quick-link" className="mb-5">
        <PassportQuickLink onCreated={() => load(days, group)} />
      </div>

      {/* Set up (collapsed by default) — networks first, then per-country tags. */}
      <div data-tour="pp-setup" className="mb-6 card overflow-hidden p-0">
        <button
          onClick={() => setSetupOpen((v) => !v)}
          className="w-full flex items-center gap-3 px-4 py-3 text-left"
          aria-expanded={setupOpen}
        >
          <Settings2 size={16} style={{ color: 'var(--accent)' }} />
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-semibold" style={{ color: 'var(--text)' }}>Set up your links</span>
            <span className="block text-[12px]" style={{ color: 'var(--text-3)' }}>Affiliate networks and your Amazon tag for each country</span>
          </span>
          <ChevronDown size={18} style={{ color: 'var(--text-3)', transform: setupOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
        </button>

        {setupOpen && (
          <div className="px-4 pb-4 pt-1 flex flex-col gap-5" style={{ borderTop: '1px solid var(--border)' }}>
            {/* Affiliate networks — at the top of the setup section. */}
            <div>
              <div className="flex items-center gap-2 mb-1 mt-3">
                <Store size={15} style={{ color: '#0E7490' }} />
                <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>Affiliate networks</h3>
              </div>
              <p className="text-[12px] mb-3" style={{ color: 'var(--text-3)' }}>
                Connect your own keys for Levanta, PartnerBoost, and Wayward to unlock their MVP tools. Optional, and separate from Passport&apos;s geo-routing.
              </p>
              <ExternalNetworksCards />
            </div>

            {/* Per-country Amazon tags. */}
            <PassportLinksCard />
          </div>
        )}
      </div>

      {/* Range */}
      <div className="flex items-center gap-2 mb-5">
        {[7, 30, 90].map((d) => (
          <button key={d} onClick={() => setDays(d)}
            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors ${days === d ? 'border-[#7C3AED] text-[#7C3AED] bg-[#7C3AED]/10' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
            Last {d} days
          </button>
        ))}
      </div>

      {/* Groups filter + manager (Geniuslink-style). Scopes everything below. */}
      <PassportGroups active={group} onSelect={setGroup} byGroup={data?.byGroup} reloadKey={reloadKey} />

      {/* Per-link group assignment. */}
      <PassportLinksList onChanged={() => { setReloadKey((k) => k + 1); void load(days, group) }} />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[var(--text-3)] py-16"><Loader2 size={18} className="animate-spin" /> Loading your clicks…</div>
      ) : total === 0 ? (
        <div className="card p-8 text-center">
          <Globe size={28} className="mx-auto mb-3 text-[#7C3AED]" />
          <p className="text-sm font-semibold text-[var(--text)]">{group ? 'No clicks in this group yet' : 'No clicks yet'}</p>
          <p className="text-[13px] mt-1 max-w-md mx-auto text-[var(--text-3)]">
            {group
              ? 'Nothing in this group for this range. Pick “All groups” above to see everything, or widen the date range.'
              : 'Turn Passport Links on above, then drop your links in posts, YouTube descriptions, or your bio. Every click that comes back shows up here, grouped by country and product.'}
          </p>
          {!!data?.botClicks && (
            <p className="text-[12px] mt-3 text-[var(--text-faint)]">
              ({data.botClicks.toLocaleString()} bot {data.botClicks === 1 ? 'hit' : 'hits'} seen and excluded. Link-preview crawlers from socials fetch your link but aren&rsquo;t real visitors.)
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Stat tiles */}
          <div data-tour="pp-stats" className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <Stat icon={<MousePointerClick size={16} />} label="Real clicks" value={total.toLocaleString()} sub={data!.botClicks ? `${data!.botClicks.toLocaleString()} bot ${data!.botClicks === 1 ? 'hit' : 'hits'} excluded` : 'bots excluded'} accent="#7C3AED" />
            <Stat icon={<MapPin size={16} />} label="Countries reached" value={String(countriesReached)} accent="#0a84ff" />
            <Stat icon={<Globe size={16} />} label="Top country" value={topCountry ? `${cn(topCountry.country).flag} ${cn(topCountry.country).name}` : '—'} sub={topCountry ? `${topCountry.count.toLocaleString()} clicks` : ''} accent="#34c759" />
            <Stat icon={<Package size={16} />} label="Top product" value={topProduct ? (topProduct.label || topProduct.asin || '—') : '—'} sub={topProduct ? `${topProduct.count.toLocaleString()} clicks` : ''} accent="#ff9500" truncate />
          </div>

          {/* Trend */}
          <div className="card p-4 mb-5">
            <div className="flex items-center gap-2 mb-3" style={{ color: 'var(--accent)' }}>
              <TrendingUp size={15} /><span className="text-[11px] uppercase tracking-wide font-semibold" style={{ color: 'var(--text-faint)' }}>Clicks over time</span>
            </div>
            <div className="flex items-end gap-[3px] h-24">
              {data!.byDay.map((d) => (
                <div key={d.date} className="flex-1 rounded-t" title={`${d.date}: ${d.count}`}
                  style={{ height: `${Math.max(2, (d.count / peakDay) * 100)}%`, background: d.count ? '#7C3AED' : 'var(--surface-2)', minWidth: 2 }} />
              ))}
            </div>
            <div className="flex justify-between text-[10px] mt-1.5" style={{ color: 'var(--text-faint)' }}>
              <span>{data!.byDay[0]?.date}</span><span>{data!.byDay[data!.byDay.length - 1]?.date}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-5">
            {/* By country */}
            <div className="card p-4">
              <p className="text-[11px] uppercase tracking-wide font-semibold mb-3" style={{ color: 'var(--text-faint)' }}>Clicks by country</p>
              <div className="space-y-2">
                {data!.byCountry.slice(0, 10).map((c) => (
                  <div key={c.country} className="flex items-center gap-2">
                    <span className="text-[13px] w-40 flex-shrink-0 truncate" style={{ color: 'var(--text)' }}>{cn(c.country).flag} {cn(c.country).name}</span>
                    <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }}>
                      <div className="h-full rounded-full" style={{ width: `${(c.count / total) * 100}%`, background: 'var(--accent)' }} />
                    </div>
                    <span className="text-[12px] font-semibold w-12 text-right tabular-nums" style={{ color: 'var(--text-soft)' }}>{c.count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Top products */}
            <div className="card p-4">
              <p className="text-[11px] uppercase tracking-wide font-semibold mb-3" style={{ color: 'var(--text-faint)' }}>Top products</p>
              <div className="space-y-2">
                {data!.topProducts.map((p) => (
                  <div key={p.code} className="flex items-center gap-2">
                    <span className="text-[12.5px] flex-1 min-w-0 truncate" style={{ color: 'var(--text)' }} title={p.label || p.asin || p.code}>{p.label || p.asin || p.code}</span>
                    {p.kind === 'link' && (
                      /* Not an Amazon product. Listing a blog post or a brand
                         page unlabelled under "Top products" is how a chart
                         stops being believed. */
                      <span className="text-[10px] px-1.5 py-0.5 rounded flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-faint)' }}>link</span>
                    )}
                    <span className="text-[12px] font-semibold flex-shrink-0 tabular-nums" style={{ color: 'var(--text-soft)' }}>{p.count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Sent-to store + devices */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mb-5">
            {/* Which Amazon store the click was routed to (the geo-routing at work). */}
            <div className="card p-4">
              <div className="flex items-center gap-2 mb-3" style={{ color: '#0a84ff' }}>
                <Store size={14} /><span className="text-[11px] uppercase tracking-wide font-semibold" style={{ color: 'var(--text-faint)' }}>Sent to Amazon store</span>
              </div>
              {(data!.byMarketplace && data!.byMarketplace.length > 0) ? (
                <div className="space-y-2">
                  {data!.byMarketplace.slice(0, 10).map((m) => (
                    <div key={m.store} className="flex items-center gap-2">
                      <span className="text-[13px] w-40 flex-shrink-0 truncate" style={{ color: 'var(--text)' }}>{cn(m.store).flag} Amazon {cn(m.store).name}</span>
                      <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }}>
                        <div className="h-full rounded-full" style={{ width: `${(m.count / total) * 100}%`, background: '#0a84ff' }} />
                      </div>
                      <span className="text-[12px] font-semibold w-12 text-right tabular-nums" style={{ color: 'var(--text-soft)' }}>{m.count.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="text-[12.5px]" style={{ color: 'var(--text-faint)' }}>No store data yet.</p>}
            </div>

            {/* Devices + browsers (from the visitor's user-agent). */}
            <div className="card p-4">
              <div className="flex items-center gap-2 mb-3" style={{ color: '#34c759' }}>
                <Smartphone size={14} /><span className="text-[11px] uppercase tracking-wide font-semibold" style={{ color: 'var(--text-faint)' }}>Devices &amp; browsers</span>
              </div>
              {(data!.byDevice && data!.byDevice.length > 0) ? (
                <>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {data!.byDevice.map((d) => (
                      <span key={d.device} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px]" style={{ background: 'var(--surface-2)', color: 'var(--text-soft)' }}>
                        {DEVICE_ICON[d.device] || <Globe size={13} />} {d.device} <b style={{ color: 'var(--text)' }}>{d.count.toLocaleString()}</b>
                      </span>
                    ))}
                  </div>
                  {data!.byBrowser && data!.byBrowser.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {data!.byBrowser.map((b) => (
                        <span key={b.browser} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px]" style={{ background: 'var(--surface-2)', color: 'var(--text-soft)' }}>
                          {b.browser} <b style={{ color: 'var(--text)' }}>{b.count.toLocaleString()}</b>
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : <p className="text-[12.5px]" style={{ color: 'var(--text-faint)' }}>Device data starts logging on new clicks.</p>}
              {/* What this panel does NOT account for, in words. "Unknown" used
                  to sit in the list beside Chrome and Safari as though it were a
                  browser someone chose; on one account that was 329 of 453
                  clicks. A panel that quietly describes a fraction of the data
                  is worse than one that says which fraction. */}
              {data!.coverageNote && (
                <p className="text-[11px] mt-3 leading-relaxed" style={{ color: 'var(--text-faint)' }}>{data!.coverageNote}</p>
              )}
            </div>
          </div>

          {/* By source */}
          {data!.bySource.length > 0 && (
            <div className="card p-4">
              <p className="text-[11px] uppercase tracking-wide font-semibold mb-3" style={{ color: 'var(--text-faint)' }}>Where clicks came from</p>
              <div className="flex flex-wrap gap-2">
                {data!.bySource.map((s) => (
                  <span key={s.source} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px]" style={{ background: 'var(--surface-2)', color: 'var(--text-soft)' }}>
                    {s.label || s.source} <b style={{ color: 'var(--text)' }}>{s.count.toLocaleString()}</b>
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      </>
      )}
    </>
  )
}

function Stat({ icon, label, value, sub, accent, truncate }: { icon: React.ReactNode; label: string; value: string; sub?: string; accent: string; truncate?: boolean }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 mb-1.5" style={{ color: accent }}>{icon}<span className="text-[11px] uppercase tracking-wide font-semibold" style={{ color: 'var(--text-faint)' }}>{label}</span></div>
      <p className={`text-[18px] font-extrabold ${truncate ? 'truncate' : ''}`} style={{ color: 'var(--text)' }} title={truncate ? value : undefined}>{value}</p>
      {sub ? <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-faint)' }}>{sub}</p> : null}
    </div>
  )
}
