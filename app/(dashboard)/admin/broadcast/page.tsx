// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// /admin/broadcast — email your MVP users at once. Admin-only (the API 403s
// otherwise). Compose subject + body, pick an audience segment, see the live
// recipient count, send a test to yourself, then send to everyone. Every email
// carries a working one-click unsubscribe (CAN-SPAM).
//
// PICK PEOPLE (Seb, 2026-12-20): the "Pick people" audience opens a checkbox
// list of every account (components/admin/BroadcastPicker), and the TRYBE MVP
// win-back email (lib/winback-email) fills the form in one press.
'use client'

import { useState, useEffect, useCallback } from 'react'
import { segmentOptions, type Segment } from '@/lib/admin-segments'
import { toast } from 'sonner'
import PageHero from '@/components/layout/PageHero'
import { Button } from '@/components/ui/button'
import { Send, Users, Mail, ShieldCheck, Info, History, RefreshCw, AlertTriangle, Sparkles } from 'lucide-react'
import BroadcastPicker from '@/components/admin/BroadcastPicker'
import { FROM_NAMES, type FromName } from '@/lib/broadcast-picks'
import { WINBACK_FROM, WINBACK_SUBJECT, WINBACK_SUBJECT_OPTIONS, WINBACK_BODY } from '@/lib/winback-email'

type Audience = Segment | 'picked'
type BroadcastLog = {
  id: string; createdAt: string; subject: string; audience: string
  total: number; sent: number; failed: number
  delivered: number; opened: number; clicked: number; bounced: number
}
const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : 'n/a')
// BUILT FROM THE PLANS THAT EXIST, not typed. This list had no Amazon button
// and "All paid" was labelled "Creator + Studio + Pro", which was an accurate
// description of a segment that skipped our Amazon subscribers, printed in
// the one place a person could have noticed and in a form nobody reads as a
// list of who is left out.
const AUDIENCES = segmentOptions()

export default function BroadcastPage() {
  // ?audience=trial, so the link from the admin user list lands on the segment
  // that was on screen. Validated against the real options rather than cast:
  // a hand-edited or stale value in the URL must not preselect an audience
  // that does not exist and then send to whatever the server falls back to.
  const [audience, setAudience] = useState<Audience>(() => {
    if (typeof window === 'undefined') return 'all'
    const want = new URLSearchParams(window.location.search).get('audience')
    if (want === 'picked') return 'picked'
    return AUDIENCES.some((a) => a.id === want) ? (want as Audience) : 'all'
  })
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [fromName, setFromName] = useState<FromName>('MVP Affiliate')
  const [senders, setSenders] = useState<Record<string, string>>({})
  const [addressSet, setAddressSet] = useState<boolean | null>(null)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [count, setCount] = useState<number | null>(null)
  const [counting, setCounting] = useState(false)
  const [testTo, setTestTo] = useState('')
  const [busy, setBusy] = useState<'test' | 'send' | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [result, setResult] = useState<{
    sent: number; failed: number; total: number; skipped: number; notSent: number
    stoppedBy: string | null; failReasons: { message: string; count: number }[]
  } | null>(null)
  const [history, setHistory] = useState<BroadcastLog[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true)
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'log' }),
      })
      const data = await res.json()
      if (res.ok) {
        setHistory(data.broadcasts ?? [])
        if (typeof data.mailingAddressSet === 'boolean') setAddressSet(data.mailingAddressSet)
        if (data.senders && typeof data.senders === 'object') setSenders(data.senders)
      }
    } catch { /* silent — the log is a nice-to-have */ }
    finally { setLoadingHistory(false) }
  }, [])

  useEffect(() => { loadHistory() }, [loadHistory])

  const refreshCount = useCallback(async (aud: Audience) => {
    setCounting(true); setCount(null)
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'count', audience: aud }),
      })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || 'Could not count recipients.'); return }
      setCount(data.count ?? 0)
    } catch { toast.error('Network error.') }
    finally { setCounting(false) }
  }, [])

  useEffect(() => { if (audience !== 'picked') refreshCount(audience) }, [audience, refreshCount])

  // With "Pick people" the count is the boxes ticked; the server checks each
  // one again at send time and reports any it skipped.
  const recipients = audience === 'picked' ? picked.size : count

  function loadWinback() {
    const typed = subject.trim() || body.trim()
    if (typed && !window.confirm('Replace the subject and body you typed with the TRYBE MVP win-back email?')) return
    setSubject(WINBACK_SUBJECT)
    setBody(WINBACK_BODY)
    setFromName(WINBACK_FROM)
  }

  async function sendTest() {
    if (!subject.trim() || !body.trim()) { toast.error('Add a subject and body first.'); return }
    setBusy('test')
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', subject, body, fromName, testTo: testTo.trim() || undefined }),
      })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || 'Test send failed.'); return }
      toast.success(`Test sent to ${data.to} from ${data.from || fromName}: check your inbox.`)
    } catch { toast.error('Network error.') }
    finally { setBusy(null) }
  }

  async function sendAll() {
    if (!subject.trim() || !body.trim()) { toast.error('Add a subject and body first.'); return }
    if (!recipients) { toast.error(audience === 'picked' ? 'Nobody is picked.' : 'No recipients in this segment.'); return }
    if (confirmText.trim().toUpperCase() !== 'SEND') { toast.error('Type SEND to confirm.'); return }
    setBusy('send'); setResult(null)
    const t = toast.loading(`Sending to ${recipients} ${recipients === 1 ? 'person' : 'people'}…`)
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send', audience, subject, body, fromName,
          ...(audience === 'picked' ? { userIds: [...picked] } : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error || 'Send failed.', { id: t }); return }
      setResult({
        sent: data.sent, failed: data.failed, total: data.total, skipped: data.skipped || 0, notSent: data.notSent || 0,
        stoppedBy: data.stoppedBy || null, failReasons: Array.isArray(data.failReasons) ? data.failReasons : [],
      })
      setConfirmText('')
      const short = data.notSent ? `, ${data.notSent} not sent (Resend's sending allowance ran out)` : ''
      const line = `Sent to ${data.sent} of ${data.total}${data.failed ? ` (${data.failed} failed)` : ''}${data.skipped ? `, ${data.skipped} skipped` : ''}${short}`
      if (data.notSent || data.failed) toast.warning(line, { id: t }); else toast.success(line, { id: t })
      loadHistory()
    } catch { toast.error('Network error.', { id: t }) }
    finally { setBusy(null) }
  }

  const canSend = subject.trim() && body.trim() && !!recipients && confirmText.trim().toUpperCase() === 'SEND' && busy !== 'send'
  const usesFirstName = /\{first_name\}/.test(subject + body)

  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      <PageHero
        title="Broadcast email"
        subtitle="Email a whole group of users, or tick the people you want one by one. Nothing sends until you click the final button. Send a test to yourself first."
      />

      {addressSet === false && (
        <div className="flex items-start gap-2 mt-4 rounded-lg px-3 py-2 text-[12px]"
          style={{ background: 'rgba(217,119,6,0.08)', border: '1px solid rgba(217,119,6,0.3)', color: 'var(--text-soft)' }}>
          <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" style={{ color: '#b45309' }} />
          <span>
            The footer of every broadcast will read <b>&ldquo;MVP Affiliate: mailing address not set&rdquo;</b>. Email law asks for a real postal
            address in marketing email, so set <code>COMPANY_MAILING_ADDRESS</code> in Vercel before sending.
          </span>
        </div>
      )}

      {/* Audience */}
      <div className="card p-4 mt-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-faint)' }}>Audience</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {AUDIENCES.map(a => (
            <button key={a.id} onClick={() => setAudience(a.id)}
              className="text-left rounded-lg px-3 py-2 border transition-colors"
              style={audience === a.id
                ? { borderColor: 'rgb(var(--brand-rgb))', background: 'rgb(var(--brand-rgb) / 0.08)' }
                : { borderColor: 'var(--border)', background: 'var(--surface)' }}>
              <span className="block text-[13px] font-semibold" style={{ color: 'var(--text)' }}>{a.label}</span>
              <span className="block text-[11px]" style={{ color: 'var(--text-faint)' }}>{a.hint}</span>
            </button>
          ))}
          <button onClick={() => setAudience('picked')}
            className="text-left rounded-lg px-3 py-2 border transition-colors"
            style={audience === 'picked'
              ? { borderColor: 'rgb(var(--brand-rgb))', background: 'rgb(var(--brand-rgb) / 0.08)' }
              : { borderColor: 'var(--border)', background: 'var(--surface)' }}>
            <span className="block text-[13px] font-semibold" style={{ color: 'var(--text)' }}>Pick people</span>
            <span className="block text-[11px]" style={{ color: 'var(--text-faint)' }}>Tick who gets it, one by one or by filter</span>
          </button>
        </div>
        {audience === 'picked' ? (
          <BroadcastPicker picked={picked} onPickedChange={setPicked} />
        ) : (
          <div className="flex items-center gap-2 mt-3 text-[13px]" style={{ color: 'var(--text-soft)' }}>
            <Users size={14} className="text-[#7C3AED]" />
            {counting ? 'Counting recipients…'
              : count === null ? 'Not counted yet'
              : <><b style={{ color: 'var(--text)' }}>{count.toLocaleString()}</b>&nbsp;{count === 1 ? 'recipient' : 'recipients'} (opted-out users excluded)</>}
          </div>
        )}
      </div>

      {/* Compose */}
      <div className="card p-4 mt-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>From</span>
            {FROM_NAMES.map((n) => (
              <button key={n} type="button" onClick={() => setFromName(n)}
                className="rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors"
                style={fromName === n
                  ? { borderColor: n === 'TRYBE MVP' ? '#0C6E6B' : 'rgb(var(--brand-rgb))', background: n === 'TRYBE MVP' ? 'rgba(12,110,107,0.08)' : 'rgb(var(--brand-rgb) / 0.08)', color: 'var(--text)' }
                  : { borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text-soft)' }}>
                {n}
              </button>
            ))}
          </div>
          <Button variant="secondary" size="sm" leftIcon={<Sparkles className="h-3.5 w-3.5" />} onClick={loadWinback}>
            Use the TRYBE MVP win-back email
          </Button>
        </div>
        <div>
          <label htmlFor="bc-subject" className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>Subject</label>
          <input id="bc-subject" value={subject} onChange={e => setSubject(e.target.value)}
            placeholder="e.g. New: turn any product into a blog + socials in 2 minutes"
            className="w-full mt-1 rounded-lg px-3 py-2 text-[14px]"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
        </div>
        <div>
          <label htmlFor="bc-body" className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-faint)' }}>Body</label>
          <textarea id="bc-body" value={body} onChange={e => setBody(e.target.value)} rows={body.length > 600 ? 18 : 9}
            placeholder={'Write like you\'re emailing one person.\n\nLeave a blank line between paragraphs. Bare links (https://…) become clickable automatically. An unsubscribe footer is added for you.'}
            className="w-full mt-1 rounded-lg px-3 py-2 text-[14px] leading-relaxed resize-y"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
          <p className="text-[11px] mt-1 leading-relaxed" style={{ color: 'var(--text-faint)' }}>
            From <b>{senders[fromName] || `${fromName} <noreply@mvpaffiliate.io>`}</b> · replies go to your account email.
            {' '}<code>{'{first_name}'}</code> becomes each person&rsquo;s first name, or &ldquo;there&rdquo; when the account has no name.
            {' '}<code>[Words](https://link)</code> makes a link with those words, and on a line of its own, a button.
          </p>
          {subject === WINBACK_SUBJECT && (
            <p className="text-[11px] mt-1" style={{ color: 'var(--text-faint)' }}>
              Other subjects to try: {WINBACK_SUBJECT_OPTIONS.filter((o) => o !== WINBACK_SUBJECT).map((o, i) => (
                <span key={o}>
                  {i ? <span aria-hidden="true">&nbsp;·&nbsp;</span> : null}
                  <button type="button" onClick={() => setSubject(o)} className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>{o}</button>
                </span>
              ))}
            </p>
          )}
          {usesFirstName && (
            <p className="text-[11px] mt-1" style={{ color: 'var(--text-faint)' }}>
              The test uses the name on your own account for <code>{'{first_name}'}</code>.
            </p>
          )}
        </div>
      </div>

      {/* Test */}
      <div className="card p-4 mt-4">
        <div className="flex items-center gap-2 mb-2">
          <Mail size={14} className="text-[#7C3AED]" />
          <p className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>Send a test first</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={testTo} onChange={e => setTestTo(e.target.value)}
            placeholder="your@email.com (defaults to your account)"
            className="flex-1 min-w-[220px] rounded-lg px-3 py-2 text-[13px]"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
          <Button variant="secondary" size="sm" loading={busy === 'test'} onClick={sendTest}>Send test</Button>
        </div>
      </div>

      {/* Send for real */}
      <div className="card p-4 mt-4" style={{ borderColor: 'rgba(220,38,38,0.25)' }}>
        <div className="flex items-center gap-2 mb-2">
          <ShieldCheck size={14} style={{ color: '#dc2626' }} />
          <p className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>{audience === 'picked' ? 'Send to the people you picked' : 'Send to everyone'}</p>
        </div>
        <p className="text-[12px] leading-relaxed mb-3" style={{ color: 'var(--text-soft)' }}>
          {audience === 'picked'
            ? <>This emails the <b>{picked.size.toLocaleString()}</b> {picked.size === 1 ? 'person' : 'people'} you picked, from <b>{fromName}</b>: it cannot be undone. Anyone who unsubscribed since the list loaded is skipped. Type <b>SEND</b> to confirm.</>
            : <>This emails <b>{count === null ? '…' : count.toLocaleString()}</b> {AUDIENCES.find(a => a.id === audience)?.label.toLowerCase()}, from <b>{fromName}</b>: it cannot be undone. Type <b>SEND</b> to confirm.</>}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder="Type SEND"
            className="w-32 rounded-lg px-3 py-2 text-[13px] font-semibold tracking-wide"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
          <Button variant="primary" size="sm" loading={busy === 'send'} disabled={!canSend}
            leftIcon={<Send className="h-4 w-4" />} onClick={sendAll}>
            Send broadcast
          </Button>
        </div>
        {result && (
          <div className="flex items-start gap-2 mt-3 rounded-lg px-3 py-2 text-[12px]"
            style={result.failed || result.notSent
              ? { background: 'rgba(217,119,6,0.08)', border: '1px solid rgba(217,119,6,0.3)', color: 'var(--text-soft)' }
              : { background: 'rgba(52,199,89,0.08)', border: '1px solid rgba(52,199,89,0.25)', color: 'var(--text-soft)' }}>
            <Info size={13} className="mt-0.5 flex-shrink-0" style={{ color: result.failed || result.notSent ? '#b45309' : '#34c759' }} />
            <span>
              Handed to the mail service for <b style={{ color: 'var(--text)' }}>{result.sent}</b> of {result.total}{result.failed ? ` · ${result.failed} refused` : ' · none refused'}.
              {result.skipped ? ` ${result.skipped} picked ${result.skipped === 1 ? 'person was' : 'people were'} skipped (unsubscribed, staff, or no address).` : ''}
              {result.notSent ? <><br /><b style={{ color: 'var(--text)' }}>{result.notSent} not sent:</b> {result.stoppedBy} Pick them again tomorrow, or raise the allowance in Resend.</> : null}
              {result.failReasons.map((f) => <span key={f.message} className="block">{f.count} × {f.message}</span>)}
            </span>
          </div>
        )}
      </div>

      {/* Send history */}
      <div className="card p-4 mt-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <History size={14} className="text-[#7C3AED]" />
            <p className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>Recent broadcasts</p>
          </div>
          <button onClick={loadHistory} title="Refresh" className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
            <RefreshCw size={11} className={loadingHistory ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
        {history.length === 0 ? (
          <p className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
            {loadingHistory ? 'Loading…' : 'No broadcasts sent yet. Your history and open/click rates will show here.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr style={{ color: 'var(--text-faint)' }} className="text-left">
                  <th className="font-semibold pb-2 pr-3">Sent</th>
                  <th className="font-semibold pb-2 pr-3">Subject</th>
                  <th className="font-semibold pb-2 pr-3">To</th>
                  <th className="font-semibold pb-2 pr-3 text-right">Recipients</th>
                  <th className="font-semibold pb-2 pr-3 text-right">Opened</th>
                  <th className="font-semibold pb-2 text-right">Clicked</th>
                </tr>
              </thead>
              <tbody style={{ color: 'var(--text-soft)' }}>
                {history.map(h => (
                  <tr key={h.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td className="py-2 pr-3 whitespace-nowrap">{new Date(h.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</td>
                    <td className="py-2 pr-3 max-w-[220px] truncate" title={h.subject} style={{ color: 'var(--text)' }}>{h.subject}</td>
                    <td className="py-2 pr-3 capitalize">{h.audience}</td>
                    <td className="py-2 pr-3 text-right">{h.sent}{h.failed ? <span style={{ color: '#dc2626' }}> (−{h.failed})</span> : ''}</td>
                    <td className="py-2 pr-3 text-right">{h.opened} <span style={{ color: 'var(--text-faint)' }}>({pct(h.opened, h.delivered || h.sent)})</span></td>
                    <td className="py-2 text-right">{h.clicked} <span style={{ color: 'var(--text-faint)' }}>({pct(h.clicked, h.delivered || h.sent)})</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px] mt-2" style={{ color: 'var(--text-faint)' }}>
              Open/click rates fill in over the following minutes/hours as Resend reports engagement (needs the Resend webhook configured). Opens are unique per person.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
