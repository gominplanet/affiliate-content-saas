'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// AFTER A BRAND SAYS YES (Cole Schwartz on Oink; Seb 2026-10-12). For each
// brand on TRYBE Outreach's Sent tab that has a conversation with the creator:
//   - what to do next, from who wrote last and when (lib/trybe-playbook
//     afterAccept): message before you film, waiting, no answer in N days
//     (don't film yet), or they answered (safe to film 2 or 3);
//   - the first message (thanks, video ideas, a 10 minute call; never their ad
//     spend, Seb 2026-10-24) and the follow up, written by MVP, edited and sent by the
//     creator into the brand's own TRYBE chat through SCOUT;
//   - video ideas: one body and call to action, ten hooks, each a script to
//     copy, next to the brand's own best videos on TRYBE (TrybeVideoIdeas).
//
// A message counts as sent only when it shows up in the conversation after,
// the same rule as the Inbox. Every failure says what happened.

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Send, Sparkles, AlertTriangle, RotateCcw, PlayCircle, ExternalLink } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { listOf, readMessage } from '@/components/labs/TrybeInbox'
import { afterAccept, readChat, type VideoPlan, type ChatRead, type AfterState } from '@/lib/trybe-playbook'
import { sendInTrybeChat } from '@/components/labs/trybe-chat-send'
import TrybeVideoIdeas from '@/components/labs/TrybeVideoIdeas'
import { useTrybeAmazon } from '@/components/labs/useTrybeAmazon'
import { AmazonFilmedList } from '@/components/labs/TrybeFinderControls'
import { readVoice, rememberMvpText } from '@/components/labs/useTrybeVoice'

const PURPLE = 'var(--accent)'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const RED = '#DC2626'

export interface AfterBrand {
  brand_id: string
  name: string
  kickoff_draft?: string | null
  kickoff_sent_at?: string | null
  followup_sent_at?: string | null
  video_plan?: (VideoPlan & { onSale?: string[]; products?: string[] }) | null
  video_plan_at?: string | null
}

async function api(body: Record<string, unknown>) {
  const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
  return d
}

// ONE CHAT AT A TIME through SCOUT, kept two minutes per version of the
// chat (its latest message time), so a Sent tab of thirty brands does not
// send thirty requests to TRYBE at once and does not read them twice.
// Keyed by who "you" are too: a read made before MVP knew which sender is
// you is never reused once it does. A read that could not tell is not kept.
const chatCache = new Map<string, { at: number; read: ChatRead }>()
const inFlight = new Map<string, Promise<ChatRead>>()
let chatChain: Promise<unknown> = Promise.resolve()
const CHAT_KEEP_MS = 10 * 60_000
function readChatQueued(chatId: string, version: number, me: string[], myName: string): Promise<ChatRead> {
  const key = `${chatId}:${version}:${me.join(',')}:${myName}`
  const fresh = () => { const hit = chatCache.get(key); return hit && Date.now() - hit.at < CHAT_KEEP_MS ? hit.read : null }
  const now = fresh()
  if (now) return Promise.resolve(now)
  const going = inFlight.get(key)
  if (going) return going
  const job = chatChain.then(async () => {
    const again = fresh()
    if (again) return again
    const r = await requestTrybeApi('GET', `/backend/api/channels/${encodeURIComponent(chatId)}/messages?page=1&limit=50`)
    const read: ChatRead = r.ok
      ? readChat(listOf(r.json).map((m) => readMessage(m, me, myName)).filter((m): m is NonNullable<ReturnType<typeof readMessage>> => !!m))
      : { ok: false, myAts: [], brandAts: [] }
    if (read.ok) chatCache.set(key, { at: Date.now(), read })
    return read
  }).finally(() => inFlight.delete(key))
  inFlight.set(key, job)
  chatChain = job.catch(() => null)
  return job
}

export default function TrybeAfterAccept({ b, chatId, lastAt, me, myName, canSend, canReadWinners = false, isAdmin = false, aiWrites = true, onPatch, onState }: {
  b: AfterBrand
  chatId: string
  /** The conversation's latest message time: a new message means read again. */
  lastAt: number
  me: string[]
  myName: string
  /** SCOUT can read and post into the TRYBE conversation. */
  canSend: boolean
  /** SCOUT 1.46.0+: the brand's best videos on TRYBE can be read. */
  canReadWinners?: boolean
  /** MVP writes the first message and the follow up: MVP Affiliate Pro only
   *  (lib/trybe-free freeAllows). TRYBE MVP Free and Plus send their own from
   *  the brand's chat (audit, 2026-12-21: the button showed, then failed). */
  aiWrites?: boolean
  isAdmin?: boolean
  onPatch: (p: Partial<AfterBrand>) => void
  /** The stage, told to the page so its counts match the panels. */
  onState?: (brandId: string, state: AfterState) => void
}) {
  // AFTER A YES, THE AMAZON VIDEOS YOU ALREADY HAVE (Seb, 2026-10-14):
  // the brand's products you filmed on Amazon are TRYBE videos with no new
  // filming. Read from the same cache as the Sent row above it.
  const amzBrands = useMemo(() => [{ id: b.brand_id, name: b.name }], [b.brand_id, b.name])
  const amz = useTrybeAmazon(amzBrands)
  const onAmz = amz.brand(b.brand_id)
  // The chat, read message by message (null while reading).
  const [chat, setChat] = useState<ChatRead | null>(null)
  const [composer, setComposer] = useState<{ kind: 'kickoff' | 'followup'; text: string } | null>(null)
  const [writing, setWriting] = useState(false)
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)

  // EVERY STAGE FROM THE CHAT ITSELF (review 2026-10-12): TRYBE's list often
  // does not say who wrote last, and telling it from the list told a brand
  // that answered "don't film yet". A chat that cannot be read says so.
  // By content, not identity: the inbox refresh hands over a new list of the
  // same ids every two minutes, which is not a reason to read every chat again.
  const meKey = me.join(',')
  useEffect(() => {
    if (!canSend) { setChat({ ok: false, myAts: [], brandAts: [] }); return }
    let live = true
    // The last read stays on screen while a newer one is fetched.
    void readChatQueued(chatId, lastAt, meKey ? meKey.split(',') : [], myName).then((r) => { if (live) setChat(r) }).catch(() => { if (live) setChat({ ok: false, myAts: [], brandAts: [] }) })
    return () => { live = false }
  }, [chatId, lastAt, canSend, meKey, myName])

  const st = afterAccept({ chat: true, read: chat, kickoffSentAt: b.kickoff_sent_at, followupSentAt: b.followup_sent_at })
  useEffect(() => { onState?.(b.brand_id, st.state) }, [b.brand_id, st.state, onState])
  const tone = st.state === 'answered' ? GREEN : st.state === 'no_answer' ? RED : st.state === 'send_first' ? AMBER : 'var(--text-soft)'

  async function write(kind: 'kickoff' | 'followup', fresh = false) {
    // The first message written before is opened again, not paid for twice.
    if (kind === 'kickoff' && !fresh && b.kickoff_draft) { setComposer({ kind, text: b.kickoff_draft }); setNote(null); return }
    setWriting(true); setNote(null)
    try {
      // Your own messages to brands, so it writes the way you do (useTrybeVoice).
      const d = await api({ action: kind, brandId: b.brand_id, voice: readVoice() })
      setComposer({ kind, text: d.text })
      rememberMvpText(d.text)
      if (kind === 'kickoff') onPatch({ kickoff_draft: d.text })
      if (!d.researched) setNote({ tone: 'warn', text: 'MVP could not read their website, so the ideas are general. Add a product of theirs before sending.' })
    } catch (e) { setNote({ tone: 'bad', text: e instanceof Error ? e.message : 'MVP could not write it.' }) }
    finally { setWriting(false) }
  }

  async function send() {
    if (!composer) return
    const text = composer.text.trim()
    if (!text) return
    setSending(true); setNote(null)
    try {
      const r = await sendInTrybeChat(chatId, text, me, myName)
      if (!r.sent) { setNote({ tone: r.tone, text: r.text }); return }
      chatCache.clear()
      const kind = composer.kind
      setComposer(null)
      if (r.already) { setNote({ tone: 'ok', text: 'This message is already in your TRYBE chat, so it was not sent again.' }); return }
      setNote({ tone: 'ok', text: kind === 'kickoff' ? 'Sent. It shows in your TRYBE chat. Wait for a person to answer before you film.' : 'Follow up sent. It shows in your TRYBE chat.' })
      const at = new Date().toISOString()
      onPatch(kind === 'kickoff' ? { kickoff_sent_at: at } : { followup_sent_at: at })
      await api({ action: 'kickoff_sent', brandId: b.brand_id, kind }).catch((e) => setNote({ tone: 'warn', text: `Sent, but MVP could not save when it went: ${e instanceof Error ? e.message : 'error'}` }))
    } finally { setSending(false) }
  }

  const soft = { color: 'var(--text-soft)' }
  const btn = 'inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-50'

  return (
    <div className="mt-2 rounded-lg border px-3 py-2.5 text-[12px]" style={{ borderColor: 'var(--border)', background: 'var(--surface-2, rgba(0,0,0,0.03))' }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold" style={{ color: tone }}>{!canSend ? 'SCOUT cannot read this chat right now' : st.label}</span>
        <span style={soft}>{!canSend ? 'Allow SCOUT on TRYBE and be signed in to TRYBE, then reload this page.' : st.says}</span>
      </div>
      {onAmz && onAmz.yourVideos > 0 && (
        <div className="mt-2 rounded-md px-2.5 py-2" style={{ background: 'rgba(22,163,74,0.10)', color: '#15803d' }}>
          <p className="font-semibold inline-flex items-center gap-1"><PlayCircle size={12} /> You already have {onAmz.yourVideos} Amazon video{onAmz.yourVideos === 1 ? '' : 's'} of {b.name}&rsquo;s products</p>
          <p className="mt-0.5" style={{ color: 'var(--text-2)' }}>Submit {onAmz.yourVideos === 1 ? 'it' : 'them'} on TRYBE first: paid videos with no new filming. Check each one still fits {b.name}&rsquo;s brief.</p>
          {onAmz.products?.length
            ? <AmazonFilmedList products={onAmz.products} title="Which ones" className="mt-1.5" />
            : onAmz.videoLinks.length > 0 && (
              <p className="mt-1 flex flex-wrap gap-x-3">
                {onAmz.videoLinks.map((u, i) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="font-semibold underline inline-flex items-center gap-0.5">Video {i + 1} on Amazon <ExternalLink size={10} /></a>)}
              </p>
            )}
        </div>
      )}
      {(st.state === 'send_first' || st.state === 'no_answer') && !composer && !aiWrites && (
        <p className="text-[12px] mt-2" style={{ color: 'var(--text-2)' }}>{st.state === 'send_first' ? 'Say hello to the brand in its chat on TRYBE.' : 'No answer yet. A short follow up in the brand\u2019s chat on TRYBE keeps it moving.'}</p>
      )}
      {(st.state === 'send_first' || st.state === 'no_answer') && !composer && aiWrites && (
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <button onClick={() => void write(st.state === 'send_first' ? 'kickoff' : 'followup')} disabled={writing || !canSend} className={btn} style={{ background: PURPLE, color: '#fff' }}
            title={canSend ? undefined : 'SCOUT on TRYBE is needed to send it from here.'}>
            {writing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} {st.state === 'send_first' ? 'Write the first message' : 'Write a follow up'}
          </button>
        </div>
      )}

      {composer && (
        <div className="mt-2">
          <textarea value={composer.text} onChange={(e) => setComposer({ ...composer, text: e.target.value })} rows={8}
            className="w-full rounded-lg border p-2.5 text-[13px] whitespace-pre-wrap" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} />
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <button onClick={() => void send()} disabled={sending || !composer.text.trim()} className={btn} style={{ background: PURPLE, color: '#fff' }}>
              {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Send on TRYBE
            </button>
            <button onClick={() => void write(composer.kind, true)} disabled={writing} className={btn} style={{ border: '1px solid var(--border)' }}>
              {writing ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />} Write it again
            </button>
            <button onClick={() => setComposer(null)} className="text-[12px] font-semibold" style={soft}>Cancel</button>
            <span className="text-[11px]" style={soft}>Sent as shown into your chat with {b.name}. Edit anything first.</span>
          </div>
        </div>
      )}
      {note && <p className="mt-1.5 inline-flex items-start gap-1" style={{ color: note.tone === 'ok' ? GREEN : note.tone === 'warn' ? AMBER : RED }}>{note.tone !== 'ok' && <AlertTriangle size={12} className="mt-0.5 shrink-0" />}{note.text}</p>}
      <div className="mt-2">
        <TrybeVideoIdeas brandId={b.brand_id} name={b.name} plan={b.video_plan || null} canRead={canReadWinners} isAdmin={isAdmin}
          emphasize={st.state === 'answered'} onPlan={(p) => onPatch({ video_plan: p, video_plan_at: new Date().toISOString() })} />
      </div>
    </div>
  )
}
