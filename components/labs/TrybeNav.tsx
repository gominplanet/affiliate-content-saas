'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE NEW TRYBE'S MENU (Seb, 2026-11-06: "everything needs to have a place and
// a reason to be there"). Home, then the three jobs in the order a creator
// does them: get brands, make the videos, keep track.
//
// TWO LEVELS, NEVER A SCROLLER (Seb, 2026-11-06: "i do not like the slider for
// the menu selection.. need to figure something else better visually"). One
// bar of thirteen pages ran wider than the screen and scrolled sideways under
// a scrollbar. Now the four jobs sit side by side as big buttons (two by two
// on a phone), each saying what waits in it, and the pages of the open job sit
// under them as tabs that wrap. Nothing is hidden off the edge.

import { useEffect, useState } from 'react'
import { Mail, Smartphone, Film, LayoutDashboard, Search, Users, Rocket, ScanSearch, ShoppingBag, Send, Inbox, Clapperboard, UploadCloud, CalendarDays, CalendarClock, ScrollText, Lightbulb, BarChart3, ListChecks, Bell, Megaphone, ChevronRight, ChevronUp, LayoutGrid, MessageCircle, Check, Star, Trophy, Lock, Wand2, Radar, MessageSquareText, Handshake, type LucideIcon } from 'lucide-react'
import type { Tab } from '@/components/labs/TrybeOutreach'

type Item = { label: string; icon: LucideIcon; tabs: Tab[]; count?: 'queue' | 'unread' | 'due' | 'edits' | 'invites'; /** Shown only while the Video Builder is not open to this account, which writes the scripts itself. */ noStudio?: boolean }
type Group = { id: string; label: string; icon: LucideIcon; hint: string; /** The job's colour on the card menu (dark enough for white words on it). */ color?: string; items: Item[] }
const GROUPS: Group[] = [
  { id: 'home', label: 'Home', icon: LayoutDashboard, hint: 'What needs you today', items: [{ label: 'Home', icon: LayoutDashboard, tabs: ['home'] }, { label: 'Invites', icon: Mail, tabs: ['invites'], count: 'invites' }, { label: 'Deadlines', icon: CalendarClock, tabs: ['deadlines'], count: 'due' }] },
  { id: 'get', label: 'Get brands', icon: Megaphone, hint: 'Find, message, answer', items: [
    { label: 'Find brands', icon: Search, tabs: ['find'] },
    { label: 'Star brands', icon: Rocket, tabs: ['stars'] },
    { label: 'Top 100', icon: Trophy, tabs: ['top100'] },
    { label: 'Match my TikTok', icon: ScanSearch, tabs: ['filmed'] },
    { label: 'Match my Amazon', icon: ShoppingBag, tabs: ['amazonMatch'] },
    { label: 'Outreach', icon: Send, tabs: ['queue', 'sent'], count: 'queue' },
    { label: 'Inbox', icon: Inbox, tabs: ['inbox'], count: 'unread' },
  ] },
  { id: 'make', label: 'Make videos', icon: Clapperboard, hint: 'Scripts, filming, uploads', items: [
    // ONE SCRIPT TAB (Seb, 2026-11-06: "Under Tribe, it should only be brand
    // scripts"): pick the brand, pick the product, and the script agent writes.
    { label: 'Brand scripts', icon: Clapperboard, tabs: ['create'] },
    { label: 'Video Builder', icon: Wand2, tabs: ['studio'] },
    { label: 'Upload', icon: UploadCloud, tabs: ['upload'] },
    { label: 'This week', icon: CalendarDays, tabs: ['week'] },
    { label: 'What’s working', icon: Lightbulb, tabs: ['working'] },
    // TOP CREATORS (Seb, 2026-12-19: "where is top creators?", then "yes add
    // both"): the section of What's working on a row of its own.
    { label: 'Top creators', icon: Users, tabs: ['creators'] },
  ] },
  { id: 'track', label: 'Track', icon: BarChart3, hint: 'Earnings and what changed', items: [
    { label: 'Earnings', icon: BarChart3, tabs: ['analytics', 'brands'] },
    { label: 'Submissions', icon: ListChecks, tabs: ['submissions'] },
    { label: 'What changed', icon: Bell, tabs: ['changes'] },
    { label: 'Ad Watch', icon: Radar, tabs: ['adwatch'] },
    { label: 'Sales tracking', icon: MessageSquareText, tabs: ['attribution'] },
    // RETAINERS (Seb, 2026-12-17): agreed retainers and the retainer ask, sent on Trybe.
    { label: 'Retainers', icon: Handshake, tabs: ['retainers'] },
  ] },
]

// FIVE JOBS, IN THE ORDER A CREATOR WORKS (labs-preview trybe_layout; Seb,
// 2026-11-08: "I like what's under home ... But then the get brands has find,
// star brands, outreach, inbox, all that stuff. I think this could be better.
// Then the next one is called make videos, and it has brand scripts, uploads,
// this week, and what's working. I don't know if that also makes sense there
// ... Can we have a better, I guess, hierarchy of things?").
//   Home holds what is happening: today, the week's plan, what changed.
//   Find brands holds the searching, and only that.
//   Messages holds every word to and from a brand: replies, requests waiting
//   to go, requests sent. The red number lives here.
//   Videos holds a video's whole life: its script, its upload, what the brand
//   said about it, and what is working for others.
//   Earnings holds what came of it, in all and by brand.
// Every page is its own button: no page holds a second switch inside it.
export const GROUPS_V3: Group[] = [
  { id: 'home', label: 'Home', icon: LayoutDashboard, hint: 'What needs you', color: '#C2410C', items: [
    { label: 'Today', icon: LayoutDashboard, tabs: ['home'] },
    // INVITES (Seb, 2026-12-03: "an alert system, just like we do with
    // messages, just like we do with deadlines, for ... brands that are
    // requesting to work with us and inviting us"): every brand that invited
    // the creator on TRYBE, with the same red number.
    { label: 'Brand invites', icon: Mail, tabs: ['invites'], count: 'invites' },
    // DEADLINES (Seb, 2026-12-02: "call it Deadlines and have it a sub menu
    // of Home .. super important and needs to be prominent"): the red number
    // for samples late or due within 3 days lives here now.
    { label: 'Deadlines', icon: CalendarClock, tabs: ['deadlines'], count: 'due' },
    { label: 'This week', icon: CalendarDays, tabs: ['week'] },
    { label: 'What changed', icon: Bell, tabs: ['changes'] },
  ] },
  { id: 'find', label: 'Find brands', icon: Search, hint: 'Search TRYBE', color: '#7C3AED', items: [
    { label: 'Find brands', icon: Search, tabs: ['find'] },
    { label: 'Star brands', icon: Rocket, tabs: ['stars'] },
    // THE TOP 100 BOARD (Seb, 2026-11-16): who is winning TRYBE's Top 100,
    // and who is worth contacting (labs-preview trybe_top_board).
    { label: 'Top 100', icon: Trophy, tabs: ['top100'] },
    // MATCH MY TIKTOK (Seb, 2026-11-09): the TRYBE brands you already filmed.
    { label: 'Match my TikTok', icon: ScanSearch, tabs: ['filmed'] },
    // MATCH MY AMAZON (Seb, 2026-12-18; labs-preview amazon_match).
    { label: 'Match my Amazon', icon: ShoppingBag, tabs: ['amazonMatch'] },
  ] },
  // WHAT'S WORKING, A JOB OF ITS OWN (Seb, 2026-11-30: "What's working should
  // be in the top menu ... between find brands and messages").
  { id: 'working', label: 'What\u2019s working', icon: Lightbulb, hint: 'What wins on TRYBE', color: '#B45309', items: [
    { label: 'What\u2019s working', icon: Lightbulb, tabs: ['working'] },
    { label: 'Top creators', icon: Users, tabs: ['creators'] },
  ] },
  { id: 'messages', label: 'Messages', icon: MessageCircle, hint: 'Replies, requests', color: '#2563EB', items: [
    { label: 'Inbox', icon: Inbox, tabs: ['inbox'], count: 'unread' },
    { label: 'Ready to send', icon: Send, tabs: ['queue'], count: 'queue' },
    { label: 'Sent requests', icon: Check, tabs: ['sent'] },
  ] },
  // VIDEOS: VIDEO BUILDER, UPLOAD, SUBMISSIONS (Seb, 2026-11-30). The Video
  // Builder takes a video from brand and product through the rules, the
  // scripts, filming and the edit to sending it. Brand scripts shows in its
  // place only where the Video Builder is not open yet (labs-preview
  // trybe_studio), so every account can still write scripts.
  { id: 'videos', label: 'Videos', icon: Clapperboard, hint: 'Build, upload, track', color: '#DB2777', items: [
    // CURRENT EDITS (Seb, 2026-12-02: "a continuation of what the phone was
    // doing ... a submenu says current edits, maybe with a little
    // notification number"): sets the phone sent, one press from Make. Shown
    // where the Video Builder is open, with how many sets wait.
    { label: 'Current edits', icon: Smartphone, tabs: ['edits'], count: 'edits' },
    { label: 'Video Builder', icon: Wand2, tabs: ['studio'] },
    // EDITED VIDEOS (Seb, 2026-12-02: "we also have to have edited videos so
    // we can go back onto it if we need to change anything or download or
    // submit"): every Video Builder video, by brand and product.
    { label: 'Edited videos', icon: Film, tabs: ['edited'] },
    // SCRIPT WRITER, FOR EVERYONE (Seb, 2026-12-02: "some people still just
    // want to do scriptwriter and have it as a teleprompter on their own end
    // and do their own editing"): beside the Video Builder, whose sets can
    // take in what it writes.
    { label: 'Script writer', icon: ScrollText, tabs: ['create'] },
    { label: 'Upload videos', icon: UploadCloud, tabs: ['upload'] },
    { label: 'Submissions', icon: ListChecks, tabs: ['submissions'] },
  ] },
  { id: 'earnings', label: 'Earnings', icon: BarChart3, hint: 'Pay, by brand', color: '#15803D', items: [
    { label: 'Earnings', icon: BarChart3, tabs: ['analytics'] },
    { label: 'Earnings by brand', icon: Star, tabs: ['brands'] },
    // AD WATCH (Seb, 2026-12-14; labs-preview ad_watch): every Meta ad that runs your videos.
    { label: 'Ad Watch', icon: Radar, tabs: ['adwatch'] },
    // ATTRIBUTION CHECK (Seb, 2026-12-15; labs-preview attribution_check): how each brand counts your sales.
    { label: 'Sales tracking', icon: MessageSquareText, tabs: ['attribution'] },
    // RETAINERS (Seb, 2026-12-17): agreed retainers and the retainer ask, sent on Trybe.
    { label: 'Retainers', icon: Handshake, tabs: ['retainers'] },
  ] },
]

// WHAT EACH PAGE IS FOR, ON ITS CARD (Seb, 2026-12-19: "hard to follow..
// let's have all pages show in colorful cards easy to see and easy to pick
// with proper titles stating what they are"). One short line under each
// title, saying only what the page does (its says line in TrybeOutreach is the
// long form). No dashes, no year.
export const PAGE_LINES: Partial<Record<Tab, string>> = {
  home: 'What needs you right now',
  invites: 'Brands that invited you, and what each pays',
  deadlines: 'Sample videos you owe, soonest first',
  week: 'Your samples and your next 7 days',
  changes: 'New brands and pay changes this week',
  find: 'Brands that fit your channel, to message',
  stars: 'Top rated brands running the most Meta ads',
  top100: 'Who is winning TRYBE\u2019s Top 100 this month',
  filmed: 'TRYBE brands you already filmed on TikTok',
  amazonMatch: 'TRYBE brands you already filmed for Amazon',
  working: 'How the Top 100 videos open, with examples',
  creators: 'Who has the most videos in the Top 100',
  inbox: 'Your TRYBE chats with brands',
  queue: 'Requests written and waiting to go',
  sent: 'Who you asked and who answered',
  edits: 'Sets from your phone waiting to be made',
  studio: 'Pick a brand and build a video step by step',
  edited: 'Watch, download or send your videos',
  create: 'Scripts that follow a brand\u2019s brief',
  upload: 'Send what you filmed to its brand',
  submissions: 'Every video you sent and what the brand said',
  analytics: 'What you earned and how your ads do',
  brands: 'What each brand paid you and approved',
  adwatch: 'Whether the ads running your videos pay you',
  attribution: 'How each brand counts your sales',
  retainers: 'Retainers brands agreed with you',
}

/** The colour of the job a page sits in on the card menu, for the header above it. */
export function pageColorV3(tab: Tab): string | null {
  return GROUPS_V3.find((g) => g.items.some((it) => it.tabs.includes(tab)))?.color ?? null
}

/** What the new menu calls a page, for the header above it. */
export function pageLabelV3(tab: Tab): string | null {
  for (const g of GROUPS_V3) for (const it of g.items) if (it.tabs.includes(tab)) return it.label
  return null
}

/** The job a page belongs to (Home when it is not in the menu). Pure. */
export function groupOf(tab: Tab, layout = false): string {
  const groups = layout ? GROUPS_V3 : GROUPS
  return (groups.find((g) => g.items.some((it) => it.tabs.includes(tab))) ?? groups[0]).id
}

/** `locked`: a tab that is Pro on this plan (TRYBE MVP Free), drawn with a lock. */
export default function TrybeNav({ tab, queue, unread, due = 0, edits = 0, invites = 0, go, layout = false, topBoard = false, studio = false, editingOff = false, adWatch = false, attribution = false, amazonMatch = false, locked }: { tab: Tab; queue: number; unread: number; /** Sample videos due within 3 days or a little late (lib/trybe-sample-deadlines). */ due?: number; /** Sets the phone sent that wait to be made (lib/current-edits). */ edits?: number; /** Brands that invited the creator on TRYBE (lib/trybe-invites). */ invites?: number; go: (t: Tab) => void; layout?: boolean; topBoard?: boolean; studio?: boolean; /** Video editing switched off (lib/video-editing): no Video Builder or Current edits; Edited videos stays, to watch, download and send. */ editingOff?: boolean; /** Ad Watch, where Labs opens it (labs-preview ad_watch). */ adWatch?: boolean; /** Match my Amazon, where Labs opens it (labs-preview amazon_match). */ amazonMatch?: boolean; /** Sales tracking, where Labs opens it (labs-preview attribution_check). */ attribution?: boolean; locked?: (t: Tab) => boolean }) {
  // The Top 100 board only where Labs opens it (labs-preview trybe_top_board).
  const groups = (layout ? GROUPS_V3 : GROUPS).map((g) => ({ ...g, items: g.items.filter((it) => (topBoard || !it.tabs.includes('top100')) && (adWatch || !it.tabs.includes('adwatch')) && (amazonMatch || !it.tabs.includes('amazonMatch')) && (attribution || (!it.tabs.includes('attribution') && !it.tabs.includes('retainers'))) && (studio && !editingOff ? !it.noStudio : !it.tabs.includes('studio') && !it.tabs.includes('edits') && (studio || !it.tabs.includes('edited')))) }))
  const open = groupOf(tab, layout)
  const countOf = (it: Item) => (it.count === 'queue' ? queue : it.count === 'unread' ? unread : it.count === 'due' ? due : it.count === 'invites' ? invites : it.count === 'edits' && studio && !editingOff ? edits : 0)
  const firstOf = (it: Item): Tab => (it.count === 'queue' && it.tabs.includes('sent') ? (queue ? 'queue' : 'sent') : it.tabs[0])
  const active = groups.find((g) => g.id === open)!
  if (layout) return <CardMenu groups={groups.filter((g) => g.items.length > 0)} tab={tab} go={go} countOf={countOf} firstOf={firstOf} locked={locked} />
  return (
    <nav aria-label="TRYBE" className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
      {/* The four jobs. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 p-1.5">
        {groups.map((g) => {
          const on = g.id === open
          const waiting = g.items.reduce((n, it) => n + countOf(it), 0)
          const Icon = g.icon
          return (
            <button key={g.id} type="button" data-tour={`nav-${g.id}`} aria-current={on ? 'true' : undefined}
              onClick={() => { if (!on) go(firstOf(g.items[0])) }}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 hover:brightness-[1.03]"
              style={on
                ? { background: 'var(--accent)', color: '#fff', outlineColor: 'var(--accent)' }
                : { background: 'var(--surface-2)', color: 'var(--text)', outlineColor: 'var(--accent)' }}>
              <span className="shrink-0 grid place-items-center w-8 h-8 rounded-lg" style={on ? { background: 'rgba(255,255,255,0.18)' } : { background: 'var(--surface)', color: 'var(--accent-text, var(--accent))' }}>
                <Icon size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[14px] font-bold leading-tight">
                  {g.label}
                  {/* THE SIDEBAR'S RED NUMBER, HERE TOO (Seb, 2026-11-06: "the
                      little number 2 should also be duplicated where it says
                      get brands ... so people know where to go to clear
                      that number"): the same unread replies, in the same red. */}
                  {g.items.some((it) => it.count === 'unread') && unread > 0 && <UnreadDot n={unread} />}
                  {/* DEADLINES COMING UP, IN THE SAME RED (Seb, 2026-12-01: "just like
                      messages has a little, red number ... deadlines are coming up"). */}
                  {g.items.some((it) => it.count === 'due') && due > 0 && <UnreadDot n={due} what="due" />}
                  {/* Brands that invited you, in the same red (Seb, 2026-12-03). */}
                  {g.items.some((it) => it.count === 'invites') && invites > 0 && <UnreadDot n={invites} what="invites" />}
                  {/* Sets from the phone waiting to be made, on Videos too. */}
                  {studio && !editingOff && g.items.some((it) => it.count === 'edits') && edits > 0 && <UnreadDot n={edits} what="edits" />}
                </span>
                {/* What waits shows at every width; the plain hint only where it fits. */}
                <span className={`${waiting > 0 ? 'block' : 'hidden sm:block'} text-[11.5px] leading-tight mt-0.5 truncate`} style={{ color: on ? 'rgba(255,255,255,0.85)' : waiting > 0 ? 'var(--accent-text, var(--accent))' : 'var(--text-3)', fontWeight: waiting > 0 ? 600 : 400 }}>
                  {waiting > 0 ? <>{waiting} waiting<span className="hidden sm:inline"> on you</span></> : g.hint}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {/* THE PAGES OF THE OPEN JOB (Seb, 2026-11-06: "needs to be more
          visible.. especially the smaller lower sub menus... needs color,
          boldness.. something so that users dont search for it"). A strip in
          the look's own colour under the four jobs, named for the job it
          opens, with each page a bold button: the page you are on solid, the
          others white with a coloured icon. They wrap; nothing scrolls. */}
      {active.items.length > 1 && (
        <div role="tablist" aria-label={active.label} className="flex flex-wrap items-center gap-2 px-3 py-2.5"
          style={{ background: 'rgb(var(--brand-rgb) / 0.10)', borderTop: '1px solid rgb(var(--brand-rgb) / 0.25)' }}>
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold uppercase pl-1 pr-1.5" style={{ color: 'var(--accent-text, var(--accent))', letterSpacing: '0.08em' }}>
            {active.label} <ChevronRight size={13} aria-hidden="true" />
          </span>
          {active.items.map((it) => {
            const on = it.tabs.includes(tab)
            const n = countOf(it)
            const Icon = it.icon
            return (
              <button key={it.label} type="button" role="tab" aria-selected={on}
                onClick={() => go(firstOf(it))}
                className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[14px] font-bold whitespace-nowrap transition hover:brightness-[1.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                style={on
                  ? { background: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)', boxShadow: '0 2px 10px rgb(var(--brand-rgb) / 0.35)', outlineColor: 'var(--accent)' }
                  : { background: 'var(--surface)', color: 'var(--text)', border: '1px solid rgb(var(--brand-rgb) / 0.30)', outlineColor: 'var(--accent)' }}>
                <Icon size={16} style={on ? undefined : { color: 'var(--accent-text, var(--accent))' }} />
                {it.label}
                {locked?.(firstOf(it)) && <Lock size={12} aria-label="Pro" style={on ? undefined : { color: 'var(--text-3)' }} />}
                {n > 0 && (it.count === 'unread' ? <UnreadDot n={n} /> : it.count === 'due' ? <UnreadDot n={n} what="due" /> : it.count === 'invites' ? <UnreadDot n={n} what="invites" /> : it.count === 'edits' ? <UnreadDot n={n} what="edits" />
                  : <span className="text-[11px] font-bold rounded-full px-1.5 min-w-[20px] text-center" style={on ? { background: '#fff', color: 'var(--accent)' } : { background: 'var(--accent)', color: '#fff' }}>{n}</span>)}
              </button>
            )
          })}
        </div>
      )}
    </nav>
  )
}

// EVERY PAGE AS A CARD (Seb, 2026-12-19: "we also need to change the way the
// menu and submenu is laid out.. hard to follow.. let's have all pages show in
// colorful cards easy to see and easy to pick with proper titles stating what
// they are"). No more six job buttons with a second row of pages under the
// open one: every page is a card, in its job's colour, with its title and one
// line saying what it is, grouped under its job. The page you are on is the
// solid card. The jobs sit three side by side where the page's own width
// holds them with each line on one row (the app's sidebar takes a share of the
// screen, so the width decides, not the screen), two or one when narrower. Pressing a card opens its page
// and brings that page's title into view when it sits low on the screen.
// "Hide pages" folds it to one row of the six jobs, remembered on this browser
// only; the jobs keep their red numbers and the tour's names there. A phone
// starts folded until its member chooses, as every page would sit under a
// screen and a half of cards.
const FOLD_KEY = 'mvp.trybe.menuFolded'
/** Where the page under the menu starts (TrybeOutreach's header above each page). */
export const PAGE_TOP_ID = 'trybe-page'

function CardMenu({ groups, tab, go, countOf, firstOf, locked }: { groups: Group[]; tab: Tab; go: (t: Tab) => void; countOf: (it: Item) => number; firstOf: (it: Item) => Tab; locked?: (t: Tab) => boolean }) {
  const [folded, setFolded] = useState(false)
  useEffect(() => {
    let saved: string | null = null
    try { saved = localStorage.getItem(FOLD_KEY) } catch {}
    setFolded(saved != null ? saved === '1' : typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 639px)').matches)
  }, [])
  const fold = (v: boolean) => { setFolded(v); try { localStorage.setItem(FOLD_KEY, v ? '1' : '0') } catch {} }
  // Open the page, then bring its title up when it sits in the lower part of the screen.
  const open = (t: Tab) => {
    go(t)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.getElementById(PAGE_TOP_ID)
      if (!el) return
      const top = el.getBoundingClientRect().top
      if (top > window.innerHeight * 0.4 || top < 0) {
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
      }
    }))
  }
  const badge = (it: Item, n: number, on: boolean, color: string) => n <= 0 ? null
    : it.count === 'unread' ? <UnreadDot n={n} /> : it.count === 'due' ? <UnreadDot n={n} what="due" /> : it.count === 'invites' ? <UnreadDot n={n} what="invites" /> : it.count === 'edits' ? <UnreadDot n={n} what="edits" />
    : <span className="text-[11px] font-bold tabular-nums rounded-full px-1.5 min-w-[20px] text-center" style={on ? { background: '#fff', color } : { background: color, color: '#fff' }}>{n}</span>
  // Red numbers (replies, deadlines, invites, sets) add up on a job; the queue's own count does not.
  const redOf = (g: Group) => g.items.reduce((n, it) => n + (it.count && it.count !== 'queue' ? countOf(it) : 0), 0)
  const headColor = (c: string) => `color-mix(in srgb, ${c} 78%, var(--text))`

  if (folded) {
    return (
      <nav aria-label="TRYBE" className="rounded-2xl p-2 flex flex-wrap items-center gap-1.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        {groups.map((g) => {
          const c = g.color ?? 'var(--accent)'
          const here = g.items.some((it) => it.tabs.includes(tab))
          const red = redOf(g)
          const Icon = g.icon
          return (
            <button key={g.id} type="button" data-tour={`nav-${g.id}`} aria-current={here ? 'true' : undefined} onClick={() => fold(false)}
              title={`Show every ${g.label} page`}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-bold transition hover:brightness-[1.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              style={here ? { background: c, color: '#fff', border: `1px solid ${c}`, outlineColor: c } : { background: `${c}14`, color: headColor(c), border: `1px solid ${c}40`, outlineColor: c }}>
              <Icon size={14} /> {g.label}{red > 0 && <UnreadDot n={red} />}
            </button>
          )
        })}
        <button type="button" onClick={() => fold(false)}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2"
          style={{ background: 'var(--surface-2)', color: 'var(--text)', outlineColor: 'var(--accent)' }}>
          <LayoutGrid size={14} /> Show all pages
        </button>
      </nav>
    )
  }

  return (
    <nav aria-label="TRYBE" className="rounded-2xl" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
      <div className="flex items-center justify-between gap-2 px-3.5 pt-3">
        <p className="text-[12.5px] font-semibold" style={{ color: 'var(--text-3)' }}>Every TRYBE page. Press a card to open it.</p>
        <button type="button" onClick={() => fold(true)}
          className="shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold focus-visible:outline focus-visible:outline-2"
          style={{ background: 'var(--surface-2)', color: 'var(--text-2)', outlineColor: 'var(--accent)' }}>
          <ChevronUp size={14} /> Hide pages
        </button>
      </div>
      <div className="grid gap-x-3 gap-y-4 p-3.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, max(14rem, calc((100% - 1.5rem) / 3))), 1fr))' }}>
        {groups.map((g) => {
          const c = g.color ?? 'var(--accent)'
          const Icon = g.icon
          return (
            <section key={g.id} data-tour={`nav-${g.id}`} aria-label={g.label} className="min-w-0">
              <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase mb-2 px-0.5" style={{ color: headColor(c), letterSpacing: '0.06em' }}>
                <Icon size={14} aria-hidden="true" /> {g.label}
              </h3>
              <div className="grid gap-1.5">
                {g.items.map((it) => {
                  const on = it.tabs.includes(tab)
                  const t = firstOf(it)
                  const n = countOf(it)
                  const line = PAGE_LINES[it.tabs[0]]
                  const PageIcon = it.icon
                  return (
                    <button key={it.label} type="button" aria-current={on ? 'page' : undefined} onClick={() => open(t)}
                      className="w-full h-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition motion-safe:hover:-translate-y-px hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                      style={on
                        ? { background: c, color: '#fff', border: `1px solid ${c}`, boxShadow: `0 4px 14px ${c}55`, outlineColor: c }
                        : { background: `${c}12`, color: 'var(--text)', border: `1px solid ${c}38`, outlineColor: c }}>
                      <span className="shrink-0 grid place-items-center w-7 h-7 rounded-lg" style={on ? { background: 'rgba(255,255,255,0.22)', color: '#fff' } : { background: c, color: '#fff' }}>
                        <PageIcon size={15} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-bold leading-tight">
                          {it.label}
                          {locked?.(t) && <Lock size={12} aria-label="Pro" style={on ? undefined : { color: 'var(--text-3)' }} />}
                          {badge(it, n, on, c)}
                        </span>
                        {line && <span className="block text-[11.5px] leading-snug mt-0.5" style={{ color: on ? 'rgba(255,255,255,0.9)' : 'var(--text-3)' }}>{line}</span>}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </nav>
  )
}

/** Unread replies, or sample videos due soon: the sidebar's red pill, so they read as one number. */
function UnreadDot({ n, what = 'unread' }: { n: number; what?: 'unread' | 'due' | 'edits' | 'invites' }) {
  return (
    <span className="text-[11px] tabular-nums min-w-[18px] h-[18px] px-1.5 rounded-full font-bold inline-flex shrink-0 items-center justify-center text-white"
      style={{ backgroundColor: '#ff3b30' }} aria-label={what === 'invites' ? `${n} brand${n === 1 ? '' : 's'} invited you` : what === 'due' ? `${n} sample video${n === 1 ? '' : 's'} due soon` : what === 'edits' ? `${n} set${n === 1 ? '' : 's'} from your phone waiting to be made` : `${n} unread repl${n === 1 ? 'y' : 'ies'}`}
      title={what === 'invites' ? `${n} brand${n === 1 ? '' : 's'} invited you on TRYBE` : what === 'due' ? `${n} sample video${n === 1 ? '' : 's'} due within 3 days or late` : what === 'edits' ? `${n} set${n === 1 ? '' : 's'} you filmed on your phone, waiting to be made into videos` : undefined}>
      {n > 99 ? '99+' : n}
    </span>
  )
}
