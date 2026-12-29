'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FIND BRANDS, THE CREATOR'S WAY (Seb, 2026-10-14, after Rob's Oink Blue
// video: "build all 4"): the filters, a brand's name, "Your priorities" for
// Best bets, and what each brand shows about Amazon and TRYBE's own numbers.
// The reading and filtering is on the server (lib/trybe-finder); this only
// asks and shows, and says how many brands a filter hid or could not check.

import { useEffect, useRef, useState } from 'react'
import { Star, Search, X, ExternalLink, Copy, Check, SlidersHorizontal, PlayCircle, ShoppingBag, Ban, RotateCcw, DollarSign, Users, Clock, ChevronDown, TrendingUp, TrendingDown, ArrowLeftRight, Globe, Megaphone, Clapperboard, Image as ImageIcon } from 'lucide-react'
import { GRID_FACTORS, FORMATS, DEFAULT_PRIORITIES, SAMPLES_WAYS, sliderOfWeight, weightOfSlider, verdictOf, verdictLine, VERDICT_FROM, NEW_BRAND_WHY, metaTrustWords, type Factor, type Priorities, type MetaTrust } from '@/lib/trybe-pick'
import { reviewWords } from '@/lib/trybe-mybrands'
import { trendWords, longWords, LONG_AD_DAYS, type AdMomentum } from '@/lib/trybe-momentum'
import { retainerShort, retainerSource, type ClaimProof, type RetainerRead } from '@/lib/trybe-evidence'
import { FILTER_WORDS, CROWD_WORDS, COUNTED_BY_WORDS, COUNTED_BY_FROM, type FilterId, type FinderFilters, type DirStats, type CrowdRead, type SpendRead, type RoomPayRead, presetHidden, BRAND_STATUSES, type BrandStatus } from '@/lib/trybe-finder'
import type { PayBasis, SalesCountedBy } from '@/lib/trybe-pay'
import { SELLS, SELLS_WORDS, type SellsRead } from '@/lib/trybe-sells'
import { webRankWords, googleWords, adsPerCreatorWords, adsPerReviewWords, type Said } from '@/lib/brand-popularity'

const PURPLE = 'var(--accent)'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const chip = 'text-[12px] font-semibold rounded-full px-2.5 py-1 border inline-flex items-center gap-1'
/** Purple words that stay readable on the dark theme too. */
const ON_TEXT = 'text-[#7C3AED] dark:text-[#B9A2FF]'

export interface LiveAmazon {
  yourVideos: number; storefront: number; ccCampaigns: number; ccBestPct: number | null
  videoLinks: string[]; productUrl: string | null
  /** Each product filmed: ASIN, its Amazon page, and the creator's videos of it. */
  products?: FilmedLive[]
}
export interface FilmedLive { asin: string; title: string | null; url: string; videos: string[] }

export const NO_FILTERS: FinderFilters = { minPerVideo: null, maxCreators: null, maxVideos: null, paidCreators: false, samples: false, onAmazon: false, starred: false, openOnly: false, spending: false, newOnly: false, fastReview: false, sells: null, minSpend: null, tiktokShop: false, tierUp: false, minRating: null, approves: false, roomAndPay: false, retainer: false, filmed: false, noCap: false, statuses: [], countedBy: null }
export const filtersOn = (f: FinderFilters) => !!(f.noCap || f.statuses?.length || f.minPerVideo || f.maxCreators || f.maxVideos || f.paidCreators || f.samples || f.onAmazon || f.starred || f.openOnly || f.spending || f.newOnly || f.fastReview || f.sells || f.minSpend || f.tiktokShop || f.tierUp || f.minRating || f.approves || f.roomAndPay || f.retainer || f.filmed || f.countedBy)


/** One choice of a dropdown: its words, and what it does (the hover). */
export interface PickOption { id: string; label: string; says?: string }

/** Who counts a brand's sales, as a choice. A brand counting both ways passes either. */
const COUNTED_BY_OPTIONS: PickOption[] = [
  { id: 'any', label: 'Anyone', says: 'Every brand, whoever counts its sales.' },
  { id: 'trybe', label: COUNTED_BY_WORDS.trybe.label, says: `${COUNTED_BY_WORDS.trybe.says} ${COUNTED_BY_FROM} A brand that pays only per video, on ad spend or per click is left out and counted.` },
  { id: 'platform', label: COUNTED_BY_WORDS.platform.label, says: `${COUNTED_BY_WORDS.platform.says} ${COUNTED_BY_FROM} A brand that pays only per video, on ad spend or per click is left out and counted.` },
]

/** A labelled native dropdown: familiar, keyboard friendly, one line. */
function Picker({ label, value, options, onChange, changed }: { label: string; value: string; options: PickOption[]; onChange: (v: string) => void; changed: boolean }) {
  const now = options.find((o) => o.id === value)
  return (
    <label className="flex sm:inline-flex items-center gap-1.5 rounded-lg border pl-2.5 pr-1.5 py-1.5 text-[13px] min-w-0 focus-within:ring-2 focus-within:ring-[#7C3AED]/40" title={now?.says}
      style={{ borderColor: changed ? PURPLE : 'var(--border-2)' }}>
      <span className="shrink-0" style={soft}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`flex-1 sm:flex-none min-w-0 bg-transparent font-semibold outline-none cursor-pointer ${changed ? ON_TEXT : ''}`} style={changed ? undefined : { color: 'var(--text)' }}>
        {options.map((o) => <option key={o.id} value={o.id} style={{ background: 'var(--surface-2)', color: 'var(--text)' }}>{o.label}</option>)}
      </select>
    </label>
  )
}

type ToggleKey = 'paidCreators' | 'samples' | 'onAmazon' | 'starred' | 'openOnly' | 'spending' | 'newOnly' | 'fastReview' | 'tiktokShop' | 'tierUp' | 'approves' | 'roomAndPay' | 'retainer' | 'filmed' | 'noCap'
type NumberKey = 'minPerVideo' | 'maxCreators' | 'maxVideos' | 'minSpend' | 'minRating'
export const TOGGLE_WORDS: Record<ToggleKey, string> = {
  starred: 'Starred', onAmazon: 'On Amazon', openOnly: 'Open only', newOnly: 'New', spending: 'Spending on ads',
  fastReview: 'Decides fast', paidCreators: 'Has paid creators', samples: 'Sends samples',
  tiktokShop: 'On TikTok Shop', tierUp: 'Payout tier went up',
  approves: 'Approves most videos', roomAndPay: 'Room and pays well', retainer: 'Offers retainers', filmed: 'Filmed on TikTok', noCap: 'No cap',
}
export const NUMBER_WORDS: Record<NumberKey, (n: number) => string> = {
  minPerVideo: (n) => `At least $${n.toLocaleString()} a video`,
  minSpend: (n) => `Pays creators $${n.toLocaleString()}+ a month`,
  maxCreators: (n) => `Up to ${n.toLocaleString()} creators`,
  maxVideos: (n) => `Up to ${n.toLocaleString()} videos approved`,
  minRating: (n) => `TRYBE rating ${n}\u2605+`,
}
/** How many of the panel's filters are on (sort, pay and sells have their own dropdowns). */
export const panelFiltersOn = (f: FinderFilters) =>
  (Object.keys(TOGGLE_WORDS) as ToggleKey[]).filter((k) => f[k]).length + (Object.keys(NUMBER_WORDS) as NumberKey[]).filter((k) => f[k]).length

/** FIND BRANDS, ONE TOOLBAR (Seb, 2026-10-16: "This whole section ... is very
 *  confusing ... at first glance, it is very overwhelming"). Six rows of
 *  chips before the first brand became: brand search, Sort, Pay and Sells as
 *  dropdowns, and a Filters button that opens the rest, grouped. Every choice
 *  that is on shows as a chip with an x under the bar, so a filter inside a
 *  closed panel is never on without being seen. */
export function FinderToolbar({ filters, onFilters, name, onName, sort, sorts, onSort, pay, pays, onPay, panelExtra, noCreators = false, compact = false, lead }: {
  filters: FinderFilters
  onFilters: (f: FinderFilters) => void
  name: string
  onName: (n: string) => void
  sort: string
  sorts: PickOption[]
  onSort: (s: string) => void
  pay: string
  pays: PickOption[]
  onPay: (p: string) => void
  /** Shown at the foot of the open panel (Your priorities, when Best bets is not the sort). */
  panelExtra?: React.ReactNode
  /** TRYBE's list gives no creator counts: the creator limit says so. */
  noCreators?: boolean
  /** Beside the filter column (FinderSidebar): Sort and the chips of what is
   *  on; the name, pay, sells and filters live in the column and the search. */
  compact?: boolean
  /** Shown first on the bar in compact mode (the count of brands). */
  lead?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const inPanel = panelFiltersOn(filters)
  const toggle = (k: ToggleKey, icon?: React.ReactNode, title?: string) => (
    <button key={k} onClick={() => onFilters({ ...filters, [k]: !filters[k] })} aria-pressed={!!filters[k]} title={title}
      className={chip} style={filters[k] ? { background: PURPLE, borderColor: PURPLE, color: '#fff' } : { borderColor: 'var(--border-2)' }}>
      {icon}{TOGGLE_WORDS[k]}
    </button>
  )
  const numberBox = (k: NumberKey, before: string, after: string, title: string, step?: number) => (
    <label key={k} className={`${chip} cursor-text focus-within:ring-2 focus-within:ring-[#7C3AED]/40 ${filters[k] ? ON_TEXT : ''}`} style={filters[k] ? { borderColor: PURPLE } : { borderColor: 'var(--border-2)' }} title={title}>
      {before}
      <input type="number" inputMode={step ? 'decimal' : 'numeric'} min={step ?? 1} step={step ?? 1} value={filters[k] ?? ''} placeholder="any"
        onChange={(e) => { const n = Number(e.target.value); onFilters({ ...filters, [k]: e.target.value && Number.isFinite(n) && n > 0 ? n : null }) }}
        className="w-14 bg-transparent outline-none text-center tabular-nums font-semibold" style={{ color: 'inherit' }} aria-label={`${before} ${after}`} />
      {after}
    </label>
  )
  const group = (legend: string, children: React.ReactNode) => (
    <fieldset className="min-w-0">
      <legend className="text-[12px] font-semibold mb-1.5">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </fieldset>
  )

  // EVERYTHING THAT IS ON, each with its own x.
  const on: Array<{ key: string; text: string; off: () => void }> = []
  if (name) on.push({ key: 'name', text: `Name: \u201c${name}\u201d`, off: () => onName('') })
  if (sort !== sorts[0]?.id) { const s = sorts.find((x) => x.id === sort); if (s) on.push({ key: 'sort', text: `Sort: ${s.label}`, off: () => onSort(sorts[0].id) }) }
  if (pay !== pays[0]?.id) { const words = pay.split(',').map((id) => pays.find((x) => x.id === id)?.label).filter(Boolean); if (words.length) on.push({ key: 'pay', text: `Pay: ${words.join(' or ')}`, off: () => onPay(pays[0].id) }) }
  if (filters.statuses?.length) on.push({ key: 'statuses', text: `Standing: ${filters.statuses.map((x) => BRAND_STATUSES.find((b) => b.id === x)?.label).join(', ')}`, off: () => onFilters({ ...filters, statuses: [] }) })
  if (filters.sells) on.push({ key: 'sells', text: `Sells: ${SELLS_WORDS[filters.sells].label}`, off: () => onFilters({ ...filters, sells: null }) })
  if (filters.countedBy) on.push({ key: 'countedBy', text: `Sales counted by ${COUNTED_BY_WORDS[filters.countedBy].label}`, off: () => onFilters({ ...filters, countedBy: null }) })
  for (const k of Object.keys(NUMBER_WORDS) as NumberKey[]) { const n = filters[k]; if (n) on.push({ key: k, text: NUMBER_WORDS[k](n), off: () => onFilters({ ...filters, [k]: null }) }) }
  for (const k of Object.keys(TOGGLE_WORDS) as ToggleKey[]) if (filters[k]) on.push({ key: k, text: TOGGLE_WORDS[k], off: () => onFilters({ ...filters, [k]: false }) })

  return (
    <div className="mb-3 space-y-2.5">
      {compact ? (
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Sort brands">
          {lead}
          <span className="ml-auto" />
          <Picker label="Sort" value={sort} options={sorts} onChange={onSort} changed={sort !== sorts[0]?.id} />
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center" role="toolbar" aria-label="Find and sort brands">
        <label className="col-span-2 flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] sm:flex-1 sm:min-w-[11rem] sm:max-w-[18rem] focus-within:ring-2 focus-within:ring-[#7C3AED]/40" style={{ borderColor: name ? PURPLE : 'var(--border-2)' }}>
          <Search size={14} style={soft} />
          <input value={name} onChange={(e) => onName(e.target.value)} placeholder="Find a brand by name" aria-label="Find a brand by name"
            className="w-full min-w-0 bg-transparent outline-none" style={{ color: 'var(--text)' }} />
          {name && <button onClick={() => onName('')} aria-label="Clear the name"><X size={13} /></button>}
        </label>
        <Picker label="Sort" value={sort} options={sorts} onChange={onSort} changed={sort !== sorts[0]?.id} />
        <Picker label="Pay" value={pay} options={pays} onChange={onPay} changed={pay !== pays[0]?.id} />
        {/* WHAT IT SELLS (lib/trybe-sells): read from TRYBE and the brand's website. */}
        <Picker label="Sells" value={filters.sells ?? 'any'} changed={!!filters.sells}
          options={[{ id: 'any', label: 'Anything', says: 'Every brand, whatever it sells.' }, ...SELLS.map((k) => ({ id: k, label: SELLS_WORDS[k].label, says: `${SELLS_WORDS[k].says} Read from TRYBE's categories and description, whether it sends samples, and the brand's own website. A brand MVP cannot tell is left out.` }))]}
          onChange={(v) => onFilters({ ...filters, sells: v === 'any' ? null : v as FinderFilters['sells'] })} />
        {/* WHO COUNTS ITS SALES (lib/trybe-pay salesCountedBy): read from its pay rule on TRYBE. */}
        <Picker label="Sales counted by" value={filters.countedBy ?? 'any'} changed={!!filters.countedBy} options={COUNTED_BY_OPTIONS}
          onChange={(v) => onFilters({ ...filters, countedBy: v === 'trybe' || v === 'platform' ? v : null })} />
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="finder-filters"
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold focus-visible:ring-2 focus-visible:ring-[#7C3AED]/40 outline-none ${open || inPanel ? ON_TEXT : ''}`}
          style={open || inPanel ? { borderColor: PURPLE } : { borderColor: 'var(--border-2)' }}>
          <SlidersHorizontal size={14} />Filters
          {inPanel > 0 && <span className="min-w-[1.25rem] rounded-full px-1.5 text-[11px] leading-5 text-center tabular-nums" style={{ background: PURPLE, color: '#fff' }}>{inPanel}</span>}
          <ChevronDown size={14} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      )}

      {open && !compact && (
        <div id="finder-filters" role="region" aria-label="Filters" className="rounded-xl p-3 sm:p-4 space-y-4" style={{ background: 'var(--surface-2)' }}>
          <div className="grid gap-4 sm:grid-cols-3">
            {group('Pay', <>
              {numberBox('minPerVideo', 'At least $', 'a video', 'Pays at least this much per approved video: from your results with it, members\u2019 results, or its flat fee and retainer. A brand with no dollar figure (a % of sales alone, or no pay on TRYBE) is left out.')}
              {numberBox('minSpend', 'Pays creators $', 'a month+', 'Pays TRYBE creators at least this much a month, estimated: its videos approved in the last 30 days times what it pays per approved video. No platform shows a brand\u2019s real ad budget, so this is the honest figure MVP can work out. A brand MVP cannot estimate is left out.')}
              {toggle('retainer', undefined, 'Offers a retainer, in its TRYBE pay terms or its own words to creators.')}
              {toggle('noCap', undefined, 'Nothing caps what one video can earn. A brand whose pay MVP has not read is listed after the ones that pass.')}
              {toggle('paidCreators', undefined, 'TRYBE says it has paid creators.')}
              {toggle('tierUp', <TrendingUp size={12} />, 'TRYBE\u2019s payout tier for it went up in the last 30 days, in MVP\u2019s daily log of TRYBE: it is paying creators more.')}
            </>)}
            {group('Room for you', <>
              {toggle('openOnly', <Users size={12} />, noCreators ? 'Brands with room for you: few videos posted in the last 30 days (TRYBE gives no creator counts yet).' : 'Brands with room for you: few creators, and few joining or posting in the last 30 days.')}
              {toggle('newOnly', <Clock size={12} />, 'New on TRYBE: joined in the last 30 days, or MVP first saw it in the last 14.')}
              {toggle('roomAndPay', undefined, 'Not crowded, and pays well: the top of the Room and pay verdict.')}
              {/* No creator counts from TRYBE: a limit that narrows nothing is not offered. */}
              {!noCreators && numberBox('maxCreators', 'Up to', 'creators', 'Fewer creators means more of the budget for you.')}
              {numberBox('maxVideos', 'Up to', 'videos approved', 'Few videos approved so far: room for you.')}
            </>)}
            {group('The brand', <>
              {numberBox('minRating', 'TRYBE rating', '\u2605 or more', 'Creators\u2019 rating of the brand on TRYBE, out of 5 stars: 4.5 is 90%. A rating counts once a brand has 3 reviews or more; one with fewer is left out.', 0.1)}
              {toggle('spending', undefined, 'Meta ads running now, or videos in TRYBE\u2019s Top 100.')}
              {toggle('fastReview', <Clock size={12} />, 'Decides videos in 5 days or less, from MVP members\u2019 results. Brands without enough members\u2019 results are listed after.')}
              {toggle('approves', <Check size={12} />, 'MVP members\u2019 videos with it are approved 60% of the time or more, once 5 members have results with it.')}
              {toggle('samples')}
              {toggle('onAmazon', <ShoppingBag size={12} />, 'Brands you already filmed on Amazon, have in your storefront, or that run Creator Connections on Amazon.')}
              {toggle('filmed', undefined, 'Brands you already filmed on TikTok, from Match my TikTok.')}
              {toggle('starred', <Star size={12} />)}
              {toggle('tiktokShop', undefined, 'Sells on TikTok Shop, from its own website. Brands whose website MVP has not checked yet are listed after.')}
            </>)}
          </div>
          {panelExtra}
          <div className="flex justify-end">
            <button onClick={() => setOpen(false)} className={`text-[12px] font-semibold underline ${ON_TEXT}`}>Done</button>
          </div>
        </div>
      )}

      {on.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="What is on">
          {on.map((o) => (
            <button key={o.key} onClick={o.off} className={`${chip} ${ON_TEXT} focus-visible:ring-2 focus-visible:ring-[#7C3AED]/40 outline-none`} style={{ borderColor: 'rgb(var(--brand-rgb) / 0.35)', background: 'rgb(var(--brand-rgb) / 0.08)' }} aria-label={`Remove: ${o.text}`}>
              {o.text}<X size={11} />
            </button>
          ))}
          {on.length > 1 && (
            <button onClick={() => { onFilters(NO_FILTERS); onName(''); onSort(sorts[0].id); onPay(pays[0].id) }} className={`text-[12px] font-semibold underline px-1 whitespace-nowrap ${ON_TEXT}`}>Clear all</button>
          )}
        </div>
      )}
    </div>
  )
}

/** What the filters did, counted: hidden, and not known (listed after). */
export function FinderFilterNote({ hiddenBy, blankBy, unknownBy }: { hiddenBy?: Partial<Record<FilterId, number>>; blankBy?: Partial<Record<FilterId, number>>; unknownBy?: Partial<Record<FilterId, number>> }) {
  const hid = Object.entries(hiddenBy || {}).filter(([, n]) => (n ?? 0) > 0) as Array<[FilterId, number]>
  const unk = Object.entries(unknownBy || {}).filter(([, n]) => (n ?? 0) > 0) as Array<[FilterId, number]>
  if (!hid.length && !unk.length) return null
  // A pay minimum hides brands with no pay figure too: said apart, so a brand
  // TRYBE gives no pay for never reads as one that pays too little.
  const hidWords = ([f, n]: [FilterId, number]) => {
    const blank = Math.min(n, blankBy?.[f] ?? 0)
    if (f === 'minPerVideo' && blank > 0) {
      const low = n - blank
      return [low > 0 ? `${low.toLocaleString()} paying less` : null, `${blank.toLocaleString()} with no pay figure`].filter(Boolean).join(' and ')
    }
    if (f === 'minSpend' && blank > 0) {
      const low = n - blank
      return [low > 0 ? `${low.toLocaleString()} paying creators less` : null, `${blank.toLocaleString()} MVP cannot estimate yet (no pay figure, or no count of its videos in the last 30 days)`].filter(Boolean).join(' and ')
    }
    if (f === 'minRating' && blank > 0) {
      const low = n - blank
      return [low > 0 ? `${low.toLocaleString()} rated lower` : null, `${blank.toLocaleString()} with fewer than 3 creator reviews on TRYBE`].filter(Boolean).join(' and ')
    }
    if (f === 'filmed') return `${n.toLocaleString()} that Match my TikTok has not matched to your TikTok videos`
    if (f === 'countedBy') {
      const other = n - blank
      return [other > 0 ? `${other.toLocaleString()} whose sales the other one counts` : null, blank > 0 ? `${blank.toLocaleString()} paying nothing on sales (per video, on ad spend or per click)` : null].filter(Boolean).join(' and ')
    }
    if (f === 'retainer') return `${n.toLocaleString()} that say nothing of a retainer in their TRYBE terms or their own words (one may still offer it in chat)`
    if (f === 'sells' && blank > 0) {
      const other = n - blank
      return [other > 0 ? `${other.toLocaleString()} selling something else` : null, `${blank.toLocaleString()} where MVP cannot yet tell what they sell (website not read, or too little on it)`].filter(Boolean).join(' and ')
    }
    return `${n.toLocaleString()} by ${FILTER_WORDS[f]}`
  }
  // EACH "NOT KNOWN" NAMES WHERE IT COMES FROM (TRYBE review, 2026-10-24):
  // ad spend from Meta's Ad Library, TikTok Shop from the brand's website,
  // how fast it decides from members' results, the payout tier from MVP's
  // log. Only TRYBE's own blanks are TRYBE's, and only those are checked by
  // opening the brand on TRYBE.
  const brands = (n: number) => `${n.toLocaleString()} brand${n === 1 ? '' : 's'}`
  const SOURCE: Partial<Record<FilterId, (n: number) => string>> = {
    spending: (n) => `MVP has not counted Meta ads for ${brands(n)} yet.`,
    tiktokShop: (n) => `MVP has not read the website of ${brands(n)} yet, which is where TikTok Shop shows.`,
    fastReview: (n) => `No MVP member has had videos decided by ${brands(n)} yet, so how fast they decide is not known.`,
    tierUp: (n) => `MVP\u2019s log of TRYBE\u2019s payout tiers could not be read for ${brands(n)}.`,
    approves: (n) => `Fewer than 5 MVP members have had videos decided by ${brands(n)}, so how often they approve is not known yet.`,
    roomAndPay: (n) => `MVP cannot yet judge both how crowded ${brands(n)} are and how well they pay.`,
    onAmazon: (n) => `Your Amazon videos or Creator Connections could not be read just now, so ${brands(n)} not found there may still be on Amazon.`,
    openOnly: (n) => `TRYBE gives no creator count and no recent videos for ${brands(n)}, so how crowded they are is not known.`,
  }
  const sourced = unk.filter(([f]) => SOURCE[f])
  const trybeUnk = unk.filter(([f]) => !SOURCE[f])
  return (
    <p className="text-[12px] mt-3" style={soft}>
      {hid.length > 0 && <>Hidden by your filters: {hid.map(hidWords).join(', ')}. </>}
      {sourced.map(([f, n]) => <span key={f}>{SOURCE[f]!(n)} </span>)}
      {trybeUnk.length > 0 && <>TRYBE&rsquo;s list does not give {trybeUnk.map(([f, n]) => `${FILTER_WORDS[f]} for ${brands(n)}`).join(', ')}. Open a brand on TRYBE to check. </>}
      {unk.length > 0 && <>Brands not known for a filter are listed after the ones that pass.</>}
    </p>
  )
}

/** Your priorities: what matters to you, weighing Best bets. Each factor on a
 *  0 to 100 slider (Seb, 2026-11-29, Oink Blue's scoring settings: "build all
 *  five"): 0 leaves it out, 50 is normal, 100 counts it double. The list ranks
 *  again when a slider is let go, not on every step of the drag. */
export function FinderPriorities({ priorities, onChange, note }: {
  priorities: Priorities
  onChange: (p: Priorities) => void
  note: { text: string; tone: 'ok' | 'warn' } | null
}) {
  const [open, setOpen] = useState(false)
  // The slider moves at once; the list ranks again when it is let go.
  const [draft, setDraftState] = useState<Priorities>(priorities)
  // The latest slider values, so letting go always commits what was dragged to.
  const latest = useRef<Priorities>(priorities)
  const setDraft = (f: (d: Priorities) => Priorities) => setDraftState((d) => { const n = f(d); latest.current = n; return n })
  useEffect(() => { setDraftState(priorities); latest.current = priorities }, [priorities])
  const commit = () => { const p = latest.current; if (JSON.stringify(p) !== JSON.stringify(priorities)) onChange(p) }
  const changed = GRID_FACTORS.filter((f) => priorities[f.id] !== DEFAULT_PRIORITIES[f.id])
  const format = FORMATS.find((x) => x.w === priorities.statics) ?? FORMATS[0]
  const way = SAMPLES_WAYS.find((x) => x.way === priorities.samplesWay) ?? SAMPLES_WAYS[0]
  return (
    <div className="rounded-xl border mb-3" style={{ borderColor: 'var(--border-2)' }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex flex-wrap items-center gap-2 px-3 py-2.5 text-left">
        <SlidersHorizontal size={14} style={{ color: PURPLE }} />
        <span className="text-[13px] font-semibold">Your priorities</span>
        <span className="text-[12px]" style={soft}>
          {[format.w ? `You make: ${format.label.toLowerCase()}` : '', ...changed.map((f) => `${f.label} ${sliderOfWeight(priorities[f.id])}`), priorities.samplesWay !== 'more' ? `A brand that sends samples: ${way.label.toLowerCase()}` : ''].filter(Boolean).join(' · ') || 'All normal. Tell MVP what matters to you and Best bets ranks for you.'}
        </span>
        <span className="ml-auto text-[12px] font-semibold underline" style={{ color: PURPLE }}>{open ? 'Done' : 'Change'}</span>
      </button>
      {open && (
        <div className="px-3 pb-3 grid gap-2 sm:grid-cols-2">
          <div className="sm:col-span-2 flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5" style={{ background: 'var(--surface-2)' }}>
            <div className="flex-1 min-w-[12rem]">
              <p className="text-[13px] font-semibold leading-tight inline-flex items-center gap-1"><ImageIcon size={13} /> What you make</p>
              <p className="text-[12px] leading-snug" style={soft}>{format.says}</p>
            </div>
            <div className="flex flex-wrap shrink-0 rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border-2)' }} role="group" aria-label="What you make">
              {FORMATS.map((x) => {
                const on = priorities.statics === x.w
                return (
                  <button key={x.w} onClick={() => onChange({ ...priorities, statics: x.w })} aria-pressed={on}
                    className="text-[12px] font-semibold px-2 py-1" style={on ? { background: PURPLE, color: '#fff' } : { color: 'var(--text-2)' }}>{x.label}</button>
                )
              })}
            </div>
          </div>
          {GRID_FACTORS.map((f) => {
            const v = sliderOfWeight(draft[f.id])
            return (
              <label key={f.id} className="flex flex-col gap-1 rounded-lg px-2 py-1.5" style={{ background: 'var(--surface-2)' }}>
                <span className="flex items-baseline gap-2">
                  <span className="flex-1 min-w-0 text-[13px] font-semibold leading-tight">{f.label}</span>
                  <span className="text-[13px] font-semibold tabular-nums" style={{ color: v === 0 ? 'var(--text-3)' : v > 50 ? GREEN : PURPLE }}>{v === 0 ? 'Off' : v}</span>
                </span>
                <span className="text-[12px] leading-snug" style={soft}>{f.says}</span>
                <input type="range" min={0} max={100} step={5} value={v} aria-label={`${f.label}: 0 leaves it out, 50 is normal, 100 counts double`}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.id]: weightOfSlider(Number(e.target.value)) }))}
                  onPointerUp={commit} onKeyUp={commit} onBlur={commit}
                  className="w-full accent-[var(--accent)]" />
              </label>
            )
          })}
          <div className="sm:col-span-2 flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5" style={{ background: 'var(--surface-2)' }}>
            <div className="flex-1 min-w-[12rem]">
              <p className="text-[13px] font-semibold leading-tight">A brand that sends free product is worth...</p>
              <p className="text-[12px] leading-snug" style={soft}>How samples move a brand, at the weight set on the Samples slider.</p>
            </div>
            <div className="flex flex-wrap shrink-0 rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border-2)' }} role="group" aria-label="A brand that sends free product is worth">
              {SAMPLES_WAYS.map((x) => {
                const on = priorities.samplesWay === x.way
                return (
                  <button key={x.way} onClick={() => onChange({ ...priorities, samplesWay: x.way })} aria-pressed={on} title={x.says}
                    className="text-[12px] font-semibold px-2 py-1 text-left leading-tight" style={on ? { background: PURPLE, color: '#fff' } : { color: 'var(--text-2)' }}>
                    {x.label}<span className="block font-normal text-[11px] opacity-80">{x.says}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
            <p className="flex-1 text-[12px]" style={note?.tone === 'warn' ? { color: AMBER } : soft}>
              {note ? note.text : 'Best bets ranks by these: 0 leaves a factor out, 50 is normal, 100 counts it double. It ranks again when you let go of a slider.'}
            </p>
            {(changed.length > 0 || priorities.samplesWay !== 'more') && (
              <button onClick={() => onChange({ ...DEFAULT_PRIORITIES, statics: priorities.statics, hideCats: priorities.hideCats })} className="text-[12px] font-semibold underline" style={{ color: PURPLE }}>Back to normal</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// The long Amazon lines flow as text, so on a phone they wrap as a sentence.
const LINE = 'text-[11px] font-semibold rounded-md px-2 py-0.5 leading-snug max-w-full'
const ICON = 'inline align-[-2px] mr-1'
const LINK = 'ml-1 underline whitespace-nowrap'

/** A brand on Amazon, as pills: your Amazon videos of its products (or its
 *  products in your storefront), and its Creator Connections campaigns.
 *  `links` off inside a button, where a link cannot go. Nothing shows when
 *  MVP found nothing. */
export function amazonPills(amazon: LiveAmazon | null | undefined, links = true): React.ReactNode[] {
  const parts: React.ReactNode[] = []
  if (!amazon) return parts
  if (amazon.yourVideos) {
    parts.push(
      <span key="v" className={LINE} style={{ background: 'rgba(22,163,74,0.14)', color: GREEN }}>
        <PlayCircle size={11} className={ICON} />You have {amazon.yourVideos} Amazon video{amazon.yourVideos === 1 ? '' : 's'} of its products
        {links && amazon.videoLinks[0] && <a href={amazon.videoLinks[0]} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className={LINK}>watch <ExternalLink size={9} className="inline align-[-1px]" /></a>}
      </span>,
    )
  } else if (amazon.storefront) {
    parts.push(<span key="s" className={LINE} style={{ background: 'rgba(22,163,74,0.10)', color: GREEN }}><ShoppingBag size={11} className={ICON} />{amazon.storefront} of its products in your storefront</span>)
  }
  if (amazon.ccCampaigns) {
    parts.push(
      <span key="cc" className={LINE} style={{ background: 'rgba(14,116,144,0.10)', color: '#0E7490' }} title="It runs Creator Connections campaigns on Amazon under the same brand name.">
        <ShoppingBag size={11} className={ICON} />On Amazon: Creator Connections{amazon.ccBestPct ? ` up to ${amazon.ccBestPct}%` : ''}
        {links && amazon.productUrl && <a href={amazon.productUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className={LINK}>see it <ExternalLink size={9} className="inline align-[-1px]" /></a>}
      </span>,
    )
  }
  return parts
}

/** The brand's Amazon pills on their own line, for any list of TRYBE brands. */
export function AmazonLine({ amazon, links = true, className = 'mt-1.5' }: { amazon: LiveAmazon | null | undefined; links?: boolean; className?: string }) {
  const parts = amazonPills(amazon, links)
  return parts.length ? <span className={`flex flex-wrap items-center gap-1.5 ${className}`}>{parts}</span> : null
}

/** THE PRODUCTS YOU FILMED (Seb, 2026-10-15: "show the amazon asin and
 *  product link that direct users to the amazon page or even better to the
 *  content on amazon they already produced"). One row per product: its name
 *  on Amazon, its ASIN (press to copy), its Amazon page and your videos of it.
 *  Nothing shows when MVP matched none. */
export function AmazonFilmedList({ products, title = 'Your Amazon videos of its products', className = 'mt-2' }: { products?: FilmedLive[] | null; title?: string; className?: string }) {
  if (!products?.length) return null
  const a = 'font-semibold underline inline-flex items-center gap-0.5 whitespace-nowrap'
  return (
    <div className={`${className} rounded-xl px-3 py-2.5`} style={{ background: 'rgba(22,163,74,0.07)' }}>
      <p className="text-[12px] font-semibold inline-flex items-center gap-1" style={{ color: GREEN }}><PlayCircle size={12} /> {title}</p>
      <ul className="mt-1.5 flex flex-col gap-2">
        {products.map((p) => (
          <li key={p.asin} className="text-[13px]">
            <span className="block leading-snug [overflow-wrap:anywhere]" style={{ color: 'var(--text)' }}>{p.title || 'Product on Amazon'}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1" style={{ color: GREEN }}>
              <CopyAsin asin={p.asin} />
              <a href={p.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className={a}>Amazon page <ExternalLink size={10} /></a>
              {p.videos.map((v, i) => (
                <a key={v} href={v} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className={a}>
                  <PlayCircle size={11} /> {p.videos.length === 1 ? 'Your video' : `Video ${i + 1}`}
                </a>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CopyAsin({ asin }: { asin: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" title="Copy the ASIN"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); void navigator.clipboard?.writeText(asin).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {}) }}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[12px] font-semibold" style={{ background: 'rgba(22,163,74,0.12)' }}>
      ASIN {asin} {copied ? <Check size={10} /> : <Copy size={10} />}
    </button>
  )
}

/** One TRYBE product you already filmed on Amazon. */
export function ProductAmazon({ match, links = true }: { match: { yourVideos: number; videoLinks: string[] } | null | undefined; links?: boolean }) {
  if (!match?.yourVideos) return null
  return (
    <span className={`${LINE} inline-block mt-1`} style={{ background: 'rgba(22,163,74,0.14)', color: GREEN }}>
      <PlayCircle size={11} className={ICON} />You filmed this on Amazon{match.yourVideos > 1 ? ` (${match.yourVideos} videos)` : ''}
      {links && match.videoLinks[0] && <a href={match.videoLinks[0]} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className={LINK}>watch <ExternalLink size={9} className="inline align-[-1px]" /></a>}
    </span>
  )
}

/** A brand on Amazon, and TRYBE's own numbers for it, on its card. Only what
 *  is known shows; nothing is shown as zero for want of a number. */
export function BrandExtras({ amazon, stats }: { amazon?: LiveAmazon | null; stats?: DirStats | null }) {
  const pill = 'text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1'
  const days = stats?.joinedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(stats.joinedAt)) / 86_400_000)) : null
  const parts: React.ReactNode[] = amazonPills(amazon)
  const quiet = { background: 'var(--surface-2)', color: 'var(--text-2)' }
  // Its posts, as TrybeDaily counts them: all time, and the last 30 days.
  if (stats?.videosApproved != null) parts.push(<span key="va" className={pill} style={quiet}>{stats.videosApproved.toLocaleString()} video{stats.videosApproved === 1 ? '' : 's'} approved{stats.videos30d != null ? `, ${stats.videos30d.toLocaleString()} in the last 30 days` : ''}</span>)
  else if (stats?.videos30d != null) parts.push(<span key="v30" className={pill} style={quiet}>{stats.videos30d.toLocaleString()} video{stats.videos30d === 1 ? '' : 's'} approved in the last 30 days</span>)
  if (stats?.paidOut != null && stats.paidOut > 0) parts.push(<span key="po" className={pill} style={quiet}>Paid creators ${Math.round(stats.paidOut).toLocaleString()}</span>)
  if (stats?.samples === true) parts.push(<span key="sa" className={pill} style={quiet}>Sends samples</span>)
  if (stats?.samples === false) parts.push(<span key="sn" className={pill} style={quiet}>No samples</span>)
  if (days != null) parts.push(<span key="d" className={pill} style={quiet}>{days <= 1 ? 'Joined TRYBE today' : `${days} days on TRYBE`}</span>)
  if (!parts.length) return null
  return <span className="flex flex-wrap items-center gap-1.5 mt-1.5">{parts}</span>
}

/** A brand's own website icon, else its first letter. */
export function BrandMark({ name, website, size = 40 }: { name: string; website: string | null; size?: number }) {
  const [bad, setBad] = useState(false)
  let host = ''
  try { host = website ? new URL(/^https?:/i.test(website) ? website : `https://${website}`).hostname : '' } catch { host = '' }
  const box = { width: size, height: size }
  if (!host || bad) {
    return <span className="shrink-0 rounded-lg inline-flex items-center justify-center font-semibold" style={{ ...box, background: 'rgb(var(--brand-rgb) / 0.12)', color: PURPLE, fontSize: size * 0.42 }} aria-hidden="true">{(name.trim()[0] || '?').toUpperCase()}</span>
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} alt="" loading="lazy" onError={() => setBad(true)}
    className="shrink-0 rounded-lg border object-contain p-1.5" style={{ ...box, borderColor: 'var(--border)', background: '#fff' }} />
}


/** WHAT TRYBE SHOWS CREATORS EARNED WITH IT (Seb, 2026-10-17: "do ... seven"):
 *  TRYBE's own payout range, and the range before when it went up lately. */
export function PaidOutChip({ bucket, up }: { bucket: string | null | undefined; up?: { before: string | null; after: string | null } | null }) {
  if (!bucket) return null
  return (
    <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help inline-flex items-center gap-1" style={{ background: 'rgba(22,163,74,0.10)', color: GREEN }}
      title={`What TRYBE shows creators have earned with it, as TRYBE's own range.${up?.before ? ` It was ${up.before} before: TRYBE raised it in the last 30 days.` : ''}`}>
      <DollarSign size={11} />Paid out {bucket}{up?.before ? <><TrendingUp size={11} className="ml-0.5" /> up from {up.before}</> : null}
    </span>
  )
}

/** On TikTok Shop, from its own website (Cole: more creators compete there). */
export function TikTokShopChip({ on }: { on: boolean | null | undefined }) {
  if (on !== true) return null
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }} title="Its own website links a TikTok Shop. Top TRYBE creators say brands that are only on TRYBE have less competition.">On TikTok Shop</span>
}

/** Add a brand to the side by side comparison, or take it off (lib/trybe-compare). */
export function CompareButton({ on, full, onClick }: { on: boolean; full: boolean; onClick: () => void }) {
  return (
    <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick() }} aria-pressed={on} disabled={!on && full}
      title={on ? 'In your comparison: press to take it out' : full ? 'Three brands are already in your comparison' : 'Compare it side by side with another brand'}
      className={`inline-flex items-center gap-0.5 text-[12px] font-semibold rounded-md px-1.5 py-0.5 disabled:opacity-40 ${on ? ON_TEXT : ''}`} style={on ? { background: 'rgb(var(--brand-rgb) / 0.10)' } : { color: 'var(--text-3)' }}>
      <ArrowLeftRight size={12} />{on ? 'Comparing' : 'Compare'}
    </button>
  )
}

/** Star and Pass on a brand's card. */
export function StarButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick() }} aria-pressed={on} aria-label={on ? 'Unstar' : 'Star'} title={on ? 'Starred: in your Starred filter' : 'Star it to find it again under Starred'}
      className="inline-flex items-center" style={{ color: on ? '#CA8A04' : 'var(--text-3)' }}>
      <Star size={15} fill={on ? '#CA8A04' : 'none'} />
    </button>
  )
}

export function PassButton({ passed, onClick, disabled }: { passed: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick() }} disabled={disabled}
      className="self-start shrink-0 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold border disabled:opacity-50"
      style={{ borderColor: 'var(--border-2)', color: 'var(--text-2)' }} title={passed ? 'Bring it back to the list' : 'Not for you: hide it from the list (you can undo)'}>
      {passed ? <><RotateCcw size={12} /> Undo pass</> : <><Ban size={12} /> Pass</>}
    </button>
  )
}

// ── WHAT A VIDEO PAYS, HOW CROWDED, NEW, STATICS (Seb, 2026-10-14) ─────────

export interface LivePayEst { dollars: number | null; basis: PayBasis; short: string; math: string[]; plus: string[]; capped: boolean; guaranteed: boolean; percent?: number | null; maxPer?: number | null }

const BASIS_WORDS: Record<PayBasis, string> = {
  yours: 'From your own results with it.',
  members: 'From MVP members\u2019 results with it.',
  terms: 'From its pay terms on TRYBE.',
  variable: 'It pays on results only.',
  unknown: 'Not known.',
}

/** The figure per approved video, with the math one press away. A figure
 *  from results, a fixed fee, results-only pay and unread terms each look
 *  different, so "no number" never passes for $0. */
/** WHAT A BRAND DOES, ON ITS ROW (Seb, 2026-12-08: "show the category for
 *  that brand so people don't have to click in each one to see what they
 *  do"). Its categories on TRYBE and the first line of its own description.
 *  A brand with neither says so, rather than leaving a blank that looks like
 *  a read that failed. */
export function BrandWhat({ categories, about, max = 3, className = '' }: { categories?: string[] | null; about?: string | null; max?: number; className?: string }) {
  const cats = Array.from(new Set((categories || []).map((c) => String(c).trim()).filter(Boolean))).slice(0, max)
  const line = String(about || '').replace(/\s+/g, ' ').trim()
  if (!cats.length && !line) return <span className={`block text-[12px] ${className}`} style={{ color: 'var(--text-3)' }}>No category or description on TRYBE yet</span>
  return (
    <span className={`flex flex-wrap items-center gap-1 ${className}`} data-brand-what>
      {cats.map((c) => <span key={c} className="text-[11px] font-medium rounded-md px-1.5 py-0.5" style={{ background: 'var(--surface-2, rgba(0,0,0,0.05))', color: 'var(--text-2)' }}>{c}</span>)}
      {line && <span className="basis-full text-[12px] line-clamp-1" style={{ color: 'var(--text-3)' }} title={line}>{line}</span>}
    </span>
  )
}

/** THE CHIP FOLLOWS THE CARD (Seb, 2026-12-29): green only for a % of sales,
 *  red for a % of ad spend only, plain otherwise, so green means one thing. */
const PAY_CHIP_LOOK = {
  sales: { background: 'rgba(22,163,74,0.12)', color: GREEN },
  adSpend: { background: 'rgba(220,38,38,0.10)', color: '#DC2626' },
  plain: { background: 'var(--surface-2)', color: 'var(--text-2)' },
} as const

export function PayChip({ est, payText, basis }: { est: LivePayEst | null | undefined; payText?: string | null; basis?: string | null }) {
  const [open, setOpen] = useState(false)
  const style = basis === 'sales' ? PAY_CHIP_LOOK.sales : basis === 'adSpend' ? PAY_CHIP_LOOK.adSpend : PAY_CHIP_LOOK.plain
  if (!est) return payText ? <span className="text-[11px] font-semibold rounded-md px-2 py-0.5" style={style}>{payText}</span> : null
  return (
    <span className="inline-flex flex-col max-w-full">
      <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o) }} aria-expanded={open}
        className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 text-left" style={style}
        title={`${BASIS_WORDS[est.basis]}${payText ? ` TRYBE says: ${payText}` : ''}`}>
        <DollarSign size={11} />{est.basis === 'variable' && est.percent ? `${est.percent}% of sales` : est.short}{est.capped ? ' (capped)' : ''}{est.guaranteed && est.basis !== 'terms' ? ' · guaranteed part' : ''}
        <span className="underline font-normal ml-0.5">{open ? 'hide' : 'how?'}</span>
      </button>
      {/* THE CAP PER VIDEO, FLAGGED (Seb, 2026-11-18): its own red chip. */}
      {est.maxPer != null && <MaxPerChip max={est.maxPer} />}
      {open && (
        <span className="block text-[12px] mt-1 rounded-md px-2 py-1.5 leading-snug" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>
          {est.math.map((m) => <span key={m} className="block">{m}</span>)}
          {est.plus.map((m) => <span key={m} className="block">{m.charAt(0).toUpperCase() + m.slice(1)}.</span>)}
          {payText && <span className="block mt-0.5" style={soft}>TRYBE says: {payText}</span>}
          <span className="block mt-0.5" style={soft}>{BASIS_WORDS[est.basis]} For choosing brands only: never put a rate in a message to a TRYBE brand.</span>
        </span>
      )}
    </span>
  )
}

/** A brand that caps what one video can earn: flagged in red, with why. */
export function MaxPerChip({ max }: { max: number }) {
  return (
    <span className="mt-1 text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 w-fit" style={{ background: 'rgba(220,38,38,0.10)', color: '#DC2626' }}
      title={`It stops paying past ${maxWords(max)} for one video, however well that video sells. The video that sells best is the one that pays, so a cap holds back your best work.`}>
      Max {maxWords(max)} a video
    </span>
  )
}
/** "$5K", "$750", "$12.5K". Pure. */
export const maxWords = (max: number) => `$${max >= 1000 ? `${(Math.round(max / 100) / 10).toLocaleString('en-US')}K` : Math.round(max)}`

const CROWD_STYLE = {
  open: { background: 'rgba(22,163,74,0.14)', color: GREEN },
  filling: { background: 'rgba(180,83,9,0.12)', color: AMBER },
  crowded: { background: 'rgba(220,38,38,0.10)', color: '#DC2626' },
} as const

/** OPEN, FILLING or CROWDED, with why on hover and in words for screen readers. */
export function CrowdChip({ crowd, windowDays }: { crowd: CrowdRead | null | undefined; windowDays?: number | null }) {
  if (!crowd?.level) return null
  const note = crowd.days ? '' : windowDays == null ? ' The last 30 days show once MVP has a week of its own daily copies of TRYBE\u2019s list.' : ''
  return (
    <span className="text-[11px] font-semibold tracking-wider rounded-md px-2 py-0.5 cursor-help inline-flex items-center gap-1" style={CROWD_STYLE[crowd.level]} title={`${crowd.why}${note}`}>
      <Users size={10} />{CROWD_WORDS[crowd.level]}<span className="sr-only">: {crowd.why}</span>
    </span>
  )
}

const ROOM_PAY_STYLE = {
  strong: { background: 'rgba(22,163,74,0.14)', color: GREEN },
  fair: { background: 'rgba(180,83,9,0.12)', color: AMBER },
  weak: { background: 'rgba(220,38,38,0.10)', color: '#DC2626' },
} as const

/** ROOM AND PAY IN ONE (lib/trybe-finder roomPayOf): "Crowded but paying",
 *  with what to do and the figures on hover. When MVP cannot judge the pay,
 *  the crowd chip alone, as before. */
export function RoomPayChip({ roomPay, crowd, windowDays }: { roomPay: RoomPayRead | null | undefined; crowd: CrowdRead | null | undefined; windowDays?: number | null }) {
  if (!roomPay?.words || !roomPay.tone) return <CrowdChip crowd={crowd} windowDays={windowDays} />
  return (
    <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help inline-flex items-center gap-1" style={ROOM_PAY_STYLE[roomPay.tone]} title={roomPay.why}>
      <Users size={11} />{roomPay.words}<span className="sr-only">: {roomPay.why}</span>
    </span>
  )
}

/** How known a brand is (lib/brand-popularity, migration 452). */
export interface LivePopularity {
  website?: string | null
  web_domain?: string | null; web_rank?: number | null; web_rank_was?: number | null; web_rank_days?: number | null; web_rank_checked_at?: string | null
  google_searches?: number | null; google_phrases?: string[] | null; google_checked_at?: string | null
  meta_ads?: number | null; total_creators?: number | null; ads_per_creator?: number | null
  /** Meta ads per creator review on TRYBE, while TRYBE gives no creator counts. */
  ads_per_review?: number | null; review_count?: number | null
  /** Whether the Meta count is the brand's own (lib/trybe-pick metaTrustOf). */
  meta_trust?: MetaTrust | null; meta_ads_own?: number | null; meta_ads_sample?: number | null; name?: string
}
const SAID_STYLE = {
  good: { background: 'rgba(22,163,74,0.10)', color: GREEN },
  info: { background: 'var(--surface-2)', color: 'var(--text-2)' },
  bad: { background: 'rgba(220,38,38,0.08)', color: '#B91C1C' },
} as const
function SaidChip({ said, icon }: { said: Said; icon: React.ReactNode }) {
  return (
    <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help inline-flex items-center gap-1" style={SAID_STYLE[said.tone]} title={said.long}>
      {icon}{said.short}<span className="sr-only">: {said.long}</span>
    </span>
  )
}

/** TRYBE's rating: creators' stars of 5, and from how many reviews. */
export function RatingChip({ stars, reviews }: { stars: number | null | undefined; reviews?: number | null }) {
  if (stars == null) return null
  const says = `Creators\u2019 rating of this brand on TRYBE: ${stars} of 5 stars${reviews ? `, from ${reviews.toLocaleString()} review${reviews === 1 ? '' : 's'}` : ''}.`
  return (
    <span className="text-[12px] font-medium inline-flex items-center gap-1 cursor-help tabular-nums" style={{ color: 'var(--text-2)' }} title={says}>
      <Star size={11} fill="currentColor" style={{ color: stars >= 4.5 ? '#CA8A04' : 'var(--text-3)' }} /><span>{stars.toFixed(1)}{reviews ? ',' : ''}</span>{reviews ? <span className="font-normal" style={{ color: 'var(--text-3)' }}>{reviews.toLocaleString()} review{reviews === 1 ? '' : 's'}</span> : null}<span className="sr-only">: {says}</span>
    </span>
  )
}

/** Ads per creator (when asked), the website's rank and Google's searches,
 *  each with why on hover. A signal not read shows nothing; the list says
 *  how many were read (Star brands). */
export function PopularityChips({ b, perCreator = false }: { b: LivePopularity; perCreator?: boolean }) {
  const ads = !perCreator || typeof b.meta_ads !== 'number' ? null
    : b.ads_per_creator != null && typeof b.total_creators === 'number' ? adsPerCreatorWords(b.meta_ads, b.total_creators)
      : b.ads_per_review != null && typeof b.review_count === 'number' ? adsPerReviewWords(b.meta_ads, b.review_count) : null
  const web = b.website ? webRankWords({ checked: !!b.web_rank_checked_at, domain: b.web_domain ?? null, rank: b.web_rank ?? null, was: b.web_rank_was, days: b.web_rank_days }) : null
  const google = googleWords({ checked: !!b.google_checked_at, searches: b.google_searches ?? null, phrases: b.google_phrases })
  // A Meta count that is not the brand's own says so, wherever it shows.
  const notOwn = typeof b.meta_ads === 'number' && b.meta_trust ? metaTrustWords(b.meta_trust, { name: b.name || 'its name', count: b.meta_ads, own: b.meta_ads_own, sample: b.meta_ads_sample }) : null
  if (!ads && !web && !google && !notOwn) return null
  return (
    <>
      {notOwn && <SaidChip said={{ short: `Meta: ${notOwn.short.toLowerCase()}`, long: notOwn.long, tone: 'bad' }} icon={<Megaphone size={11} />} />}
      {ads && <SaidChip said={ads} icon={<Megaphone size={11} />} />}
      {web && <SaidChip said={web} icon={<Globe size={11} />} />}
      {google && <SaidChip said={google} icon={<Search size={11} />} />}
    </>
  )
}

/** What it pays TRYBE creators a month, estimated, with the math in the
 *  hover. Nothing when MVP cannot estimate it (the filter note counts those). */
export function SpendChip({ spend }: { spend: SpendRead | null | undefined }) {
  if (!spend || spend.dollars == null || !spend.short) return null
  return (
    <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help inline-flex items-center gap-1" style={spend.dollars > 0 ? { background: 'rgba(14,116,144,0.10)', color: '#0E7490' } : { background: 'var(--surface-2)', color: 'var(--text-3)' }} title={spend.why}>
      <DollarSign size={11} />{spend.short}<span className="sr-only">: {spend.why}</span>
    </span>
  )
}

/** What the estimates rest on, for the list as a whole: how many brands have
 *  one and from what, and why the rest do not. */
export function SpendNote({ known, windowDays }: { known: { recent: number; lifetime: number; none: number } | null | undefined; windowDays?: number | null }) {
  if (!known) return null
  const have = known.recent + known.lifetime
  const total = have + known.none
  if (!total) return null
  const parts = [`What each brand pays TRYBE creators a month: MVP estimates ${have.toLocaleString()} of these ${total.toLocaleString()}.`]
  if (known.recent) parts.push(`${known.recent.toLocaleString()} from the last ${windowDays ?? 30} days (videos approved times pay per video).`)
  if (known.lifetime) parts.push(`${known.lifetime.toLocaleString()} from the brand\u2019s average since it joined TRYBE (what TRYBE shows creators earned, over its months there).`)
  if (windowDays == null) parts.push('The last 30 days count starts once MVP has a week of its own daily copies of TRYBE\u2019s list.')
  if (known.none) parts.push(`${known.none.toLocaleString()} have no figure yet: TRYBE shows no pay, earnings or join date MVP can use.`)
  parts.push('No platform shows a brand\u2019s real ad budget, so this is the honest figure. Hover one to see the math.')
  return <p className="text-[12px] mt-3" style={soft}>{parts.join(' ')}</p>
}

export function NewChip({ on }: { on: boolean | undefined }) {
  if (!on) return null
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1" style={{ background: PURPLE, color: '#fff' }} title="New on TRYBE: joined in the last 30 days, or MVP first saw it in the last 14.">New</span>
}

/** WHO COUNTS ITS SALES (Seb, 2026-12-18): Trybe's own tracking or Meta's
 *  numbers, from its pay rule on TRYBE, with what it means in the hover.
 *  Nothing for a brand paying nothing on sales. */
export function CountedByChip({ by }: { by: SalesCountedBy | null | undefined }) {
  if (!by) return null
  const w = COUNTED_BY_WORDS[by]
  const style = by === 'platform' ? { background: 'rgba(14,116,144,0.10)', color: '#0E7490' } : by === 'trybe' ? { background: 'rgb(var(--brand-rgb) / 0.08)', color: PURPLE } : { background: 'var(--surface-2)', color: 'var(--text-2)' }
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help" style={style} title={`${w.says} ${COUNTED_BY_FROM}`}>{w.chip}</span>
}

/** What it sells, with why in the hover; nothing when MVP cannot tell. */
export function SellsChip({ sells }: { sells: SellsRead | null | undefined }) {
  if (!sells?.kind) return null
  const also = sells.kinds.filter((k) => k !== sells.kind).map((k) => SELLS_WORDS[k].chip.toLowerCase())
  const why = `${SELLS_WORDS[sells.kind].says} Why MVP thinks so: ${sells.why.join('; ')}.${also.length ? ` Also looks like ${also.join(' and ')}.` : ''}`
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }} title={why}>{SELLS_WORDS[sells.kind].chip}{also.length ? ` + ${also.join(' + ')}` : ''}</span>
}

export function StaticsChip({ on }: { on: boolean | null | undefined }) {
  if (!on) return null
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }} title="Its own words say it takes photo (static) ads too."><ImageIcon size={11} />Takes statics</span>
}

// ── HUNTR'S IDEAS (Seb, 2026-10-14: "do 1,2,3,4,5") ─────────────────────────

/** One tap lists: each sets the filters and the sort in one go. */
export type PresetId = 'untapped' | 'new' | 'spenders' | 'fast' | 'pays' | 'budgets' | 'retainers' | 'filmed'
export const PRESETS: Array<{ id: PresetId; label: string; says: string; filters: FinderFilters; sort: 'picks' | 'pay' | 'spend' }> = [
  { id: 'untapped', label: 'Untapped', says: 'Spending on ads (Meta ads or TRYBE’s Top 100) with 30 creators or fewer: the budget is there and few creators share it.', filters: { ...NO_FILTERS, spending: true, maxCreators: 30 }, sort: 'picks' },
  { id: 'new', label: 'New on TRYBE', says: 'Joined TRYBE in the last 30 days, or new to MVP in the last 14, best bets first. Get in early and become one of their top creators.', filters: { ...NO_FILTERS, newOnly: true }, sort: 'picks' },
  { id: 'spenders', label: 'Big spenders', says: 'Every brand spending on ads now, best bets first.', filters: { ...NO_FILTERS, spending: true }, sort: 'picks' },
  { id: 'fast', label: 'Fast deciders', says: 'Brands that decide videos in 5 days or less, from MVP members’ results.', filters: { ...NO_FILTERS, fastReview: true }, sort: 'picks' },
  { id: 'pays', label: 'Pays $25+ a video', says: 'At least $25 per approved video, from your results, members’ results or its fee. A brand with no pay figure is left out. Highest first.', filters: { ...NO_FILTERS, minPerVideo: 25 }, sort: 'pay' },
  { id: 'retainers', label: 'Offers retainers', says: 'Brands that offer creators a retainer, in their TRYBE pay terms or their own words, highest pay first. Each says where MVP read it.', filters: { ...NO_FILTERS, retainer: true }, sort: 'pay' },
  // MATCH MY TIKTOK (Seb, 2026-11-09): the TRYBE brands you already filmed.
  { id: 'filmed', label: 'You filmed on TikTok', says: 'TRYBE brands you already filmed on TikTok, from Match my TikTok: your videos\u2019 product tags, @tags and captions. Best bets first.', filters: { ...NO_FILTERS, filmed: true }, sort: 'picks' },
  { id: 'budgets', label: 'Big creator budgets', says: 'Pays TRYBE creators about $1,000 a month or more, estimated from its videos approved in the last 30 days and its pay per video. Biggest first. A brand MVP cannot estimate is left out.', filters: { ...NO_FILTERS, minSpend: 1000 }, sort: 'spend' },
]
const sameFilters = (a: FinderFilters, b: FinderFilters) => (Object.keys({ ...a, ...b }) as Array<keyof FinderFilters>).every((k) => (a[k] || null) === (b[k] || null))
export const presetOf = (f: FinderFilters, sort: string): PresetId | null => PRESETS.find((p) => p.sort === sort && sameFilters(p.filters, f))?.id ?? null

export function FinderPresets({ filters, sort, onPick, noCreators = false }: { filters: FinderFilters; sort: string; onPick: (p: (typeof PRESETS)[number] | null) => void; noCreators?: boolean }) {
  const on = presetOf(filters, sort)
  return (
    <div className="flex flex-wrap items-center gap-1.5 mb-2.5" role="group" aria-label="Quick lists">
      <span className="text-[12px] mr-1" style={soft}>Quick lists</span>
      {/* Untapped is Big spenders plus a creator limit: with no creator
          counts from TRYBE it would list the same brands, so it is not offered. */}
      {PRESETS.filter((p) => !(noCreators && p.filters.maxCreators)).map((p) => (
        <button key={p.id} onClick={() => onPick(on === p.id ? null : p)} aria-pressed={on === p.id} title={noCreators && p.filters.maxCreators ? `${p.says} TRYBE\u2019s brand list gives no creator counts yet, so the creator limit cannot narrow it.` : p.says}
          className={chip} style={on === p.id ? { background: GREEN, borderColor: GREEN, color: '#fff' } : { borderColor: 'var(--border-2)' }}>{p.label}</button>
      ))}
    </div>
  )
}

const VERDICT_STYLE = {
  strong: { background: 'rgba(22,163,74,0.14)', color: GREEN },
  good: { background: 'rgba(22,163,74,0.07)', color: GREEN },
  look: { background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE },
  skip: { background: 'var(--surface-2)', color: 'var(--text-3)' },
  unknown: { background: 'var(--surface-2)', color: 'var(--text-3)' },
} as const

/** A PLAIN VERDICT ON EVERY BRAND (Huntr's five): Strong pick (apply now,
 *  when you have not asked it yet), Good fit, Worth a look, Skip it, or
 *  Limited data so far: the Best bet score in words. */
export function VerdictChip({ score, read, untouched = false, notFit = false, isNew = false }: { score: number | undefined; read: number | undefined; untouched?: boolean; /** MVP judged it not a fit for your channel: said instead of a pick. */ notFit?: boolean; /** New on TRYBE: too early to tell, said instead of limited data. */ isNew?: boolean }) {
  if (score == null) return null
  const v = verdictOf(score, read ?? 0)
  if (notFit) {
    return (
      <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help" style={VERDICT_STYLE.skip}
        title={`MVP judged it not a fit for your channel. Its Best bet score is ${score}, which rates the brand for any creator; writing it a message puts it back on your list.`}>
        {verdictLine(v, untouched, true)}
      </span>
    )
  }
  return (
    <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help" style={VERDICT_STYLE[v]}
      title={v === 'unknown' ? (isNew ? NEW_BRAND_WHY : 'MVP has read fewer than two signals for this brand, so it does not judge it yet.') : `Best bet ${score}, weighed by Your priorities and your niches. ${VERDICT_FROM.strong} and up is a strong pick, ${VERDICT_FROM.good} a good fit, ${VERDICT_FROM.look} worth a look, under ${VERDICT_FROM.look} a skip.`}>
      {verdictLine(v, untouched, false, isNew)}{v !== 'unknown' ? ` · ${score}` : ''}
    </span>
  )
}

/** How fast the brand decides videos, from MVP members' results. */
export function ReviewChip({ review }: { review: { reviewDays?: number | null; slowShare?: number | null } | null | undefined }) {
  const w = reviewWords(review)
  if (!w) return null
  const style = w.tone === 'good' ? { background: 'rgba(22,163,74,0.12)', color: GREEN } : w.tone === 'bad' ? { background: 'rgba(180,83,9,0.12)', color: AMBER } : { background: 'var(--surface-2)', color: 'var(--text-2)' }
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 cursor-help" style={style} title="From MVP members' own videos with this brand: how long it takes to approve or reject one (the middle member), and how many wait over a week. Shown once 5 members have results."><Clock size={11} />{w.text}</span>
}

/** FILTERS IN ONE COLUMN (labs-preview trybe_layout; Seb, 2026-11-08: "when
 *  I'm searching for brands, I feel like it's still a mess to filter. It
 *  should be a lot easier to find brands"). Every filter is in view at once,
 *  in a column beside the brands, the way a shop lays out its filters: quick
 *  lists, niche, pay, room, the brand, what it sells. Each is a plain tick or
 *  a number, never hidden in a panel, and the same chips with an x say what is
 *  on above the brands. On a phone the column opens from a Filters button. */
/** CATEGORIES YOU DON'T WANT (Seb, 2026-11-29, Oink Blue: "build all
 *  five"): a brand in any category ticked here is hidden from Find brands and
 *  counted in the note under the list. Nothing is hidden unless it is picked.
 *  MVP's preset hides what is not a product you film (lib/trybe-finder HIDE_PRESET). */
export function HideCategories({ options, hidden, onChange }: { options: string[]; hidden: string[]; onChange: (c: string[]) => void }) {
  const [all, setAll] = useState(false)
  const isOff = (c: string) => hidden.some((h) => h.toLowerCase() === c.toLowerCase())
  const list = [...options.filter(isOff), ...options.filter((c) => !isOff(c))]
  const shown = all ? list : list.slice(0, Math.max(12, hidden.length))
  const preset = presetHidden(options)
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
        <button type="button" onClick={() => onChange(Array.from(new Set([...hidden, ...preset])))} disabled={!preset.length || preset.every(isOff)}
          className="rounded-md border px-2 py-0.5 text-[12px] font-semibold disabled:opacity-40" style={{ borderColor: 'var(--border-2)' }}
          title={`Hide what is not a product you film: ${preset.slice(0, 8).join(', ')}${preset.length > 8 ? '...' : ''}`}>Use MVP&rsquo;s preset</button>
        <button type="button" onClick={() => onChange([])} disabled={!hidden.length} className="rounded-md border px-2 py-0.5 text-[12px] font-semibold disabled:opacity-40" style={{ borderColor: 'var(--border-2)' }}>Clear all</button>
        <span className="text-[12px]" style={soft}>{hidden.length ? `${hidden.length} hidden` : 'nothing hidden'}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((c) => {
          const off = isOff(c)
          return (
            <button key={c} type="button" aria-pressed={off} onClick={() => onChange(off ? hidden.filter((h) => h.toLowerCase() !== c.toLowerCase()) : [...hidden, c])}
              className="rounded-full border px-2 py-0.5 text-[12px] leading-tight" title={off ? `Hidden: press to show ${c} again` : `Hide ${c}`}
              style={off ? { background: 'var(--text)', color: 'var(--bg)', borderColor: 'var(--text)', textDecoration: 'line-through' } : { borderColor: 'var(--border-2)', color: 'var(--text-2)' }}>{c}</button>
          )
        })}
      </div>
      {list.length > shown.length || all ? (
        <button type="button" onClick={() => setAll((v) => !v)} className={`mt-1 text-[13px] font-semibold ${ON_TEXT}`}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>
      ) : null}
      <p className="text-[12px] mt-1" style={soft}>Saved with Your priorities. Changes apply at once.</p>
    </div>
  )
}

/** WHERE YOUR BRANDS STAND, AND THE LIST IN ONE LINE (Oink's tally and its
 *  Untouched, Requested, Joined, Passed chips). With no chip picked the list
 *  is the usual one: brands you have not messaged, written to or passed on.
 *  A count MVP could not read is left out, never shown as 0. */
export function FinderStanding({ statuses, onStatuses, tally }: {
  statuses: BrandStatus[]
  onStatuses: (s: BrandStatus[]) => void
  tally: { catalog: number | null; fit: number; collectedAt: string | null; joined: number | null; requested: number | null; passed: number | null; byStatus?: Record<string, number> } | null | undefined
}) {
  const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? `${m}m ago` : m < 48 * 60 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)} days ago` }
  const bits = tally ? [
    tally.catalog != null ? `Catalogue ${tally.catalog.toLocaleString()}` : null,
    `${tally.fit.toLocaleString()} fit your filters`,
    tally.collectedAt ? `updated ${ago(tally.collectedAt)}` : null,
    tally.joined != null ? `${tally.joined.toLocaleString()} joined` : null,
    tally.requested != null ? `${tally.requested.toLocaleString()} requested` : null,
    tally.passed != null ? `${tally.passed.toLocaleString()} passed` : null,
  ].filter(Boolean) : []
  return (
    <div className="mb-2">
      {bits.length > 0 && <p className="text-[13px] tabular-nums" style={{ color: 'var(--text-2)' }}>{bits.join(' \u00b7 ')}</p>}
      <div className="flex flex-wrap items-center gap-1.5 mt-1.5" role="group" aria-label="Where the brand stands with you">
        <span className="text-[11px] font-semibold mr-1" style={{ color: 'var(--text-3)' }}>Standing</span>
        {BRAND_STATUSES.map((b) => {
          const on = statuses.includes(b.id)
          const n = tally?.byStatus?.[b.id]
          return (
            <button key={b.id} type="button" aria-pressed={on} title={b.says} onClick={() => onStatuses(on ? statuses.filter((x) => x !== b.id) : [...statuses, b.id])}
              className="rounded-full border px-2.5 py-0.5 text-[13px] font-semibold" style={on ? { background: PURPLE, borderColor: PURPLE, color: '#fff' } : { borderColor: 'var(--border-2)', color: 'var(--text-2)' }}>
              {b.label}{typeof n === 'number' ? <span className="ml-1 font-normal opacity-80 tabular-nums">{n.toLocaleString()}</span> : null}
            </button>
          )
        })}
        {statuses.length > 0 && <button type="button" onClick={() => onStatuses([])} className="text-[12px] font-semibold underline ml-1" style={{ color: PURPLE }}>The usual list</button>}
      </div>
    </div>
  )
}

export function FinderSidebar({ filters, onFilters, pay, pays, onPay, sort, onPreset, noCreators = false, niches, nicheOptions, onNiches, extra, hideCats = [], onHideCats }: {
  filters: FinderFilters
  onFilters: (f: FinderFilters) => void
  pay: string
  pays: PickOption[]
  onPay: (p: string) => void
  sort: string
  onPreset: (p: (typeof PRESETS)[number] | null) => void
  noCreators?: boolean
  niches: string[]
  nicheOptions: string[]
  onNiches: (n: string[]) => void
  /** Your priorities, at the foot of the column. */
  extra?: React.ReactNode
  /** Categories you don't want (kept with Your priorities). */
  hideCats?: string[]
  onHideCats?: (c: string[]) => void
}) {
  const [allNiches, setAllNiches] = useState(false)
  const preset = presetOf(filters, sort)
  const isOn = (n: string) => niches.some((o) => o.toLowerCase() === n.toLowerCase())
  const box = 'w-4 h-4 shrink-0 accent-[var(--accent)] cursor-pointer'
  const rowCls = 'flex items-center gap-2 py-[5px] text-[13px] leading-tight cursor-pointer rounded-md hover:bg-[color:var(--surface-2)] -mx-1.5 px-1.5'
  // PAID BY ANY OF THESE (Oink's "Paid only by"): as many kinds as you tick.
  const paySet = new Set(pay === pays[0]?.id ? [] : pay.split(','))
  const payTicks = (
    <div role="group" aria-label="Paid by any of these">
      <p className="text-[12px] mb-0.5" style={soft}>Paid by any of these</p>
      {pays.filter((o) => o.id !== pays[0]?.id).map((o) => {
        const on = paySet.has(o.id)
        return (
          <label key={o.id} className={rowCls} title={o.says}>
            <input type="checkbox" className={box} checked={on} onChange={() => { const n = new Set(paySet); if (on) n.delete(o.id); else n.add(o.id); onPay(pays.filter((x) => n.has(x.id)).map((x) => x.id).join(',') || pays[0].id) }} />
            <span className={on ? 'font-semibold' : undefined}>{o.label}</span>
          </label>
        )
      })}
    </div>
  )
  const tick = (k: ToggleKey, title?: string) => (
    <label key={k} className={rowCls} title={title}>
      <input type="checkbox" className={box} checked={!!filters[k]} onChange={() => onFilters({ ...filters, [k]: !filters[k] })} />
      <span className={filters[k] ? 'font-semibold' : undefined}>{TOGGLE_WORDS[k]}</span>
    </label>
  )
  const num = (k: NumberKey, before: string, after: string, title: string, step?: number) => (
    <label key={k} className="flex flex-wrap items-center gap-x-1.5 gap-y-1 py-[5px] text-[13px] leading-tight" title={title}>
      <span>{before}</span>
      <input type="number" inputMode={step ? 'decimal' : 'numeric'} min={step ?? 1} step={step ?? 1} value={filters[k] ?? ''} placeholder="any"
        onChange={(e) => { const n = Number(e.target.value); onFilters({ ...filters, [k]: e.target.value && Number.isFinite(n) && n > 0 ? n : null }) }}
        className="w-[4.5rem] rounded-md border px-1.5 py-0.5 text-center tabular-nums font-semibold bg-transparent outline-none focus:ring-2 focus:ring-[color:var(--accent)]/40"
        style={{ borderColor: filters[k] ? PURPLE : 'var(--border-2)', color: 'var(--text)' }} aria-label={`${before} ${after}`.trim()} />
      <span>{after}</span>
    </label>
  )
  const radio = (name: string, value: string, options: PickOption[], onChange: (v: string) => void) => (
    <div role="radiogroup" aria-label={name}>
      {options.map((o) => (
        <label key={o.id} className={rowCls} title={o.says}>
          <input type="radio" name={name} className={box} checked={value === o.id} onChange={() => onChange(o.id)} />
          <span className={value === o.id && o.id !== options[0].id ? 'font-semibold' : undefined}>{o.label}</span>
        </label>
      ))}
    </div>
  )
  const section = (title: string, count: number, children: React.ReactNode) => (
    <section className="py-3 border-t first:border-t-0 first:pt-0" style={{ borderColor: 'var(--border)' }}>
      <h3 className="flex items-center gap-2 text-[11px] font-semibold mb-1" style={{ color: 'var(--text-3)' }}>
        {title}
        {count > 0 && <span className="ml-auto rounded-full px-1.5 min-w-[18px] text-center text-[11px] leading-[18px] tabular-nums normal-case tracking-normal" style={{ background: PURPLE, color: '#fff' }}>{count}</span>}
      </h3>
      {children}
    </section>
  )
  const nicheList = [...nicheOptions.filter(isOn), ...nicheOptions.filter((n) => !isOn(n))]
  const NICHES_FIRST = 8
  const shownNiches = allNiches ? nicheList : nicheList.slice(0, Math.max(NICHES_FIRST, niches.length))
  const payCount = paySet.size + [filters.retainer, filters.minPerVideo, filters.minSpend, filters.paidCreators, filters.tierUp, filters.noCap].filter(Boolean).length
  const roomCount = [filters.openOnly, filters.newOnly, filters.roomAndPay, filters.maxCreators, filters.maxVideos].filter(Boolean).length
  const brandCount = [filters.minRating, filters.spending, filters.fastReview, filters.approves, filters.samples, filters.onAmazon, filters.filmed, filters.tiktokShop, filters.starred].filter(Boolean).length
  const anyOn = payCount + roomCount + brandCount + (filters.sells ? 1 : 0) + (filters.countedBy ? 1 : 0) > 0
  return (
    <div role="region" aria-label="Filters" className="text-[13px]">
      {section('Quick lists', preset ? 1 : 0, (
        <div className="flex flex-col">
          {PRESETS.filter((p) => !(noCreators && p.filters.maxCreators)).map((p) => (
            <button key={p.id} type="button" onClick={() => onPreset(preset === p.id ? null : p)} aria-pressed={preset === p.id} title={p.says}
              className="text-left rounded-md -mx-1.5 px-1.5 py-[5px] text-[13px] leading-tight hover:bg-[color:var(--surface-2)]"
              style={preset === p.id ? { background: GREEN, color: '#fff', fontWeight: 700 } : undefined}>
              {p.label}
            </button>
          ))}
        </div>
      ))}
      {nicheOptions.length > 0 && section('Niche', niches.length, (
        <div>
          {shownNiches.map((n) => (
            <label key={n} className={rowCls}>
              <input type="checkbox" className={box} checked={isOn(n)} onChange={() => onNiches(isOn(n) ? niches.filter((o) => o.toLowerCase() !== n.toLowerCase()) : niches.length < 12 ? [...niches, n] : niches)} />
              <span className={isOn(n) ? 'font-semibold' : undefined}>{n}</span>
            </label>
          ))}
          {nicheList.length > shownNiches.length || allNiches ? (
            <button type="button" onClick={() => setAllNiches((v) => !v)} className={`mt-1 text-[13px] font-semibold ${ON_TEXT}`}>
              {allNiches ? 'Show fewer' : `Show all ${nicheList.length}`}
            </button>
          ) : null}
        </div>
      ))}
      {onHideCats && nicheOptions.length > 0 && section('Categories you don\u2019t want', hideCats.length, (
        <HideCategories options={nicheOptions} hidden={hideCats} onChange={onHideCats} />
      ))}
      {section('Pay', payCount, (<>
        {payTicks}
        <div className="mt-1.5">
          {tick('noCap', 'Nothing caps what one video can earn. A brand whose pay MVP has not read is listed after the ones that pass.')}
          {tick('retainer', 'Brands that offer a retainer: in their pay terms on TRYBE, or in their own words to creators on TRYBE or their website. A brand that says nothing of one may still offer it in chat.')}
          {num('minPerVideo', 'At least $', 'a video', 'Pays at least this much per approved video: from your results with it, members’ results, or its flat fee and retainer. A brand with no dollar figure (a % of sales alone, or no pay on TRYBE) is left out.')}
          {num('minSpend', 'Pays creators $', 'a month+', 'Pays TRYBE creators at least this much a month, estimated: its videos approved in the last 30 days times what it pays per approved video. A brand MVP cannot estimate is left out.')}
          {tick('paidCreators', 'TRYBE says it has paid creators.')}
          {tick('tierUp', 'TRYBE’s payout tier for it went up in the last 30 days, in MVP’s daily log of TRYBE: it is paying creators more.')}
        </div>
      </>))}
      {section('Room for you', roomCount, (<>
        {tick('openOnly', noCreators ? 'Brands with room for you: few videos posted in the last 30 days (TRYBE gives no creator counts yet).' : 'Brands with room for you: few creators, and few joining or posting in the last 30 days.')}
        {tick('newOnly', 'New on TRYBE: joined in the last 30 days, or MVP first saw it in the last 14.')}
        {tick('roomAndPay', 'Not crowded, and pays well: the top of the Room and pay verdict, from how crowded it is and what a video, a month and its time on TRYBE pay.')}
        {!noCreators && num('maxCreators', 'Up to', 'creators', 'Fewer creators means more of the budget for you.')}
        {num('maxVideos', 'Up to', 'videos approved', 'Few videos approved so far: room for you.')}
      </>))}
      {section('The brand', brandCount, (<>
        {num('minRating', 'Rated', '★ or more', 'Creators’ rating of the brand on TRYBE, out of 5 stars. A rating counts once a brand has 3 reviews or more; one with fewer is left out.', 0.1)}
        {tick('spending', 'Meta ads running now, or videos in TRYBE’s Top 100.')}
        {tick('fastReview', 'Decides videos in 5 days or less, from MVP members’ results. Brands without enough members’ results are listed after.')}
        {tick('approves', 'MVP members’ videos with it are approved 60% of the time or more. Shown once 5 members have results with it; brands without enough are listed after.')}
        {tick('samples', 'Takes sample requests on TRYBE.')}
        {tick('onAmazon', 'Brands you already filmed on Amazon, have in your storefront, or that run Creator Connections on Amazon.')}
        {tick('filmed', 'Brands you already filmed on TikTok, from Match my TikTok: a video\u2019s product tag, your caption\u2019s @tag, or the brand or its product named in your caption.')}
        {tick('tiktokShop', 'Sells on TikTok Shop, from its own website. Brands whose website MVP has not checked yet are listed after.')}
        {tick('starred', 'Brands you starred.')}
      </>))}
      {section('Sells', filters.sells ? 1 : 0, radio('What it sells', filters.sells ?? 'any',
        [{ id: 'any', label: 'Anything', says: 'Every brand, whatever it sells.' }, ...SELLS.map((k) => ({ id: k, label: SELLS_WORDS[k].label, says: SELLS_WORDS[k].says }))],
        (v) => onFilters({ ...filters, sells: v === 'any' ? null : v as FinderFilters['sells'] })))}
      {section('Sales counted by', filters.countedBy ? 1 : 0, radio('Sales counted by', filters.countedBy ?? 'any', COUNTED_BY_OPTIONS,
        (v) => onFilters({ ...filters, countedBy: v === 'trybe' || v === 'platform' ? v : null })))}
      {extra && <div className="pt-3 border-t" style={{ borderColor: 'var(--border)' }}>{extra}</div>}
      {anyOn && (
        <button type="button" onClick={() => { onFilters(NO_FILTERS); onPay(pays[0].id) }} className={`mt-2 text-[13px] font-semibold underline ${ON_TEXT}`}>Clear every filter</button>
      )}
    </div>
  )
}

/** META ADS AND THE TOP 100 ON EVERY CARD (Seb, 2026-11-08: "things are still
 *  missing as far as information"). Both showed only under two sorts. A count
 *  that is not the brand's own is said by PopularityChips, never shown here as
 *  a number; one older than four weeks is not shown at all. */
/** AD MOMENTUM (Huntr's, lib/trybe-momentum): more Meta ads than about a
 *  month ago, or fewer, and the longest any of its own ads has run. Nothing
 *  when MVP has no earlier read to compare with and read none of its ads. */
export function momentumShort(m: AdMomentum | null | undefined): { text: string; tone: 'good' | 'bad' | 'info'; up: boolean | null } | null {
  if (!m) return null
  if (m.trend && m.from != null && m.to != null) {
    if (m.trend === 'rising') return { text: `More ads: ${m.from} to ${m.to}`, tone: 'good', up: true }
    if (m.trend === 'started') return { text: `Started ads: ${m.to} now`, tone: 'good', up: true }
    if (m.trend === 'falling') return { text: `Fewer ads: ${m.from} to ${m.to}`, tone: 'bad', up: false }
    if (m.trend === 'stopped') return { text: 'Stopped its ads', tone: 'bad', up: false }
  }
  if (m.longestDays != null && m.longestDays >= LONG_AD_DAYS) return { text: `An ad running ${m.longestDays} days`, tone: 'good', up: null }
  if (m.trend === 'steady' && m.to) return { text: `Ads steady at ${m.to}`, tone: 'info', up: null }
  return null
}

export function MomentumChip({ m }: { m: AdMomentum | null | undefined }) {
  const short = momentumShort(m)
  if (!short || !m) return null
  const day = (at: string | null) => (at ? new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '')
  const t = trendWords(m), l = longWords(m)
  const title = [t?.text, m.fromAt && m.toAt ? `Counted on ${day(m.fromAt)} and ${day(m.toAt)}.` : null, l?.text, m.adsRead ? `From ${m.adsRead} of its own ad${m.adsRead === 1 ? '' : 's'} in MVP\u2019s Meta ads gallery.` : null].filter(Boolean).join(' ')
  const style = short.tone === 'good' ? { background: 'rgba(22,163,74,0.12)', color: GREEN } : short.tone === 'bad' ? { background: 'rgba(220,38,38,0.08)', color: '#B91C1C' } : { background: 'var(--surface-2)', color: 'var(--text-2)' }
  return (
    <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 cursor-help" style={style} title={title}>
      {short.up === true ? <TrendingUp size={11} /> : short.up === false ? <TrendingDown size={11} /> : <Megaphone size={11} />}{short.text}
    </span>
  )
}

export function AdsChip({ count, fresh, trust, top100 }: { count: number | null | undefined; fresh: boolean | undefined; trust: MetaTrust | null | undefined; top100: number | null | undefined }) {
  const own = typeof count === 'number' && fresh && (!trust || trust === 'own' || trust === 'unchecked')
  const ads = own ? (count as number) : null
  const hits = typeof top100 === 'number' && top100 > 0 ? top100 : 0
  if (ads == null && !hits) return null
  return (<>
    {ads != null && (
      <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 cursor-help"
        style={ads > 0 ? { background: 'rgba(22,163,74,0.10)', color: GREEN } : { background: 'var(--surface-2)', color: 'var(--text-3)' }}
        title={ads > 0 ? `${ads.toLocaleString()} of its own ads running on Meta, counted in the last four weeks: it spends on ads.` : 'No ads of its own running on Meta at the last count.'}>
        <Megaphone size={11} />{ads > 0 ? `${ads.toLocaleString()} Meta ad${ads === 1 ? '' : 's'}` : 'No Meta ads'}
      </span>
    )}
    {hits > 0 && (
      <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 cursor-help" style={{ background: 'rgba(245,158,11,0.14)', color: AMBER }}
        title={`${hits} of its videos seen in TRYBE’s Top 100: it is putting ad money behind creators’ videos.`}>
        <TrendingUp size={11} />Top 100 {'×'}{hits}
      </span>
    )}
  </>)
}

/** How often MVP members' videos with it are approved (0 to 1), once five
 *  members have results. Nothing below that. */
export function ApprovalChip({ rate }: { rate: number | null | undefined }) {
  if (typeof rate !== 'number') return null
  const pct = Math.round(rate * 100)
  const style = rate >= 0.6 ? { background: 'rgba(22,163,74,0.12)', color: GREEN } : rate < 0.35 ? { background: 'rgba(180,83,9,0.12)', color: AMBER } : { background: 'var(--surface-2)', color: 'var(--text-2)' }
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 cursor-help" style={style} title={`MVP members’ videos with this brand are approved ${pct}% of the time. Shown once 5 members have results.`}><Check size={11} />Approves {pct}%</span>
}

/** How often it answers MVP members' requests, and the middle wait, once five
 *  members have messaged it. The only reply time anywhere: TRYBE shows none. */
export function RepliesChip({ replies }: { replies: { rate: number | null; days: number | null } | null | undefined }) {
  if (!replies || typeof replies.rate !== 'number') return null
  const pct = Math.round(replies.rate * 100)
  const style = replies.rate >= 0.5 ? { background: 'rgba(22,163,74,0.12)', color: GREEN } : replies.rate < 0.2 ? { background: 'rgba(180,83,9,0.12)', color: AMBER } : { background: 'var(--surface-2)', color: 'var(--text-2)' }
  const wait = replies.days != null ? `, about ${Math.max(1, Math.round(replies.days))} day${Math.round(replies.days) === 1 ? '' : 's'}` : ''
  return <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-1 cursor-help" style={style} title={`Of MVP members’ requests to this brand, it answered ${pct}%${replies.days != null ? `, in about ${Math.round(replies.days)} days (the middle wait)` : ''}. Shown once 5 members have messaged it.`}><Clock size={11} />Answers {pct}%{wait}</span>
}

/** A RETAINER, VERY VISIBLY (Seb, 2026-11-09: "we should actually show users
 *  very visibly if a brand is also offering retainers at times"). Gold, so
 *  it is not mistaken for a teal button or a grey fact; the words MVP read it
 *  from in the hover, and in the proof box under it. */
export function RetainerBadge({ retainer }: { retainer: RetainerRead | null | undefined }) {
  if (!retainer) return null
  // Set in its TRYBE terms: solid gold. Only mentioned in its own words: a
  // gold outline, so a mention never looks like a retainer TRYBE shows.
  const set = retainer.source === 'terms'
  return (
    <span className={`text-[12px] ${set ? 'font-semibold' : 'font-semibold'} rounded-full px-2.5 py-0.5 inline-flex items-center gap-1 cursor-help whitespace-nowrap`}
      style={set ? { background: '#F59E0B', color: '#1F1300' } : { border: '1.5px solid #F59E0B', color: 'var(--text)' }} title={retainerSource(retainer)}>
      <DollarSign size={12} style={set ? undefined : { color: '#D97706' }} />{retainerShort(retainer)}
    </span>
  )
}

/** YOU FILMED IT ON TIKTOK (Match my TikTok, Seb 2026-11-09). A link to the
 *  page that shows the videos and how MVP knows. */
export function FilmedChip({ filmed }: { filmed: { sureness: string; videos: number } | null | undefined }) {
  if (!filmed) return null
  const n = filmed.videos
  return (
    <a href="/trybe?tab=filmed" onClick={(e) => e.stopPropagation()} className="text-[12px] font-semibold rounded-full px-2.5 py-0.5 inline-flex items-center gap-1 whitespace-nowrap hover:brightness-95 bg-[rgba(13,148,136,0.14)] text-[#0F766E] dark:text-[#2DD4BF]"
      title={`${filmed.sureness === 'sure' ? 'Sure' : 'Likely'}: ${n} of your TikTok videos ${n === 1 ? 'shows' : 'show'} this brand. Open Match my TikTok to see ${n === 1 ? 'it' : 'them'} and how MVP knows.`}>
      <Clapperboard size={12} />Filmed on TikTok{n > 1 ? ` \u00b7 ${n} videos` : ''}
    </a>
  )
}

const day = (at: string | null) => { const t = at ? Date.parse(at) : NaN; return Number.isFinite(t) ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null }
/** One fact with where it came from and when: "(TRYBE, Nov 7)". */
const sourced = (l: ClaimProof['lines'][number]) => `${l.text} (${l.source}${day(l.at) ? `, ${day(l.at)}` : ''})`
/** A claim's facts as one hover text. */
export const proofTitle = (p: ClaimProof | null | undefined) => (!p ? undefined : [...p.lines.map(sourced), ...(p.missing ? [p.missing] : [])].join('\n') || undefined)

/** HOW MVP KNOWS (Seb, 2026-11-09: "How do we know for sure? What is the data
 *  backing it up from tribe?"). Under every brand: "Pays creators" and "Spends
 *  on ads", each with the facts behind it, where each came from and when it
 *  was read; green when something proves it, amber with why when nothing
 *  does yet. A retainer read from the brand's own words shows its sentence. */
export function BrandProof({ evidence, retainer }: { evidence: { pays: ClaimProof; ads: ClaimProof } | null | undefined; retainer?: RetainerRead | null }) {
  if (!evidence) return null
  const row = (label: string, p: ClaimProof) => (
    <div className="flex gap-2 items-start">
      <span className="shrink-0 mt-[1px] inline-flex items-center gap-1 text-[11px] font-semibold rounded-md px-1.5 py-0.5 whitespace-nowrap"
        style={p.confirmed ? { background: 'rgba(22,163,74,0.12)', color: GREEN } : { background: 'rgba(180,83,9,0.12)', color: AMBER }}>
        {p.confirmed ? <Check size={11} /> : <Clock size={11} />}{label}
      </span>
      <span className="text-[12px] leading-snug min-w-0" style={{ color: 'var(--text-2)' }}>
        {p.lines.map((l, i) => (
          <span key={i}>{i > 0 && <span aria-hidden="true" style={soft}>{' \u00b7 '}</span>}{l.text} <span className="whitespace-nowrap" style={soft}>({l.source}{day(l.at) ? `, ${day(l.at)}` : ''})</span></span>
        ))}
        {p.missing && <span className="block" style={{ color: AMBER }}>{p.missing}</span>}
      </span>
    </div>
  )
  return (
    <div className="mt-2 rounded-lg border px-2.5 py-2 space-y-1.5" style={{ borderColor: 'var(--border)' }} role="group" aria-label="How MVP knows">
      <p className="text-[11px] font-semibold" style={{ ...soft }}>How MVP knows</p>
      {row('Pays creators', evidence.pays)}
      {row('Spends on ads', evidence.ads)}
      {retainer && (
        <div className="flex gap-2 items-start">
          <span className="shrink-0 mt-[1px] inline-flex items-center gap-1 text-[11px] font-semibold rounded-md px-1.5 py-0.5 whitespace-nowrap" style={{ background: 'rgba(245,158,11,0.18)', color: AMBER }}><DollarSign size={11} />Retainer</span>
          <span className="text-[12px] leading-snug min-w-0" style={{ color: 'var(--text-2)' }}>{retainerSource(retainer)}</span>
        </div>
      )}
    </div>
  )
}
