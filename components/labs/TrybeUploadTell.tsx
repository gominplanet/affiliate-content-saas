'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// "Tell <brand> about it", under the videos just sent to that brand
// (lib/trybe-upload-note). One ready message, editable, for all of them,
// written the way the creator writes to brands (Seb, 2026-10-29: "make it the
// user's voice"): MVP writes it from their own TRYBE messages (useTrybeVoice).
// Without those, or when the writer fails, it is the standard message, and
// the box says which one it is showing and why. Send
// puts it in the brand's TRYBE chat through SCOUT and says Sent only once it
// shows in the chat (trybe-chat-send); Open the chat opens it in the Inbox.
// No chat yet, telling them already today: each is said, so a box that did
// nothing never looks like one that sent. The words are the creator's to
// send, pay words included (Seb, 2026-12-19: "lift the pay word ban").

import { useEffect, useRef, useState } from 'react'
import { Loader2, Send, MessageCircle, Check, ExternalLink } from 'lucide-react'
import type { Conversation } from '@/components/labs/TrybeInbox'
import { sendInTrybeChat } from '@/components/labs/trybe-chat-send'
import { uploadNoteText, readTold, rememberTold, toldToday } from '@/lib/trybe-upload-note'
import { brandPageUrl } from '@/lib/trybe-brand-page'
import { readVoice, rememberMvpText } from '@/components/labs/useTrybeVoice'
import { isGroupName, memberCount, nearChats } from '@/lib/trybe-brand-chat'

const soft = { color: 'var(--text-soft)' }
const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export default function TrybeUploadTell({ brandId, brandName, videos, chat: found, convos = [], chatsRead, canChat, me, myName, onOpenChat }: {
  brandId: string
  brandName: string
  /** The videos now in this brand's review, with the products each was tagged with. */
  videos: { products: string[] }[]
  chat: Conversation | null
  /** Every TRYBE chat read, for a chat whose name only looks like the brand's. */
  convos?: Conversation[]
  /** The chat list was read; a null chat then means there is none. */
  chatsRead: boolean
  /** SCOUT can send in TRYBE chats. */
  canChat: boolean
  me: string[]
  myName: string
  onOpenChat?: (chatId: string) => void
}) {
  // A chat the member picked when none has the brand's exact name.
  const [picked, setPicked] = useState<Conversation | null>(null)
  const chat = found ?? picked
  const near = found ? [] : nearChats(brandName, convos)
  const people = chat ? memberCount(chat.raw) : null
  const draft = uploadNoteText(brandName, videos, myName)
  const products = Array.from(new Set(videos.flatMap((v) => v.products))).slice(0, 6)
  const ask = JSON.stringify({ brandName, count: videos.length, products })
  const [text, setText] = useState(draft)
  // Which message is in the box: in the creator's voice, MVP's standard one
  // (and why), or still being written.
  const [made, setMade] = useState<{ by: 'writing' | 'voice' | 'standard'; why?: string }>({ by: 'writing' })
  const edited = useRef(false)
  const run = useRef(0)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  // undefined until this browser's record is read, so a brand told today is
  // not written to again for nothing.
  const [told, setTold] = useState<Date | null | undefined>(undefined)
  const [again, setAgain] = useState(false)
  useEffect(() => { setTold(toldToday(readTold(), brandId)) }, [brandId])
  const showing = told !== undefined && (!told || again)

  const write = async () => {
    const mine = ++run.current
    const standard = (why: string) => { if (mine === run.current && !edited.current) { setText(draft); setMade({ by: 'standard', why }) } }
    const voice = readVoice()
    if (!voice.length) return standard('MVP has not read how you write to brands yet. It learns that from your Inbox once a day, so open the Inbox and the next one is written your way.')
    setMade({ by: 'writing' })
    try {
      const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'upload_note', ...JSON.parse(ask), voice }) })
      const d = await r.json().catch(() => ({})) as { ok?: boolean; text?: string; error?: string }
      if (!r.ok || !d.text) return standard(`MVP could not write it your way just now (${d.error || `error ${r.status}`}).`)
      if (mine !== run.current || edited.current) return
      rememberMvpText(d.text)
      setText(d.text); setMade({ by: 'voice' })
    } catch {
      standard('MVP could not write it your way just now (no answer).')
    }
  }
  // Written when the box shows, and again when another video joins this
  // brand, unless the creator already changed the words.
  useEffect(() => { if (showing && !edited.current) void write() }, [showing, ask]) // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    if (!chat) return
    setSending(true); setResult(null)
    try {
      const r = await sendInTrybeChat(chat.id, text.trim(), me, myName)
      if (r.sent) {
        // Words MVP wrote: never learned back as the creator's own.
        rememberMvpText(text.trim())
        const at = new Date()
        rememberTold(brandId, at)
        setTold(at); setAgain(false)
        setResult({ ok: true, text: r.already ? `That message was already in your ${brandName} chat.` : `Sent in your ${brandName} chat at ${time(at)}.` })
      } else setResult({ ok: false, text: r.text })
    } catch (e) {
      setResult({ ok: false, text: `Not sent: ${e instanceof Error ? e.message : 'SCOUT did not answer'}.` })
    } finally { setSending(false) }
  }

  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: '#C4B5FD', background: 'rgb(var(--brand-rgb) / 0.05)' }}>
      <p className="text-[14px] font-semibold inline-flex items-center gap-1.5"><MessageCircle size={15} /> Tell {brandName} about {videos.length === 1 ? 'it' : `your ${videos.length} videos`}</p>

      {told && !again ? (
        <div className="mt-2 text-[13px]">
          <p className="inline-flex items-center gap-1.5" style={{ color: '#15803D' }}><Check size={14} /> {result?.ok ? result.text : `You told ${brandName} at ${time(told)} today.`}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {chat && onOpenChat && <button type="button" onClick={() => onOpenChat(chat.id)} className="rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold" style={{ borderColor: 'var(--border)' }}>Open the chat</button>}
            <button type="button" onClick={() => { setAgain(true); setResult(null) }} className="text-[12.5px] underline" style={soft}>Write another message</button>
          </div>
        </div>
      ) : (
        <>
          {made.by === 'writing' ? (
            <p className="mt-2 text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Writing it the way you write to brands</p>
          ) : (
            <>
              <textarea value={text} onChange={(e) => { edited.current = true; setText(e.target.value) }} rows={5} maxLength={1500}
                className="mt-2 w-full rounded-lg border px-3 py-2 text-[13px] bg-transparent" style={{ borderColor: 'var(--border)', color: 'var(--text)' }} />
              <p className="text-[12px] mt-0.5" style={soft}>
                {made.by === 'voice' ? 'Written the way you write to brands, from your own TRYBE messages. Change anything before you send.' : `This is MVP's standard message. ${made.why || ''}`}
                {' '}<button type="button" onClick={() => { edited.current = false; void write() }} className="underline">Write it again</button>
              </p>
            </>
          )}
          {!canChat ? (
            <p className="text-[12.5px] mt-2" style={soft}>Sending in TRYBE chats needs SCOUT with TRYBE chats switched on. You can copy the message and send it on TRYBE.</p>
          ) : !chatsRead ? (
            <p className="text-[12.5px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your TRYBE chats</p>
          ) : !chat ? (
            <div className="text-[12.5px] mt-2" style={soft}>
              <p>
                MVP read your {convos.length ? `${convos.length} newest ` : ''}TRYBE chats and none is named {brandName}.{' '}
                <a href={brandPageUrl(brandId)} target="_blank" rel="noopener noreferrer" className="underline inline-flex items-center gap-1">Open {brandName} on TRYBE <ExternalLink size={11} /></a>
              </p>
              {near.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span>Is it one of these?</span>
                  {near.map((c) => (
                    <button key={c.id} type="button" onClick={() => setPicked(c)} className="rounded-lg border px-2.5 py-1 text-[12px] font-semibold" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>{c.name}</button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void send()} disabled={sending || made.by === 'writing' || !text.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50" style={{ background: 'var(--accent)' }}>
                {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send in {brandName} chat
              </button>
              {onOpenChat && <button type="button" onClick={() => onOpenChat(chat.id)} className="rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold" style={{ borderColor: 'var(--border)' }}>Open the chat</button>}
              {/* Which chat it goes to, said, so a group chat is never a surprise. */}
              <span className="basis-full text-[12px]" style={soft}>
                Goes to your TRYBE chat &ldquo;{chat.name}&rdquo;{isGroupName(chat.name) ? `, a group chat${people ? ` with ${people} people` : ''}` : ''}.
                {picked && !found && <> You picked it. <button type="button" onClick={() => setPicked(null)} className="underline">Pick another</button></>}
              </span>
            </div>
          )}
          {result && <p className="text-[12.5px] mt-2" style={{ color: result.ok ? '#15803D' : '#B45309' }}>{result.text}</p>}
        </>
      )}
    </div>
  )
}
