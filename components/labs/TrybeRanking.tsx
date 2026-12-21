'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MVP CREATOR RANKING on Top creators (Seb, 2026-12-20: "ranking by sales
// is a good idea. Who sees the list? Only members who share their own numbers.
// They'll show the tribe name and the @ username.").
//
// A member joins by ticking that they agree to what RANK_CONSENT says. SCOUT
// then reads, in their own signed-in TRYBE tab, their profile (name,
// @username, id) and their last 30 days (lib/trybe-ranking ownSales30), and
// MVP keeps those. Once in, they see every sharing member by place, others as
// a range, themselves with their exact number, and their number is read again
// once a day when they open the page. When TRYBE sends no sales total, nothing
// is saved and the page says so: MVP never guesses one.
// Labs (creator_ranking) while it is tried.

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw, Trophy } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { canUsePreview } from '@/lib/labs-preview'
import { ownSales30, rankIdentity, ordinal, RANK_CONSENT, RANK_FRESH_DAYS, type Board } from '@/lib/trybe-ranking'
import { readWords, shapeOf } from '@/lib/trybe-rank-check'

interface Status { joined: boolean; sharing: number; board?: Board }

const AUTO_KEY = 'mvp-trybe-rank-read-day'
const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const fieldsOf = (json: unknown) => { const s = shapeOf(json); return s.topKeys.join(', ') || 'no fields' }

export default function TrybeRanking({ canRead }: { canRead: boolean }) {
  const tier = useEffectiveTier()
  const open = canUsePreview('creator_ranking', tier)
  const isAdmin = tier === 'admin'
  const [status, setStatus] = useState<Status | null>(null)
  const [loadError, setLoadError] = useState('')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState<'' | 'join' | 'read' | 'leave'>('')
  const [problem, setProblem] = useState('')
  const [detail, setDetail] = useState('')
  const [done, setDone] = useState('')
  const [confirmLeave, setConfirmLeave] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/labs/trybe-ranking', { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setLoadError(j.error || `MVP could not load the ranking (${res.status}).`); return null }
      setLoadError('')
      const s: Status = { joined: !!j.joined, sharing: Number(j.sharing) || 0, board: j.board }
      setStatus(s)
      return s
    } catch {
      setLoadError('MVP could not load the ranking. Check your connection and open the page again.')
      return null
    }
  }, [])

  /** Read the member's own TRYBE through SCOUT and keep it. Says plainly
   *  which step failed, and saves nothing unless every step worked. */
  const readAndSave = useCallback(async (kind: 'join' | 'read') => {
    setBusy(kind); setProblem(''); setDetail(''); setDone('')
    try {
      // Who you are: your TRYBE profile, else the contexts your login can
      // act as (the profile answered 404 in Seb's check, 2026-12-21).
      let identity = { creatorId: null as string | null, name: null as string | null, username: null as string | null }
      const tried: string[] = []
      for (const [label, path] of [['profile', '/backend/api/profile'], ['contexts', '/backend/api/contexts']] as const) {
        const r = await requestTrybeApi('GET', path)
        if (r.ok) {
          const got = rankIdentity(r.json)
          identity = { creatorId: identity.creatorId || got.creatorId, name: identity.name || got.name, username: identity.username || got.username }
        }
        tried.push(`${label}: ${readWords(r)}${r.ok ? ` with ${fieldsOf(r.json)}` : ''}`)
        if (identity.creatorId && (identity.name || identity.username)) break
      }
      if (!identity.creatorId || (!identity.name && !identity.username)) {
        setProblem('MVP could not read who you are on TRYBE (your TRYBE id, and your name or @username), so it cannot show you in the ranking. Nothing was saved.')
        if (isAdmin) setDetail(`Admin: ${tried.join('. ')}.`)
        return
      }
      const analytics = await requestTrybeApi('GET', '/backend/api/creator/v2/analytics?period=30d')
      const stats = await requestTrybeApi('GET', '/backend/api/creator/v2/brands/stats?period=30d')
      if (!analytics.ok && !stats.ok) { setProblem(`MVP could not read your last 30 days on TRYBE: ${readWords(analytics)}. Nothing was saved.`); return }
      const own = ownSales30(analytics.ok ? analytics.json : null, stats.ok ? stats.json : null)
      if (own.sales == null) {
        setProblem('TRYBE did not send a 30-day sales total for you, so MVP cannot place you. MVP never guesses one. Nothing was saved.')
        if (isAdmin) setDetail(`Admin: analytics ${readWords(analytics)}${analytics.ok ? ` with ${fieldsOf(analytics.json)}` : ''}. Brand stats ${readWords(stats)}${stats.ok ? ` with ${fieldsOf(stats.json)}` : ''}.`)
        return
      }
      const res = await fetch('/api/labs/trybe-ranking', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({ action: 'save', consent: true, identity, sales: own.sales, from: own.from, field: own.field }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setProblem(`${j.error || `MVP could not save your number (${res.status}).`} Nothing was saved.`); return }
      try { localStorage.setItem(AUTO_KEY, new Date().toDateString()) } catch { /* the daily read just runs again */ }
      setDone(kind === 'join' ? 'You are in the ranking.' : 'Your number was read again from TRYBE.')
      if (isAdmin && own.field) setDetail(`Admin: read from ${own.from} (field ${own.field}).`)
      await load()
    } catch {
      setProblem('Something stopped the read before it finished. Nothing was saved.')
    } finally {
      setBusy('')
    }
  }, [isAdmin, load])

  const leave = async () => {
    setBusy('leave'); setProblem(''); setDetail(''); setDone('')
    try {
      const res = await fetch('/api/labs/trybe-ranking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'leave' }), signal: AbortSignal.timeout(20_000) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setProblem(j.error || `MVP could not take you out of the ranking (${res.status}). You are still in it.`); return }
      setConfirmLeave(false); setAgree(false)
      setDone('You left the ranking. Your row was deleted.')
      await load()
    } catch {
      setProblem('MVP could not reach its server, so you are still in the ranking. Try again.')
    } finally {
      setBusy('')
    }
  }

  useEffect(() => {
    if (!open) return
    let gone = false
    load().then((s) => {
      if (gone || !s?.joined || !canRead) return
      // Read again once a day when the member opens the page (they agreed to this when they joined).
      let today = false
      try { today = localStorage.getItem(AUTO_KEY) === new Date().toDateString() } catch { /* read anyway */ }
      const at = s.board?.myReadAt ? Date.parse(s.board.myReadAt) : 0
      if (!today && Date.now() - at > 20 * 3_600_000) readAndSave('read')
    })
    return () => { gone = true }
  }, [open, canRead, load, readAndSave])

  if (!open) return null
  const board = status?.board
  const soft = { color: 'var(--text-soft)' }

  return (
    <section className="rounded-2xl border px-5 py-4 space-y-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-labelledby="mvp-creator-ranking">
      <div className="flex items-start gap-3">
        <Trophy className="w-5 h-5 mt-0.5 shrink-0" style={{ color: '#7c3aed' }} />
        <div>
          <p id="mvp-creator-ranking" className="text-[15px] font-semibold">MVP creator ranking <span className="ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide align-middle" style={{ background: '#ede9fe', color: '#6d28d9' }}>Labs</span></p>
          <p className="text-[12.5px] mt-0.5" style={soft}>
            Your place among MVP members who share their TRYBE sales, ranked by sales in the last 30 days. Only members who share their own numbers see it.
          </p>
        </div>
      </div>

      {loadError && <p className="text-[12.5px] font-semibold" style={{ color: '#b45309' }}>{loadError}</p>}
      {!status && !loadError && <p className="text-[12.5px] inline-flex items-center gap-2" style={soft}><Loader2 className="w-4 h-4 animate-spin" /> Loading the ranking&hellip;</p>}

      {status && !status.joined && (
        <div className="space-y-3">
          <ul className="space-y-1.5 text-[12.5px] list-disc pl-5">
            {RANK_CONSENT.map((line) => <li key={line}>{line}</li>)}
            <li>Only the sales total TRYBE itself sends you is used. If TRYBE sends none, you are not placed and nothing is kept.</li>
          </ul>
          <p className="text-[12.5px]" style={soft}>{status.sharing ? `${status.sharing.toLocaleString('en-US')} member${status.sharing === 1 ? '' : 's'} share${status.sharing === 1 ? 's' : ''} their numbers so far.` : 'Nobody shares their numbers yet. You would be the first.'}</p>
          {!canRead && <p className="text-[12.5px] font-semibold" style={{ color: '#b45309' }}>Joining needs SCOUT on this computer, allowed on TRYBE, so it can read your own TRYBE.</p>}
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" />
            <span>I agree to share these, and I can leave at any time.</span>
          </label>
          <button onClick={() => readAndSave('join')} disabled={!agree || !canRead || !!busy} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-50" style={{ background: '#7c3aed' }}>
            {busy === 'join' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trophy className="w-4 h-4" />}
            {busy === 'join' ? 'Reading your TRYBE\u2026' : 'Join the ranking'}
          </button>
        </div>
      )}

      {status?.joined && board && (
        <div className="space-y-3">
          {board.place != null ? (
            <div className="rounded-xl px-4 py-3" style={{ background: '#f5f3ff', color: '#3b0764' }}>
              <p className="text-[22px] font-bold tabular-nums leading-tight">{ordinal(board.place)} <span className="text-[14px] font-semibold">of {board.of.toLocaleString('en-US')} member{board.of === 1 ? '' : 's'} who share their numbers</span></p>
              {board.top != null && board.of >= 10 && <p className="text-[12.5px] font-semibold mt-0.5">Top {board.top}%</p>}
              {board.mySales != null && <p className="text-[12.5px] mt-1">Your sales in the last 30 days: <span className="font-semibold tabular-nums">{money(board.mySales)}</span>, as your TRYBE showed them{board.myReadAt ? ` on ${new Date(board.myReadAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}. Only you see this number.</p>}
            </div>
          ) : (
            <p className="text-[12.5px] font-semibold" style={{ color: '#b45309' }}>{board.stale ? `Your number is more than ${RANK_FRESH_DAYS} days old, so you are not placed until SCOUT reads it again.` : 'You are in, but MVP has no number for you yet.'} Press Read again.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => readAndSave('read')} disabled={!canRead || !!busy} className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={{ borderColor: 'var(--border)' }}>
              {busy === 'read' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              {busy === 'read' ? 'Reading your TRYBE\u2026' : 'Read again'}
            </button>
            {!confirmLeave ? (
              <button onClick={() => setConfirmLeave(true)} disabled={!!busy} className="rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={{ borderColor: 'var(--border)' }}>Leave the ranking</button>
            ) : (
              <span className="inline-flex items-center gap-2 text-[12.5px]">
                Delete your row and leave?
                <button onClick={leave} disabled={!!busy} className="rounded-lg px-3 py-1.5 font-semibold text-white disabled:opacity-50" style={{ background: '#b91c1c' }}>{busy === 'leave' ? 'Leaving\u2026' : 'Yes, leave'}</button>
                <button onClick={() => setConfirmLeave(false)} disabled={!!busy} className="rounded-lg border px-3 py-1.5 font-semibold" style={{ borderColor: 'var(--border)' }}>Stay</button>
              </span>
            )}
          </div>
          {board.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="text-left" style={soft}>
                    <th className="py-1 pr-3 font-semibold">#</th>
                    <th className="py-1 pr-3 font-semibold">TRYBE name</th>
                    <th className="py-1 pr-3 font-semibold">Username</th>
                    <th className="py-1 font-semibold text-right">Sales, last 30 days</th>
                  </tr>
                </thead>
                <tbody>
                  {board.rows.map((r) => (
                    <tr key={`${r.place}-${r.me ? 'me' : r.username || r.name}`} className="border-t" style={{ borderColor: 'var(--border)', background: r.me ? '#f5f3ff' : undefined, color: r.me ? '#3b0764' : undefined }}>
                      <td className="py-1.5 pr-3 tabular-nums">{r.place}</td>
                      <td className="py-1.5 pr-3 font-semibold">{r.name}{r.me ? ' (you)' : ''}</td>
                      <td className="py-1.5 pr-3">{r.username ? `@${r.username}` : ''}</td>
                      <td className="py-1.5 text-right tabular-nums">{r.me && r.sales != null ? money(r.sales) : r.range}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {board.of > board.rows.length && <p className="text-[11.5px] mt-1" style={soft}>Showing the top {board.rows.filter((r) => !r.me || r.place <= 100).length} of {board.of.toLocaleString('en-US')}.</p>}
            </div>
          )}
          <p className="text-[11.5px]" style={soft}>Other members&rsquo; sales show as a range. Numbers come from each member&rsquo;s own TRYBE, read by their SCOUT. A number older than {RANK_FRESH_DAYS} days leaves the list until it is read again.</p>
        </div>
      )}

      {problem && <p className="text-[12.5px] font-semibold" style={{ color: '#b45309' }}>{problem}</p>}
      {done && !problem && <p className="text-[12.5px] font-semibold" style={{ color: '#15803d' }}>{done}</p>}
      {detail && <p className="text-[11.5px] break-words" style={soft}>{detail}</p>}
    </section>
  )
}
