'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS (lib/reconnect; Seb, 2026-12-10). Pick who (every brand
// on your accepted campaigns, the brands you have talked with, or the ones you
// never messaged), write the message (MVP writes three versions that take
// turns), choose the pace and the window (tonight at 11 PM for 6 hours by
// default, or now, or any hour), and this page sends through SCOUT while it is
// open: one brand at a time, spread across the window, at most 1,000 a day.
//
// WHAT FAILURE LOOKS LIKE: each brand says sent, failed (with SCOUT's reason)
// or skipped; five failures in a row pause the run and say why, so a signed
// out Amazon never burns through the list.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Send, Pause, Play, Square, RotateCcw, Sparkles, Moon, Ban, AlertTriangle, Check, RefreshCw, X, Bookmark, Clock } from 'lucide-react'
import { requestSendByAsin, requestSendByBrand, requestBrandChats, requestAllBrandChats, requestCcBrands, requestReconnectAuto, requestReconnectState, requestMyCcCampaigns, requestCcBrandRead, getScoutStatus, type CcBrand, type MessagesChat } from '@/lib/extension-frame'
import { scoutAtLeast, SCOUT_CC_BRANDS_MIN_VERSION, SCOUT_RECONNECT_BACKGROUND_MIN_VERSION, SCOUT_CC_BRAND_READ_MIN_VERSION, SCOUT_CC_CHATS_ALL_MIN_VERSION } from '@/lib/scout-version'
import {
  AUDIENCES, AUDIENCE_WORDS, ASKS, ASK_WORDS, DEFAULT_ASKS, WINDOW_HOURS, DEFAULT_WINDOW_HOURS, DEFAULT_START_HOUR, RECONNECT_MAX_PER_DAY, RECONNECT_DEFAULT_PER_DAY, MIN_GAP_S, hourWords, windowWords, windowFits, hoursFor, nightsFor,
  messageProblems, splitMessage, campaignBrands, readSaid, mergeChatBrands, cleanSaved, SAVED_MAX, type SavedMessage, type Audience, type Ask, type BrandRead,
} from '@/lib/reconnect'
import { RETAINER_COMMIT_MAX } from '@/lib/retainer-ask'

const PINK = 'var(--accent)'
const soft = { color: 'var(--text-3)' }
const MARK = '---- Add to Message Group ----'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const hourLabel = hourWords
/** A time as the member reads it: "today at 12:00 PM", "tomorrow at 12:00 PM", or the weekday. */
function whenWords(iso: string): string {
  const d = new Date(iso), now = new Date()
  const day = d.toDateString() === now.toDateString() ? 'today' : d.toDateString() === new Date(now.getTime() + 864e5).toDateString() ? 'tomorrow' : d.toLocaleDateString([], { weekday: 'long' })
  return `${day} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}
const fmtWait = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`)

interface Counts { chats: number; accepted: number; messaged: number; never: number; recent: number; blocked: number; noChat: number; campaigns: number }
interface RunRow { id: string; audience: Audience; per_day: number; window_hours: number; start_hour: number; time_zone: string; status: string; total: number; runner?: string | null; runner_seen_at?: string | null; paused_reason?: string | null }

/** HAND THE RUN TO SCOUT (SCOUT 1.68.0): a fresh key for this run, given to SCOUT, which then sends with this
 *  page closed. An older SCOUT, or a handover that fails, leaves the page sending, and says so. */
async function handToScout(): Promise<'scout' | 'page' | 'old'> {
  const s = await getScoutStatus()
  if (!s.installed || !scoutAtLeast(s.version, SCOUT_RECONNECT_BACKGROUND_MIN_VERSION)) { await api({ action: 'page_runner' }); return 'old' }
  const k = await api({ action: 'runner_key' })
  if (!k.key) { await api({ action: 'page_runner' }); return 'page' }
  const h = await requestReconnectAuto(true, k.key, k.runId)
  if (!h.ok) { await api({ action: 'page_runner' }); return 'page' }
  return 'scout'
}
interface Recent { id: string; brand_name: string; product: string | null; state: string; reason: string | null; sent_at: string | null; updated_at: string }
interface Progress { counts: Record<string, number>; recent: Recent[]; sentToday: number; leftToday: number; nights: number; nextAt?: string; roomAt?: string | null; windowOpen?: boolean }
interface State { needsSql?: boolean; counts?: Counts; run?: RunRow | null; progress?: Progress | null; brandRead?: BrandRead | null; saved?: SavedMessage[] | null; error?: string }

/** How long the page waits for the three versions (the server gives up on a call by 40 seconds). */
const WRITE_WAIT_MS = 60_000

/** A call to the Reconnect route; with ms, it is stopped after that long (a TimeoutError the caller says). */
async function api(body?: Record<string, unknown>, ms?: number) {
  const signal = ms ? AbortSignal.timeout(ms) : undefined
  const r = await fetch('/api/cc/reconnect', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal } : { cache: 'no-store', signal })
  const j = await r.json().catch(() => ({}))
  return { ok: r.ok, ...j }
}

export default function ReconnectBrands() {
  const [st, setSt] = useState<State | null>(null)
  const load = useCallback(async () => { const j = await api(); setSt(j.error && !j.counts ? { error: j.error } : j) }, [])
  useEffect(() => { void load() }, [load])

  if (!st) return <div className="p-6 text-sm inline-flex items-center gap-2" style={soft}><Loader2 size={14} className="animate-spin" /> Reading your brands…</div>
  if (st.error) return <div className="p-6 text-sm">{st.error}</div>
  if (st.needsSql) return <div className="p-6 text-sm">Reconnect needs its database tables first (migration 487). Once they are in, reload this page.</div>
  const live = st.run && (st.run.status === 'running' || st.run.status === 'paused')
  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold">Reconnect with brands</h1>
        <p className="text-sm mt-1" style={soft}>One message to each brand you choose, sent by SCOUT in your own Amazon account, spread out across a window you pick. At most {RECONNECT_MAX_PER_DAY.toLocaleString()} brands a day.</p>
      </div>
      {live ? <RunPanel st={st} reload={load} /> : <Setup st={st} reload={load} />}
    </div>
  )
}

function Guidance({ scout = false }: { scout?: boolean }) {
  return (
    <div className="rounded-xl p-3 text-[13px] flex gap-2.5" style={{ background: 'rgba(124,58,237,.08)', border: '1px solid rgba(124,58,237,.25)' }}>
      <Moon size={16} className="shrink-0 mt-0.5" style={{ color: PINK }} />
      <div className="space-y-1">
        <p className="font-semibold">While MVP sends, let it do its thing</p>
        {scout
          ? <p>SCOUT sends this on its own, so you can close MVP. Keep the computer on, plugged in and Chrome open (SCOUT keeps the computer awake while it sends), and don&rsquo;t open Amazon pages in this browser until the window ends. SCOUT is using your Amazon account to send, and browsing Amazon at the same time can interrupt it. So pick hours you are away from the computer: overnight, or while you are at work with Chrome left on.</p>
          : <p>Leave this page open and in front, keep your computer awake and plugged in, and don&rsquo;t open Amazon pages in this browser until the window ends. SCOUT is using your Amazon account to send, and browsing Amazon at the same time can interrupt it. So pick hours you are away from the computer: overnight, or while you are at work. With SCOUT {SCOUT_RECONNECT_BACKGROUND_MIN_VERSION} or newer, SCOUT sends with this page closed.</p>}
      </div>
    </div>
  )
}

/** Said when the day's amount is more than the window holds (never two closer than 30 seconds): what goes, and the hours that fit it all. */
function TooMany({ perDay, hours }: { perDay: number; hours: number }) {
  const fits = windowFits(hours)
  if (perDay <= fits) return null
  const need = hoursFor(perDay)
  return <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color: '#b45309' }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {hours} hours hold about {fits.toLocaleString()} brands, since they go at least {MIN_GAP_S} seconds apart. So about {fits.toLocaleString()} a day go out, not {perDay.toLocaleString()}.{need ? ` For ${perDay.toLocaleString()} a day, pick ${need} hours or more.` : ''}</p>
}

function Setup({ st, reload }: { st: State; reload: () => Promise<void> }) {
  // EVERY BRAND IN YOUR MESSAGES: read by SCOUT 1.67.0 from Amazon's own list behind that page.
  const [brands, setBrands] = useState<CcBrand[] | null>(null)
  const [brandsNote, setBrandsNote] = useState('Reading the brands in your Amazon messages through SCOUT…')
  // Does this SCOUT carry a brand read on from where it stopped (lib/reconnect readSaid)? Unknown until read.
  const [carries, setCarries] = useState<boolean | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])
  const readMessages = useCallback(async (first: boolean) => {
    const s = await getScoutStatus()
    if (!mounted.current) return
    setCarries(s.installed ? scoutAtLeast(s.version, SCOUT_CC_BRAND_READ_MIN_VERSION) : undefined)
    if (!s.installed) { setBrandsNote('Needs SCOUT in Chrome to read the brands in your Amazon messages.'); return }
    if (!scoutAtLeast(s.version, SCOUT_CC_BRANDS_MIN_VERSION)) { setBrandsNote(`Needs SCOUT ${SCOUT_CC_BRANDS_MIN_VERSION} (you have ${s.version || 'an older one'}). It updates itself from the Chrome Web Store.`); return }
    const r = await requestCcBrands()
    if (!mounted.current) return
    if (r.ok && r.brands?.length) { setBrands(r.brands); setBrandsNote(''); if (first) setAudience((a) => (a === 'accepted' ? 'chats' : a)) }
    else setBrandsNote(r.ok ? 'SCOUT found no brands in your Amazon messages.' : `SCOUT could not read your Amazon messages (${r.error || 'no answer'}). Open Creator Connections once in Chrome, then press Update brand list.`)
  }, [])
  useEffect(() => { void readMessages(true) }, [readMessages])
  // YOUR AMAZON CHATS, for the counts (Seb, 2026-12-11): the skip below counts them before Start, as Start does.
  // SCOUT 1.70.0 reads every chat in Creator Connections Messages, 100 at a time with Amazon's next page token;
  // an older SCOUT reads the newest 100.
  const [inbox, setInbox] = useState<MessagesChat[] | null>(null)
  const [inboxRead, setInboxRead] = useState<{ all: boolean; more: boolean; stalled: boolean }>({ all: false, more: false, stalled: false })
  useEffect(() => {
    void (async () => {
      const s = await getScoutStatus()
      if (!s.installed) { if (mounted.current) setInbox([]); return }
      try {
        if (scoutAtLeast(s.version, SCOUT_CC_CHATS_ALL_MIN_VERSION)) {
          const r = await requestAllBrandChats()
          if (!mounted.current) return
          // SCOUT 1.70.0 called a next page that brought nothing new the end (Seb, 2026-12-11: 100 chats, "every
          // one"): pages past the first with no more chats than the pages before them is that, said as such.
          const stalled = !!r.stalled || ((r.pages ?? 1) > 1 && (r.chats?.length ?? 0) <= 100 * ((r.pages ?? 1) - 1))
          if (r.ok && r.chats) { setInbox(r.chats); setInboxRead({ all: true, more: !!r.more || stalled, stalled }); return }
        }
        const r = await requestBrandChats()
        if (mounted.current) setInbox(r.ok && r.chats ? r.chats.map((x) => ({ brand: x.brand, lastMsgTs: x.lastMsgTs })) : [])
      } catch { if (mounted.current) setInbox([]) }
    })()
  }, [])
  /** What the server needs of a chat: the brand and when it last spoke. */
  const inboxOut = useMemo(() => (inbox ?? []).map((x) => ({ brand: x.brand, lastMsgTs: x.lastMsgTs })), [inbox])
  // EVERY BRAND IN MESSAGES: Amazon's list, plus the brands of your chats once their ids agree with it.
  const merged = useMemo(() => (brands ? mergeChatBrands(brands, inbox ?? []) : null), [brands, inbox])
  const msgBrands = merged?.brands ?? null

  // UPDATE BRAND LIST (Seb, 2026-12-10): the Messages list again, then SCOUT reads the accepted campaigns on
  // Amazon. SCOUT 1.69.0 reads part after part, carrying on from where it stopped; an older SCOUT reads the
  // first part only (it gives up after 90 seconds). Each part is saved as it lands, one row per brand.
  const [read, setRead] = useState<BrandRead | null>(st.brandRead ?? null)
  const [upd, setUpd] = useState<{ busy: boolean; note: string }>({ busy: false, note: '' })
  const stopRead = useRef(false)
  const updateBrands = async () => {
    stopRead.current = false
    setUpd({ busy: true, note: 'SCOUT is reading the brands in your Amazon messages…' })
    await readMessages(false)
    const s = await getScoutStatus()
    if (!s.installed) { setUpd({ busy: false, note: 'Needs SCOUT in Chrome to read your accepted campaigns.' }); return }
    const carryOn = scoutAtLeast(s.version, SCOUT_CC_BRAND_READ_MIN_VERSION)
    let token = carryOn && read?.status === 'partial' ? read.next_token ?? null : null
    let page = carryOn && read?.status === 'partial' ? read.next_page ?? null : null
    let fresh = !(token || page)
    let note = ''
    for (let part = 1; part <= 500; part++) {
      setUpd({ busy: true, note: `SCOUT is reading your accepted campaigns on Amazon${part > 1 ? `, part ${part}` : ''}. Keep this page open and don't browse Amazon meanwhile; a part takes a few minutes. You can stop and carry on later.` })
      const r = carryOn ? await requestCcBrandRead({ startToken: token, startPage: page }) : await requestMyCcCampaigns({ maxPages: 55 })
      if (!mounted.current) return
      if (!r.ok) { note = `SCOUT could not read your accepted campaigns (${r.error || r.reason || 'no answer'}). Open Creator Connections once in Chrome, then press Update brand list again.`; break }
      const brandRows = campaignBrands(r.campaigns)
      const j = await api({
        action: 'brands_save', brands: brandRows, campaignsCount: r.campaigns.length, firstCampaignId: r.campaigns[0]?.campaignId || null,
        total: r.total, hasMore: r.hasMore, fresh,
        ...(carryOn && 'nextToken' in r ? { nextToken: r.nextToken ?? null, nextPage: r.nextPage ?? null } : {}),
      })
      if (j.read) setRead(j.read as BrandRead)
      if (!j.ok) { note = j.error || 'MVP could not save the brands SCOUT read.'; break }
      fresh = false
      token = j.read?.next_token ?? null; page = j.read?.next_page ?? null
      if (!carryOn) { note = `This SCOUT reads the first part only. SCOUT ${SCOUT_CC_BRAND_READ_MIN_VERSION} reads the rest; Chrome installs it once the Web Store approves it.`; break }
      if (j.read?.status !== 'partial' || !(token || page)) break
      if (stopRead.current) { note = 'Stopped. Update brand list carries on from here.'; break }
    }
    setUpd({ busy: false, note })
    await reload()
  }
  // The counts for the skip picked here, with your Amazon chats: until they land, the page's first counts.
  const [skipDays, setSkipDays] = useState(90)
  const [live, setLive] = useState<{ counts: Omit<Counts, 'chats'> & { chats?: number; talkedEver?: number }; skipDays: number } | null>(null)
  const [counting, setCounting] = useState(false)
  useEffect(() => {
    if (inbox === null) return
    let on = true
    setCounting(true)
    void api({ action: 'counts', skipDays, inbox: inboxOut, ...(msgBrands?.length ? { brands: msgBrands } : {}) }).then((j) => {
      if (!on) return
      setCounting(false)
      if (j.ok && j.counts) setLive({ counts: j.counts as Omit<Counts, 'chats'> & { chats?: number; talkedEver?: number }, skipDays })
    })
    return () => { on = false }
  }, [skipDays, inbox, inboxOut, msgBrands, st.counts])
  const c: Counts = live ? { ...live.counts, chats: live.counts.chats ?? msgBrands?.length ?? 0 } : { ...st.counts!, chats: msgBrands?.length ?? 0 }
  const chatsAfterSkips = !!live && live.counts.chats != null
  // AMAZON'S LIST CAN COME BACK SHORT: say so rather than call it every brand.
  const talkedEver = live?.counts.talkedEver ?? 0
  const chatsShort = !!msgBrands && talkedEver > msgBrands.length
    ? `Amazon listed ${msgBrands.length.toLocaleString()} brands to SCOUT, but MVP alone has a message to ${talkedEver.toLocaleString()}, so this is only part of your Messages.${inbox === null ? ' SCOUT is still reading your chats.' : ''}`
    : ''
  const chatsAdded = merged && merged.added > 0 && brands
    ? `${brands.length.toLocaleString()} from Amazon's brand list and ${merged.added.toLocaleString()} more from your chats, read by SCOUT`
    : ''
  const [audience, setAudience] = useState<Audience>('accepted')
  const [asks, setAsks] = useState<Ask[]>(DEFAULT_ASKS)
  const [note, setNote] = useState('')
  // RETAINERS (Seb, 2026-12-17): the videos a month the member could commit to, said in the retainer question.
  const [commit, setCommit] = useState('')
  const [versions, setVersions] = useState<string[]>([''])
  const [writing, setWriting] = useState(false)
  const [writeSecs, setWriteSecs] = useState(0)
  const [writeSaid, setWriteSaid] = useState('')
  const [perDay, setPerDay] = useState(RECONNECT_DEFAULT_PER_DAY)
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS)
  const [when, setWhen] = useState<'night' | 'now' | 'pick'>('night')
  const [startHour, setStartHour] = useState(DEFAULT_START_HOUR)
  const firstHour = when === 'night' ? DEFAULT_START_HOUR : when === 'now' ? new Date().getHours() : startHour
  const [starting, setStarting] = useState(false)
  // SAVED MESSAGES (Seb, 2026-12-11: "save the outgoing message so users can go back and use it.. save up to 5
  // different messages"): up to five, each with its versions; one click puts it back in the boxes.
  const [saved, setSaved] = useState<SavedMessage[] | null>(st.saved ?? null)
  const [saveName, setSaveName] = useState('')
  const [saveSaid, setSaveSaid] = useState('')
  const [savingMsg, setSavingMsg] = useState(false)
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const current = cleanSaved(versions)
  const sameAs = (m: SavedMessage) => current.length > 0 && JSON.stringify(m.versions) === JSON.stringify(current)
  const editing = saved?.find((m) => m.id === loadedId) ?? null
  const pickSaved = (m: SavedMessage) => {
    if (current.length && !(saved ?? []).some(sameAs) && !window.confirm(`Put “${m.name}” in place of the message in the boxes?`)) return
    setVersions(m.versions.length ? [...m.versions] : [''])
    setLoadedId(m.id); setSaveName(m.name); setSaveSaid('')
  }
  const saveMsg = async (asNew: boolean) => {
    setSavingMsg(true); setSaveSaid('')
    const j = await api({ action: 'save_message', versions, name: saveName, ...(editing && !asNew ? { id: editing.id } : {}) })
    setSavingMsg(false)
    if (Array.isArray(j.saved)) setSaved(j.saved as SavedMessage[])
    if (!j.ok) { setSaveSaid(j.error || 'MVP could not save the message.'); return }
    const list = (j.saved ?? []) as SavedMessage[]
    const mine = editing && !asNew ? list.find((m) => m.id === editing.id) : list.at(-1)
    if (mine) { setLoadedId(mine.id); setSaveName(mine.name) }
    setSaveSaid(editing && !asNew ? 'Saved over it.' : 'Saved. Use it again from here on any run.')
  }
  const removeSaved = async (m: SavedMessage) => {
    if (!window.confirm(`Delete the saved message “${m.name}”? The boxes keep what is in them.`)) return
    const j = await api({ action: 'delete_message', id: m.id })
    if (Array.isArray(j.saved)) setSaved(j.saved as SavedMessage[])
    if (!j.ok) { setSaveSaid(j.error || 'MVP could not delete the message.'); return }
    if (loadedId === m.id) setLoadedId(null)
    setSaveSaid('Deleted.')
  }
  const [err, setErr] = useState('')
  const count = c[audience]
  const segs = versions.map(splitMessage).filter((v) => v.length)
  const problems = segs.flatMap((v, i) => messageProblems(v).map((p) => `Version ${i + 1}: ${p}`))
  const every = Math.max(MIN_GAP_S, Math.round((hours * 3600) / Math.max(1, Math.min(perDay, Math.max(1, count)))))
  const days = nightsFor(count, perDay, hours)
  // Seb, 2026-12-11: "taking too long to write message". The seconds show while MVP writes, and the page stops
  // waiting after a minute and says so, instead of a spinner that never ends.
  const write = async () => {
    setWriting(true); setErr(''); setWriteSaid(''); setWriteSecs(0)
    const tick = setInterval(() => setWriteSecs((n) => n + 1), 1000)
    try {
      const j = await api({ action: 'draft', asks, note, ...(asks.includes('retainer') && commit.trim() ? { commit: commit.trim() } : {}) }, WRITE_WAIT_MS)
      if (Array.isArray(j.versions) && j.versions.length) {
        setVersions(j.versions)
        const left = Number(j.left) || 0
        if (j.versions.length < 3) setWriteSaid(`MVP wrote ${j.versions.length} of the three versions this time${left ? `; it left out ${left} that ${j.leftWhy || 'named an amount'}` : ''}. Try again for more, or add your own.`)
      } else setWriteSaid(j.error || 'MVP could not write the message. Try again, or write your own.')
    } catch (e) {
      setWriteSaid(e instanceof Error && e.name === 'TimeoutError' ? 'MVP did not answer within a minute, so it was stopped. Try again, or write your own.' : 'MVP could not be reached. Check your connection and try again.')
    } finally {
      clearInterval(tick)
      setWriting(false)
    }
  }
  const start = async () => {
    setStarting(true); setErr('')
    // Brands you talked with lately on Amazon are skipped too: the chats SCOUT read on this page, or the newest
    // 100 now if that read has not landed yet (best effort).
    let chats: Array<{ brand: string; lastMsgTs: number }> = inboxOut
    if (inbox === null) { try { const r = await requestBrandChats(); if (r.ok && r.chats) chats = r.chats.map((x) => ({ brand: x.brand, lastMsgTs: x.lastMsgTs })) } catch { /* best effort */ } }
    const h = firstHour
    const j = await api({ action: 'start', audience, versions: segs, perDay, hours, startHour: h, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, skipDays, inbox: chats, ...(audience === 'chats' ? { brands: msgBrands } : {}) })
    setStarting(false)
    if (!j.ok) { setErr(j.error || 'Could not start.'); return }
    await handToScout()
    await reload()
  }
  return (
    <div className="space-y-4">
      <section className="rounded-xl p-4 space-y-2.5" style={{ border: '1px solid var(--border)' }}>
        <h2 className="font-semibold text-[15px]">1. Who</h2>
        {AUDIENCES.map((a) => (
          <label key={a} className="flex items-start gap-2.5 text-[13.5px] cursor-pointer" style={a === 'chats' && !brands ? { opacity: 0.6 } : undefined}>
            <input type="radio" name="aud" checked={audience === a} onChange={() => setAudience(a)} disabled={a === 'chats' && !brands} className="mt-1" />
            <span><b>{AUDIENCE_WORDS[a].name}</b> {a === 'chats' && !brands ? null : <span className="tabular-nums" style={soft}>({c[a].toLocaleString()} brands{a === 'chats' && !chatsAfterSkips ? ', before the skips below' : ''})</span>}<br /><span style={a === 'chats' && chatsShort && !brandsNote ? { color: '#b45309' } : soft}>{a === 'chats' && brandsNote ? brandsNote : a === 'chats' && chatsShort ? chatsShort : a === 'chats' && chatsAdded ? chatsAdded : AUDIENCE_WORDS[a].says}</span></span>
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span>Skip brands I talked with in the last</span>
          <select value={skipDays} onChange={(e) => setSkipDays(Number(e.target.value))} className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--border)', background: 'var(--bg, #fff)' }}>
            {[30, 60, 90, 180].map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
        </div>
        <p className="text-[12.5px]" style={soft}>
          One message per brand. Left out now: {c.recent.toLocaleString()} talked with in the last {live?.skipDays ?? skipDays} days, {c.blocked.toLocaleString()} marked don&rsquo;t contact, {c.noChat.toLocaleString()} with no product to message through.{counting ? ' Counting again…' : ''}
        </p>
        <p className="text-[12.5px]" style={soft}>
          Talked with means MVP has a message to that brand: sent through MVP (a recap, a campaign message, an earlier reconnect){inbox === null ? ', and SCOUT is reading your Amazon chats (every one takes up to two minutes)' : inbox.length ? `, or among the ${inbox.length.toLocaleString()} ${!inboxRead.all ? `newest chats SCOUT read in your Amazon messages (SCOUT ${SCOUT_CC_CHATS_ALL_MIN_VERSION} reads them all)` : inboxRead.stalled ? 'newest chats SCOUT read in your Amazon messages (when it asked Amazon for the next ones, nothing new came back, so there may be more)' : inboxRead.more ? 'chats SCOUT read in your Amazon messages before its two minutes ran out (there are more)' : 'chats in your Amazon messages, every one, read by SCOUT'}` : ', and SCOUT read no Amazon chats this time'}. A brand counts only when MVP holds a campaign of theirs to send through (one you accepted or messaged), running or ended. The talked with lately are left out of every list.
        </p>
        <div className="rounded-lg p-2.5 space-y-1.5 text-[12.5px]" style={{ background: 'var(--surface-2, rgba(0,0,0,.03))' }}>
          <p style={soft}>MVP holds {c.campaigns.toLocaleString()} of your accepted campaigns. {readSaid(read, carries)}{read?.updated_at ? ` Last read ${new Date(read.updated_at).toLocaleString()}.` : ''}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={updateBrands} disabled={upd.busy} className="rounded-lg px-3 py-1.5 text-[12.5px] font-semibold inline-flex items-center gap-1.5 border disabled:opacity-60" style={{ borderColor: 'var(--border)' }}>
              {upd.busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Update brand list
            </button>
            {upd.busy && <button type="button" onClick={() => { stopRead.current = true }} className="text-[12.5px] font-semibold" style={soft}>Stop after this part</button>}
          </div>
          {upd.note && <p className={upd.busy ? '' : 'font-medium'}>{upd.note}</p>}
        </div>
      </section>

      <section className="rounded-xl p-4 space-y-2.5" style={{ border: '1px solid var(--border)' }}>
        <h2 className="font-semibold text-[15px]">2. The message</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
          {ASKS.map((a) => (
            <label key={a} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={asks.includes(a)} onChange={(e) => setAsks((x) => (e.target.checked ? [...x, a] : x.filter((y) => y !== a)))} /> {ASK_WORDS[a]}
            </label>
          ))}
        </div>
        {asks.includes('retainer') && (
          <div className="rounded-xl p-2.5 space-y-1.5 text-[12.5px]" style={{ border: '1px solid var(--border)', background: 'var(--surface-2)' }}>
            <label className="flex flex-wrap items-center gap-2">
              <span>Videos a month you could commit to (optional)</span>
              <input type="number" min={1} max={RETAINER_COMMIT_MAX} inputMode="numeric" value={commit} onChange={(e) => setCommit(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))} placeholder="e.g. 4" aria-label="Videos a month you could commit to" className="w-20 rounded-lg border px-2 py-1 bg-transparent" style={{ borderColor: 'var(--border)' }} />
            </label>
            <p style={soft}>The message asks whether the brand offers monthly retainers and how they work on its side. It never names an amount: the brand says its terms. It suits brands you already make videos for, so &ldquo;Every brand on my accepted campaigns&rdquo; or &ldquo;Brands I have talked with before&rdquo; fit it best. A version that names an amount or skips the question is left out.</p>
          </div>
        )}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} placeholder="Anything to add (optional), for example: I just started doing livestreams" className="w-full rounded-xl border px-3 py-2 text-[13px] bg-transparent" style={{ borderColor: 'var(--border)' }} />
        <button type="button" onClick={write} disabled={writing} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5 text-white disabled:opacity-60" style={{ background: PINK }}>
          {writing ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} {writing ? `Writing three versions, ${writeSecs} s` : 'Write three versions for me'}
        </button>
        {writeSaid && <p className="text-[13px]" style={{ color: '#e11d48' }}>{writeSaid}</p>}
        <p className="text-[12.5px]" style={soft}>Most of these brands have never talked with you, so keep it a friendly hello: no &ldquo;we loved working with you&rdquo;. The versions take turns, so brands don&rsquo;t all get the same words. [[BRAND]] becomes each brand&rsquo;s name; [[PRODUCT]], if you use it, one of their products from your campaigns. A blank line starts a new chat message.</p>
        {versions.map((v, i) => (
          <div key={i} className="space-y-1">
            <div className="flex items-center justify-between text-[12px] font-semibold"><span>Version {i + 1}</span>{versions.length > 1 && <button type="button" onClick={() => setVersions((x) => x.filter((_, k) => k !== i))} style={soft}>Remove</button>}</div>
            <textarea value={v} onChange={(e) => setVersions((x) => x.map((y, k) => (k === i ? e.target.value : y)))} rows={5} placeholder="Hi [[BRAND]], we are back creating content and would love to see where we can help your brand. Open to new collaborations right now..." className="w-full rounded-xl border px-3 py-2 text-[13px] bg-transparent" style={{ borderColor: 'var(--border)' }} />
          </div>
        ))}
        {versions.length < 5 && <button type="button" onClick={() => setVersions((x) => [...x, ''])} className="text-[12.5px] font-semibold" style={{ color: PINK }}>Add a version</button>}
        {problems.length > 0 && <ul className="text-[12.5px] space-y-0.5" style={{ color: '#e11d48' }}>{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        <div className="rounded-lg p-2.5 space-y-2 text-[12.5px]" style={{ background: 'var(--surface-2, rgba(0,0,0,.03))' }}>
          <p className="font-semibold inline-flex items-center gap-1.5"><Bookmark size={13} /> Saved messages{saved ? ` (${saved.length} of ${SAVED_MAX})` : ''}</p>
          {saved === null ? <p style={soft}>Saving messages needs one more database step first (migration 491).</p> : <>
            {saved.length === 0
              ? <p style={soft}>None yet. Save this message to use it again on a later run.</p>
              : (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Saved messages">
                  {saved.map((m) => (
                    <span key={m.id} className="inline-flex items-center rounded-full border" style={{ borderColor: sameAs(m) ? PINK : 'var(--border)' }}>
                      <button type="button" onClick={() => pickSaved(m)} title={m.versions.join('\n\n')} aria-pressed={sameAs(m)} className="pl-2.5 pr-1 py-1 font-semibold" style={sameAs(m) ? { color: PINK } : undefined}>
                        {m.name}{m.versions.length > 1 ? ` (${m.versions.length} versions)` : ''}
                      </button>
                      <button type="button" onClick={() => void removeSaved(m)} aria-label={`Delete the saved message ${m.name}`} className="pr-2 pl-0.5 py-1" style={soft}><X size={12} /></button>
                    </span>
                  ))}
                </div>
              )}
            <div className="flex flex-wrap items-center gap-2">
              <input value={saveName} onChange={(e) => setSaveName(e.target.value)} maxLength={60} placeholder="Name it (optional)" aria-label="Name for the saved message" className="rounded-lg border px-2 py-1 text-[12.5px] bg-transparent" style={{ borderColor: 'var(--border)' }} />
              {editing ? <>
                <button type="button" onClick={() => void saveMsg(false)} disabled={savingMsg || !current.length} className="rounded-lg px-2.5 py-1 font-semibold border disabled:opacity-60" style={{ borderColor: PINK, color: PINK }}>Save over &ldquo;{editing.name}&rdquo;</button>
                {saved.length < SAVED_MAX && <button type="button" onClick={() => void saveMsg(true)} disabled={savingMsg || !current.length} className="rounded-lg px-2.5 py-1 font-semibold border disabled:opacity-60" style={{ borderColor: 'var(--border)' }}>Save as a new message</button>}
              </> : (
                <button type="button" onClick={() => void saveMsg(true)} disabled={savingMsg || !current.length || saved.length >= SAVED_MAX} className="rounded-lg px-2.5 py-1 font-semibold border disabled:opacity-60" style={{ borderColor: PINK, color: PINK }}>Save this message</button>
              )}
              {savingMsg && <Loader2 size={13} className="animate-spin" />}
            </div>
            {!editing && saved.length >= SAVED_MAX && <p style={soft}>{SAVED_MAX} saved: delete one to save another.</p>}
            {saveSaid && <p className="font-medium">{saveSaid}</p>}
          </>}
        </div>
      </section>

      <section className="rounded-xl p-4 space-y-2.5" style={{ border: '1px solid var(--border)' }}>
        <h2 className="font-semibold text-[15px]">3. Pace and window</h2>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="w-28 font-semibold">Brands a day</span>
          <input type="range" min={25} max={RECONNECT_MAX_PER_DAY} step={25} value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} />
          <span className="tabular-nums font-semibold">{perDay.toLocaleString()}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="w-28 font-semibold">When</span>
          {(['night', 'now', 'pick'] as const).map((w) => (
            <label key={w} className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" name="when" checked={when === w} onChange={() => setWhen(w)} />{w === 'night' ? 'Tonight at 11 PM (recommended)' : w === 'now' ? 'Start now' : 'Pick my hours'}</label>
          ))}
          {when === 'pick' && (
            <select value={startHour} onChange={(e) => setStartHour(Number(e.target.value))} className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--border)', background: 'var(--bg, #fff)' }}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="w-28 font-semibold">For</span>
          {WINDOW_HOURS.map((h) => <label key={h} className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" name="hours" checked={hours === h} onChange={() => setHours(h)} />{h} hours</label>)}
        </div>
        <p className="text-[13px] font-semibold">Sends from {windowWords(firstHour, hours)} every day, your time. You can change the hours while it runs.</p>
        <p className="text-[12.5px]" style={soft}>About one brand every {every >= 60 ? `${Math.round(every / 60 * 10) / 10} minutes` : `${every} seconds`}, a little uneven so it isn&rsquo;t machine regular, and never two closer than 30 seconds. The same window every day until the list is done{count ? `: about ${days} ${days === 1 ? 'day' : 'days'} for ${count.toLocaleString()} brands` : ''}.</p>
        <TooMany perDay={perDay} hours={hours} />
      </section>

      <Guidance />
      {err && <p className="text-[13px]" style={{ color: '#e11d48' }}>{err}</p>}
      <button type="button" onClick={start} disabled={starting || !count || !segs.length || problems.length > 0}
        className="rounded-xl px-4 py-2.5 text-[14px] font-bold text-white inline-flex items-center gap-2 disabled:opacity-50" style={{ background: PINK }}>
        {starting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Start reconnecting with {count.toLocaleString()} brands
      </button>
    </div>
  )
}

function RunPanel({ st, reload }: { st: State; reload: () => Promise<void> }) {
  const run = st.run!, p = st.progress!
  const [line, setLine] = useState('')
  const [scoutMissing, setScoutMissing] = useState(false)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  // Keep the screen awake while this page is in front (where the browser allows it).
  useEffect(() => {
    if (run.status !== 'running') return
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let lock: any = null
    const ask = async () => { try { if (document.visibilityState === 'visible') lock = await (navigator as any).wakeLock?.request('screen') } catch { /* not allowed */ } }
    void ask()
    const onVis = () => { void ask() }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); try { lock?.release() } catch { /* gone */ } }
  }, [run.status])
  // SCOUT SENDS IT (1.68.0): this page only shows how it goes, and hands the run back to SCOUT if SCOUT lost it.
  const scoutRuns = run.runner === 'scout'
  const [scoutNext, setScoutNext] = useState<number | null>(null)
  useEffect(() => {
    if (!scoutRuns || run.status !== 'running') return
    let on = true, rehanded = false
    const look = async () => {
      const s = await requestReconnectState()
      if (!on) return
      if (s.ok && !s.on && !rehanded) { rehanded = true; await handToScout() }
      setScoutNext(s.ok && s.nextAt ? s.nextAt : null)
      void reload()
    }
    void look()
    const t = setInterval(look, 30_000)
    return () => { on = false; clearInterval(t) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoutRuns, run.status, run.id])
  // THE PAGE SENDS IT: an older SCOUT, while the run is on and this page is open.
  useEffect(() => {
    if (run.status !== 'running' || run.runner === 'scout') return
    let stop = false
    let fails = 0, done = 0
    ;(async () => {
      while (!stop && alive.current) {
        const n = await api({ action: 'next' })
        if (stop || !alive.current) break
        if (n.target) {
          setLine(`Sending to ${n.target.brand}…`)
          const segments: string[] = n.segments || []
          const text = segments.join(`\n\n${MARK}\n\n`)
          // Through the brand's campaign when MVP knows one; else by Amazon's brand id (SCOUT 1.67.0).
          const r = n.target.asin ? await requestSendByAsin(n.target.asin, text, n.target.campaignId ? [n.target.campaignId] : []) : await requestSendByBrand(String(n.target.gcorId || ''), text)
          if (r.error === 'not-installed') { setScoutMissing(true); setLine('SCOUT isn’t answering. That brand goes back in line on its own.'); break }
          await api({ action: 'result', targetId: n.target.id, ok: r.ok, reason: r.ok ? null : r.reason || r.error, segments })
          fails = r.ok ? 0 : fails + 1
          done++
          // Five in a row that did not go pause the run on MVP's side (lib/reconnect-server), with the reason.
          if (fails >= 5) {
            setLine('Paused: five brands in a row did not go. Check you are signed in to Amazon in this browser, then press Resume.')
            await reload()
            break
          }
          const secs = Number(n.gapSeconds) || 45
          for (let s = secs; s > 0 && !stop && alive.current; s--) { setLine(`${r.ok ? `Sent to ${n.target.brand}.` : `${n.target.brand} did not go (${r.reason || r.error || 'no reason'}).`} Next brand in ${s} s. ${n.leftToday} more today.`); await sleep(1000) }
          if (done % 5 === 0) void reload()
        } else if (n.wait === 'window') {
          setLine(`Waiting for the window: it opens in ${fmtWait(Number(n.opensInMinutes) || 0)}. Keep this page open.`)
          await sleep(Math.min(10, Math.max(1, Number(n.opensInMinutes) || 1)) * 60_000)
        } else if (n.wait === 'day') {
          setLine(`The day’s ${run.per_day} are used (every send in the last 24 hours counts, earlier reconnects too). The next go out once those are a day old, inside your hours.`)
          await sleep(15 * 60_000)
        } else if (n.done) { setLine('Every brand in the list has had its message.'); await reload(); break }
        else if (n.wait === 'paused') { await reload(); break }
        else await sleep(60_000)
      }
    })()
    return () => { stop = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.status, run.id, run.runner])
  const act = async (action: string) => {
    await api({ action })
    setScoutMissing(false)
    if (action === 'resume') await handToScout()
    if (action === 'stop') { try { await requestReconnectAuto(false) } catch { /* SCOUT forgets it on its own */ } }
    await reload()
  }
  const seen = run.runner_seen_at ? Math.max(0, Math.round((Date.now() - Date.parse(run.runner_seen_at)) / 60_000)) : null
  const c = p.counts
  // CHANGE THE HOURS (2026-12-11): new hours or a new day's amount without stopping the reconnect.
  const [edit, setEdit] = useState(false)
  const [ePer, setEPer] = useState(run.per_day)
  const [eStart, setEStart] = useState(run.start_hour)
  const [eHours, setEHours] = useState(run.window_hours)
  const [saving, setSaving] = useState(false)
  const [editSaid, setEditSaid] = useState('')
  const openEdit = () => { setEPer(run.per_day); setEStart(run.start_hour); setEHours(run.window_hours); setEditSaid(''); setEdit(true) }
  const saveHours = async () => {
    setSaving(true); setEditSaid('')
    const j = await api({ action: 'schedule', perDay: ePer, hours: eHours, startHour: eStart, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }, 30_000).catch(() => ({ ok: false, error: 'MVP did not answer. Try again.' }))
    if (!j.ok) { setEditSaid(j.error || 'Could not save the new hours.'); setSaving(false); return }
    // SCOUT asks MVP again now instead of at its next wake, so the new hours count at once.
    if (run.status === 'running' && scoutRuns) await handToScout()
    setSaving(false); setEdit(false)
    await reload()
  }
  const full = !!p.roomAt
  const nextWords = p.nextAt ? whenWords(p.nextAt) : ''
  return (
    <div className="space-y-4">
      <section className="rounded-xl p-4 space-y-3" style={{ border: '1px solid var(--border)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-[15px]">{AUDIENCE_WORDS[run.audience].name}</h2>
          <span className="text-[12px] font-bold uppercase rounded-full px-2.5 py-1" style={{ background: run.status === 'running' ? 'rgba(34,197,94,.15)' : 'rgba(234,179,8,.15)', letterSpacing: '0.05em' }}>{run.status === 'running' ? 'On' : 'Paused'}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          {[['Sent', c.sent], ['In line', c.queued + c.sending], ['Did not go', c.failed], ['Skipped', c.skipped]].map(([k, v]) => (
            <div key={String(k)} className="rounded-lg p-2" style={{ background: 'var(--surface-2, rgba(0,0,0,.03))' }}><div className="text-lg font-bold tabular-nums">{Number(v).toLocaleString()}</div><div className="text-[11.5px]" style={soft}>{k}</div></div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span><Clock size={13} className="inline -mt-0.5 mr-1" style={soft} />Sends from <b>{windowWords(run.start_hour, run.window_hours)}</b> every day ({run.time_zone}), up to <b>{run.per_day}</b> brands in any 24 hours.</span>
          {!edit && <button type="button" onClick={openEdit} className="rounded-lg px-2.5 py-1 text-[12.5px] font-semibold" style={{ border: '1px solid var(--border)' }}>Change hours</button>}
        </div>
        {edit && (
          <div className="rounded-lg p-3 space-y-2 text-[13px]" style={{ border: '1px solid var(--border)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-28 font-semibold">Starts at</span>
              <select value={eStart} onChange={(e) => setEStart(Number(e.target.value))} className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--border)', background: 'var(--bg, #fff)' }}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-28 font-semibold">For</span>
              {WINDOW_HOURS.map((h) => <label key={h} className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" name="edit-hours" checked={eHours === h} onChange={() => setEHours(h)} />{h} hours</label>)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-28 font-semibold">Brands a day</span>
              <input type="range" min={25} max={RECONNECT_MAX_PER_DAY} step={25} value={ePer} onChange={(e) => setEPer(Number(e.target.value))} />
              <span className="tabular-nums font-semibold">{ePer.toLocaleString()}</span>
            </div>
            <p className="font-semibold">Sends from {windowWords(eStart, eHours)} every day, your time.</p>
            <TooMany perDay={ePer} hours={eHours} />
            {editSaid && <p style={{ color: '#e11d48' }}>{editSaid}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={saveHours} disabled={saving} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5 text-white disabled:opacity-50" style={{ background: PINK }}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save the new hours</button>
              <button type="button" onClick={() => setEdit(false)} disabled={saving} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold" style={{ border: '1px solid var(--border)' }}>Cancel</button>
            </div>
          </div>
        )}
        <p className="text-[13px]">
          {full
            ? <>{p.sentToday} brands went out in the last 24 hours (every reconnect counts, earlier ones too), and you picked {run.per_day} a day, so the next one waits until enough of those are a day old. </>
            : <>{p.sentToday} sent in the last 24 hours, room for {p.leftToday} more. </>}
          {run.status === 'running' && nextWords && !(p.windowOpen && !full) && <b>The next brand goes {nextWords}. </b>}
          {p.nights ? `About ${p.nights} more ${p.nights === 1 ? 'day' : 'days'} to finish.` : ''}
        </p>
        {run.status === 'running' && scoutRuns && (
          <p className="text-[13px] font-semibold inline-flex flex-wrap items-center gap-1.5"><Check size={13} style={{ color: '#16a34a' }} /> SCOUT is sending this in the background. You can close this page.
            <span className="font-normal" style={soft}>{seen == null ? 'SCOUT has not checked in yet.' : `SCOUT last checked in ${seen === 0 ? 'just now' : `${seen} min ago`}.`}{scoutNext ? ` It wakes next at ${new Date(scoutNext).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : ''}</span>
          </p>
        )}
        {run.status === 'running' && !scoutRuns && <p className="text-[13px] font-semibold inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> {line || 'Starting…'}</p>}
        {run.status === 'paused' && run.paused_reason && <p className="text-[13px] inline-flex items-start gap-1.5" style={{ color: '#b45309' }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {run.paused_reason}</p>}
        {scoutMissing && <p className="text-[13px] inline-flex items-center gap-1.5" style={{ color: '#e11d48' }}><AlertTriangle size={13} /> Open Chrome with SCOUT on, then press Resume.</p>}
        <div className="flex flex-wrap gap-2">
          {run.status === 'running'
            ? <button type="button" onClick={() => act('pause')} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5" style={{ border: '1px solid var(--border)' }}><Pause size={13} /> Pause</button>
            : <button type="button" onClick={() => act('resume')} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5 text-white" style={{ background: PINK }}><Play size={13} /> Resume</button>}
          {scoutMissing && run.status === 'running' && <button type="button" onClick={() => { setScoutMissing(false); void act('resume') }} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5" style={{ border: '1px solid var(--border)' }}><Play size={13} /> Resume sending</button>}
          {c.failed > 0 && <button type="button" onClick={() => act('retry')} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5" style={{ border: '1px solid var(--border)' }}><RotateCcw size={13} /> Try the {c.failed} again</button>}
          <button type="button" onClick={() => { if (confirm('Stop this reconnect? Brands already messaged stay messaged; the rest are not sent.')) void act('stop') }} className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5" style={{ border: '1px solid var(--border)' }}><Square size={13} /> Stop</button>
        </div>
      </section>
      <Guidance scout={scoutRuns} />
      <section className="rounded-xl p-4 space-y-1.5" style={{ border: '1px solid var(--border)' }}>
        <h3 className="font-semibold text-[14px]">Latest</h3>
        {p.recent.length === 0 && <p className="text-[13px]" style={soft}>Nothing sent yet.</p>}
        {p.recent.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center gap-2 text-[13px] py-1" style={{ borderTop: '1px solid var(--border)' }}>
            {t.state === 'sent' ? <Check size={13} style={{ color: '#16a34a' }} /> : t.state === 'failed' ? <AlertTriangle size={13} style={{ color: '#e11d48' }} /> : <Loader2 size={13} style={soft} />}
            <span className="font-semibold">{t.brand_name}</span>
            <span style={soft}>{t.state === 'sent' ? 'sent' : t.state === 'failed' ? `did not go: ${t.reason || 'no reason'}` : t.state === 'skipped' ? t.reason || 'skipped' : 'sending'}</span>
            <button type="button" onClick={async () => { await api({ action: 'skip_brand', brand: t.brand_name }); await reload() }} className="ml-auto text-[12px] inline-flex items-center gap-1" style={soft} title="Never message this brand from Reconnect again"><Ban size={12} /> Don&rsquo;t contact</button>
          </div>
        ))}
      </section>
    </div>
  )
}
