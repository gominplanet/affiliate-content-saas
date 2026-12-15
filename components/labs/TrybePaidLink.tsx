'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PAID LINK CHECK, a tab of Ad Watch (lib/paid-link; Seb, 2026-12-15). Every
// video of yours TRYBE lists for 30 days, judged from TRYBE's own numbers:
// earnings, and link clicks old enough to have had their 7 days. The brands
// to check come first, with what Ad Watch read in Meta beside them, a Scan
// for just that brand, and the note TRYBE support asked for, for you to send.
// A read that failed is said, never shown as zeros.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, AlertTriangle, Check, Copy, Radar, Info } from 'lucide-react'
import { toast } from 'sonner'
import { readAds, readHookVideos } from './useTrybeAds'
import type { AdVideo } from '@/lib/trybe-ads'
import { paidCheck, metaLine, trybeNote, settledWindow, TRYBE_PAY_RULE, TRYBE_PAY_RULE_FROM, PAID_WORDS, PAID_ORDER, CHECK_CLICKS, PAID_READ_DAYS, type PaidRead, type PaidState } from '@/lib/paid-link'

const PURPLE = 'var(--accent)'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const RED = '#DC2626'
const soft = { color: 'var(--text-2)' }
const n = (x: number) => x.toLocaleString('en-US')
const TONE: Record<PaidState, string | undefined> = { check: RED, few: AMBER, zero: AMBER, waiting: undefined, 'no-clicks': undefined, unknown: AMBER, earning: GREEN }

/** Both lists by id, the first one's entry kept. */
function union(a: AdVideo[], b: AdVideo[] | undefined): AdVideo[] {
  const seen = new Set(a.map((v) => v.id))
  return [...a, ...(b ?? []).filter((v) => !seen.has(v.id))]
}

type Read = { check: PaidRead | null; why: string | null; cut: boolean; loading: boolean; shape?: string | null }

export default function TrybePaidLink({ metaOf, onScan, scanning }: {
  /** What Ad Watch read in Meta for this brand, or null when it has no row. */
  metaOf: (brandId: string | null, name: string) => { active: number; withMyId: number; scanned: boolean } | null
  /** Scan just this brand in Meta's Ad Library. */
  onScan?: (b: { brandId: string | null; name: string }) => void
  scanning: boolean
}) {
  const [r, setR] = useState<Read>({ check: null, why: null, cut: false, loading: true })
  const read = useCallback(async (fresh = false) => {
    setR((x) => ({ ...x, loading: true }))
    const fail = (e: unknown) => ({ read: null, problem: { kind: 'failed' as const, text: e instanceof Error ? e.message : 'SCOUT did not answer.' } })
    const [m, w] = await Promise.all([readAds('30d', fresh).catch(fail), readAds('7d', fresh).catch(fail)])
    if (!m.read) { setR({ check: null, why: m.problem?.text ?? 'TRYBE did not answer.', cut: false, loading: false }); return }
    if (m.read.source !== 'full') { setR({ check: null, why: m.problem?.text ?? 'Link clicks per video need SCOUT 1.47.0 or later.', cut: false, loading: false }); return }
    if (m.read.videosRead === false) { setR({ check: null, why: `TRYBE's list of your videos was not read: ${m.read.videosWhy ?? 'no reason given'}.`, cut: false, loading: false }); return }
    // The videos that earned nothing come last by earnings: the hook list reaches them.
    const [mh, wh] = await Promise.all([readHookVideos('30d', fresh).catch(() => null), readHookVideos('7d', fresh).catch(() => null)])
    const whole = (x: { rows?: number; listLimit?: number | null }) => x.rows != null && x.listLimit != null && x.rows < x.listLimit
    const month = union(m.read.videos, mh?.videos)
    const weekRead = w.read && w.read.source === 'full' && w.read.videosRead !== false ? w.read : null
    const week = weekRead ? union(weekRead.videos, wh?.videos) : null
    const weekWhole = !!weekRead && (whole(weekRead) || !!wh?.complete)
    setR({ check: paidCheck(month, week, weekWhole), why: null, cut: !(whole(m.read) || !!mh?.complete), loading: false, shape: m.read.shape ?? null })
  }, [])
  useEffect(() => { void read() }, [read])

  const note = useMemo(() => (r.check ? trybeNote(r.check.brands, new Date()) : ''), [r.check])
  const toCheck = r.check?.brands.filter((b) => b.check > 0) ?? []
  // No clicks sent for any video: nothing could be checked by clicks, said so, and the videos that earned nothing are listed by brand instead.
  const noClicks = !!r.check && r.check.videos.length > 0 && r.check.clicksKnown === 0
  const zeroBrands = r.check?.brands.filter((b) => b.zero > 0) ?? []
  const copy = async () => {
    try { await navigator.clipboard.writeText(note); toast.success('Copied. Send it to TRYBE support yourself.') } catch { toast.error('Could not copy: select the text and copy it.') }
  }

  return (
    <div className="text-[12.5px]">
      <p className="rounded-lg px-3 py-2 mb-2 inline-flex items-start gap-1.5" style={{ background: 'rgb(var(--brand-rgb) / 0.08)', color: 'var(--text)' }}>
        <Info size={14} className="mt-0.5 shrink-0" style={{ color: PURPLE }} /><span>{TRYBE_PAY_RULE} <span style={soft}>{TRYBE_PAY_RULE_FROM}</span></span>
      </p>
      <p className="mb-2" style={soft}>Each video of yours TRYBE lists for the last {PAID_READ_DAYS} days, judged from TRYBE&rsquo;s own numbers: what it earned, and its link clicks that are more than 7 days old, so their whole window has passed. {n(CHECK_CLICKS)} or more of those with not one paid order is the sign to check that brand&rsquo;s link. This is for brands that pay you a share of sales; a brand that pays only a flat fee pays nothing on orders.</p>

      {r.loading && <p className="inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your videos&rsquo; clicks and earnings from TRYBE, for 30 days and for 7…</p>}
      {!r.loading && !r.check && (
        <p className="rounded-lg px-3 py-2 mb-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>
          Nothing was checked: {r.why} <button onClick={() => void read(true)} className="font-semibold underline">Read TRYBE again</button>
        </p>
      )}

      {r.check && (
        <>
          <div className="flex flex-wrap gap-2 mb-2">
            {PAID_ORDER.filter((s) => r.check!.counts[s] > 0).map((s) => (
              <span key={s} className="rounded-lg border px-2.5 py-1" style={{ borderColor: 'var(--border-2)' }}>
                <span className="font-semibold tabular-nums" style={{ color: TONE[s] }}>{n(r.check!.counts[s])}</span> <span style={soft}>{PAID_WORDS[s].toLowerCase()}</span>
              </span>
            ))}
            {r.check.videos.length === 0 && <span style={soft}>TRYBE lists no video of yours with ads or clicks in the last {PAID_READ_DAYS} days.</span>}
          </div>
          {!r.check.recentKnown && <p className="mb-2" style={{ color: AMBER }}>TRYBE&rsquo;s 7 day list did not read, so no click is known to be past its window and nothing is flagged to check.</p>}
          {r.cut && <p className="mb-2" style={{ color: AMBER }}>TRYBE listed its top 100 videos by earnings and by hook rate; a video outside both is not checked here.</p>}

          {noClicks && (
            <div className="rounded-lg px-3 py-2 mb-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>
              <p className="font-semibold">No link clicks came from TRYBE, so no brand could be checked by its clicks.</p>
              <p className="mt-0.5">TRYBE&rsquo;s list of your videos sends what each earned, but no link clicks MVP can read. Until it does, the videos that earned nothing in {PAID_READ_DAYS} days are listed by brand below: that can mean a link that is not yours, or no one clicking.</p>
              {r.shape && <p className="mt-1 text-[11.5px] break-words" style={soft}>What TRYBE sends for each video (field names only): {r.shape}</p>}
            </div>
          )}

          <h4 className="text-[13px] font-semibold mt-3 mb-1.5">{noClicks ? 'Brands whose videos earned nothing' : 'Brands to check'}</h4>
          {noClicks && (zeroBrands.length === 0
            ? <p className="mb-2" style={soft}>Every video in TRYBE&rsquo;s list earned something in {PAID_READ_DAYS} days. TRYBE&rsquo;s list may leave out videos that earned nothing, so this does not show that all of them pay.</p>
            : (
              <ul className="space-y-2 mb-2">{zeroBrands.map((b) => {
                const m = metaLine(metaOf(b.brandId, b.brand), b.brand)
                return (
                  <li key={b.brandKey} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-2)' }}>
                    <p className="text-[13px] font-semibold">{b.brand}: {b.zero === 1 ? 'one video' : `${n(b.zero)} videos`} earned nothing in {PAID_READ_DAYS} days{b.earning ? `, while ${b.earning === 1 ? 'one other' : `${n(b.earning)} others`} did` : ''}.</p>
                    <p className="mt-0.5" style={{ color: m.tone === 'bad' ? RED : m.tone === 'ok' ? 'var(--text)' : 'var(--text-2)' }}>Meta: {m.text}</p>
                    {onScan && (
                      <button onClick={() => onScan({ brandId: b.brandId, name: b.brand })} disabled={scanning} className="text-[12px] font-semibold mt-1.5 inline-flex items-center gap-1 underline disabled:opacity-40" style={{ color: PURPLE }}>
                        <Radar size={12} /> Scan {b.brand} in Meta&rsquo;s Ad Library
                      </button>
                    )}
                  </li>
                )
              })}</ul>
            ))}
          {!noClicks && (toCheck.length === 0
            ? <p className="mb-2 inline-flex items-center gap-1.5" style={soft}><Check size={13} style={{ color: GREEN }} /> No brand has {n(CHECK_CLICKS)} or more link clicks past their 7 days with no paid order.</p>
            : (
              <ul className="space-y-2 mb-2">{toCheck.map((b) => {
                const m = metaLine(metaOf(b.brandId, b.brand), b.brand)
                return (
                  <li key={b.brandKey} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-2)' }}>
                    <p className="text-[13px] font-semibold inline-flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: RED }} />
                      <span>{b.brand}: {n(b.settled)} link clicks more than 7 days old on {b.check === 1 ? 'one video' : `${n(b.check)} videos`}, and not one paid order.</span></p>
                    <p className="mt-0.5 ml-5" style={{ color: m.tone === 'bad' ? RED : m.tone === 'ok' ? 'var(--text)' : 'var(--text-2)' }}>Meta: {m.text}</p>
                    <ul className="mt-1 ml-5 list-disc pl-4" style={soft}>{b.videos.filter((v) => v.state === 'check').map((v) => <li key={v.id}>{v.title || 'A video with no title'}: {n(v.settled ?? 0)} clicks past 7 days{v.liveAds ? `, ${n(v.liveAds)} live ${v.liveAds === 1 ? 'ad' : 'ads'}` : ''}</li>)}</ul>
                    {onScan && (
                      <button onClick={() => onScan({ brandId: b.brandId, name: b.brand })} disabled={scanning} className="text-[12px] font-semibold mt-1.5 ml-5 inline-flex items-center gap-1 underline disabled:opacity-40" style={{ color: PURPLE }}>
                        <Radar size={12} /> Scan {b.brand} in Meta&rsquo;s Ad Library
                      </button>
                    )}
                  </li>
                )
              })}</ul>
            ))}

          {note && (
            <div className="rounded-lg border p-2.5 mb-3" style={{ borderColor: 'var(--border-2)' }}>
              <p className="font-semibold mb-1">The note TRYBE support asked for</p>
              <p className="mb-1.5" style={soft}>TRYBE wrote that it checks a brand&rsquo;s ad tracking when you send the brand name and approximate dates. The dates are the days whose clicks have had their whole 7 days ({settledWindow(new Date())}). Send it yourself, the way you reach TRYBE support; MVP never sends it.</p>
              <textarea readOnly value={note} rows={Math.min(14, note.split('\n').length + 1)} className="w-full rounded-lg border p-2 text-[12.5px] font-mono" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)', color: 'var(--text)' }} aria-label="Note to TRYBE support" />
              <button onClick={() => void copy()} className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg text-white inline-flex items-center gap-1.5 mt-1.5" style={{ background: PURPLE }}><Copy size={13} /> Copy the note</button>
            </div>
          )}

          {r.check.videos.length > 0 && (
            <>
              <h4 className="text-[13px] font-semibold mt-3 mb-1.5">Every video</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead><tr className="text-left" style={soft}>{['Video', 'Brand', ...(noClicks ? [] : [`Link clicks (${PAID_READ_DAYS} days)`, 'Under 7 days old']), `Earned (${PAID_READ_DAYS} days)`, 'What it means'].map((h) => <th key={h} className="font-semibold py-1 pr-3 whitespace-nowrap">{h}</th>)}</tr></thead>
                  <tbody>{r.check.videos.map((v) => (
                    <tr key={v.id} className="border-t align-top" style={{ borderColor: 'var(--border-2)' }}>
                      <td className="py-1.5 pr-3 max-w-[22ch]">{v.title || <span style={soft}>No title</span>}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{v.brand}</td>
                      {!noClicks && <td className="py-1.5 pr-3 tabular-nums">{v.clicks == null ? <span style={soft}>Not sent</span> : n(v.clicks)}</td>}
                      {!noClicks && <td className="py-1.5 pr-3 tabular-nums">{v.recent == null ? <span style={soft}>Not known</span> : n(v.recent)}</td>}
                      <td className="py-1.5 pr-3 tabular-nums">{v.earned == null ? <span style={soft}>Not sent</span> : `$${v.earned.toLocaleString('en-US', { maximumFractionDigits: 2 })}`}</td>
                      <td className="py-1.5 pr-3 max-w-[56ch]"><span className="font-semibold" style={{ color: TONE[v.state] }}>{PAID_WORDS[v.state]}.</span> {v.text}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          <button onClick={() => void read(true)} disabled={r.loading} className="text-[12px] font-semibold underline mt-2 disabled:opacity-40" style={{ color: PURPLE }}>Read TRYBE again</button>
        </>
      )}
    </div>
  )
}
