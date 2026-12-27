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

import { Mail, Package, Smartphone, Film, LayoutDashboard, Search, Users, Rocket, ScanSearch, ShoppingBag, Send, Inbox, Clapperboard, UploadCloud, CalendarDays, CalendarClock, ScrollText, Lightbulb, BarChart3, ListChecks, Bell, Megaphone, ChevronRight, MessageCircle, Check, Star, Trophy, Lock, Wand2, Radar, MessageSquareText, Handshake, type LucideIcon } from 'lucide-react'
import type { Tab } from '@/components/labs/TrybeOutreach'

type Item = { label: string; icon: LucideIcon; tabs: Tab[]; count?: 'queue' | 'unread' | 'due' | 'edits' | 'invites' | 'samples'; /** Shown only while the Video Builder is not open to this account, which writes the scripts itself. */ noStudio?: boolean }
type Group = { id: string; label: string; icon: LucideIcon; hint: string; /** The job's colour on the card menu (dark enough for white words on it). */ color?: string; items: Item[] }
const GROUPS: Group[] = [
  { id: 'home', label: 'Home', icon: LayoutDashboard, hint: 'What needs you today', items: [{ label: 'Home', icon: LayoutDashboard, tabs: ['home'] }, { label: 'Invites', icon: Mail, tabs: ['invites'], count: 'invites' }, { label: 'Deadlines', icon: CalendarClock, tabs: ['deadlines'], count: 'due' }, { label: 'Samples', icon: Package, tabs: ['samples'], count: 'samples' }] },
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
    // SAMPLES (Seb, 2026-12-27): tick what came in the mail; the orange number is samples on the way.
    { label: 'Samples', icon: Package, tabs: ['samples'], count: 'samples' },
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
  samples: 'Tick what came in the mail, then what next',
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
  brands: 'Your sales, commission and pay from each brand',
  adwatch: 'Whether the ads running your videos pay you',
  attribution: 'How each brand counts your sales',
  retainers: 'Retainers brands agreed with you',
}

/** The colour of the job a page sits in on the card menu, for the header above it. */
export function pageColorV3(tab: Tab): string | null {
  return GROUPS_V3.find((g) => g.items.some((it) => it.tabs.includes(tab)))?.color ?? null
}

/** The job a page sits in on the new menu, named on a small line above its header. */
export function pageJobV3(tab: Tab): string | null {
  return GROUPS_V3.find((g) => g.items.some((it) => it.tabs.includes(tab)))?.label ?? null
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

export interface NavOpen { layout?: boolean; topBoard?: boolean; adWatch?: boolean; amazonMatch?: boolean; attribution?: boolean; studio?: boolean; editingOff?: boolean }

/** The menu's groups with only the pages this account has. The TRYBE-only
 *  frame's page search (components/layout/TrybeFrame) lists the same pages. */
export function navGroups({ layout = false, topBoard = false, adWatch = false, amazonMatch = false, attribution = false, studio = false, editingOff = false }: NavOpen): Group[] {
  return (layout ? GROUPS_V3 : GROUPS).map((g) => ({ ...g, items: g.items.filter((it) => (topBoard || !it.tabs.includes('top100')) && (adWatch || !it.tabs.includes('adwatch')) && (amazonMatch || !it.tabs.includes('amazonMatch')) && (attribution || (!it.tabs.includes('attribution') && !it.tabs.includes('retainers'))) && (studio && !editingOff ? !it.noStudio : !it.tabs.includes('studio') && !it.tabs.includes('edits') && (studio || !it.tabs.includes('edited')))) }))
}

/** `locked`: a tab not on this plan (TRYBE MVP Free), drawn with a lock. */
export default function TrybeNav({ tab, queue, unread, due = 0, edits = 0, invites = 0, samples = 0, go, layout = false, topBoard = false, studio = false, editingOff = false, adWatch = false, attribution = false, amazonMatch = false, locked }: { tab: Tab; queue: number; unread: number; /** Sample videos due within 3 days or a little late (lib/trybe-sample-deadlines). */ due?: number; /** Sets the phone sent that wait to be made (lib/current-edits). */ edits?: number; /** Brands that invited the creator on TRYBE (lib/trybe-invites). */ invites?: number; /** Samples on the way, to tick when they come (TRYBE > Samples). */ samples?: number; go: (t: Tab) => void; layout?: boolean; topBoard?: boolean; studio?: boolean; /** Video editing switched off (lib/video-editing): no Video Builder or Current edits; Edited videos stays, to watch, download and send. */ editingOff?: boolean; /** Ad Watch, where Labs opens it (labs-preview ad_watch). */ adWatch?: boolean; /** Match my Amazon, where Labs opens it (labs-preview amazon_match). */ amazonMatch?: boolean; /** Sales tracking, where Labs opens it (labs-preview attribution_check). */ attribution?: boolean; locked?: (t: Tab) => boolean }) {
  // The Top 100 board only where Labs opens it (labs-preview trybe_top_board).
  const groups = navGroups({ layout, topBoard, adWatch, amazonMatch, attribution, studio, editingOff })
  const open = groupOf(tab, layout)
  const countOf = (it: Item) => (it.count === 'queue' ? queue : it.count === 'unread' ? unread : it.count === 'due' ? due : it.count === 'invites' ? invites : it.count === 'samples' ? samples : it.count === 'edits' && studio && !editingOff ? edits : 0)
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
                {locked?.(firstOf(it)) && <Lock size={12} aria-label="Not on your plan" style={on ? undefined : { color: 'var(--text-3)' }} />}
                {n > 0 && (it.count === 'unread' ? <UnreadDot n={n} /> : it.count === 'due' ? <UnreadDot n={n} what="due" /> : it.count === 'invites' ? <UnreadDot n={n} what="invites" /> : it.count === 'edits' ? <UnreadDot n={n} what="edits" /> : it.count === 'samples' ? <WaitDot n={n} />
                  : <span className="text-[11px] font-bold rounded-full px-1.5 min-w-[20px] text-center" style={on ? { background: '#fff', color: 'var(--accent)' } : { background: 'var(--accent)', color: '#fff' }}>{n}</span>)}
              </button>
            )
          })}
        </div>
      )}
    </nav>
  )
}

// EVERY PAGE ON ONE QUIET MAP (Seb, 2026-12-19). First "hard to follow..
// let's have all pages show in colorful cards easy to see and easy to pick
// with proper titles stating what they are"; the cards that came of it were
// "extremely ugly.. other visuals are needed", and of three drawings he chose
// "A": every page at once as a plain title under its job's heading, six
// columns where the page's own width holds them (three, then two, narrower:
// the .trybe-map container rules in globals.css), colour only on each job's
// icon and on the page you are on. A page's one line (PAGE_LINES) shows when
// the pointer rests on it, and the header under the menu says what the open
// page is. Red numbers and Pro locks stay on their titles. Pressing a title
// opens its page and brings that page's title into view when it sits low on
// the screen. The tour lights each job by its name.
/** Where the page under the menu starts (TrybeOutreach's header above each page). */
export const PAGE_TOP_ID = 'trybe-page'

function CardMenu({ groups, tab, go, countOf, firstOf, locked }: { groups: Group[]; tab: Tab; go: (t: Tab) => void; countOf: (it: Item) => number; firstOf: (it: Item) => Tab; locked?: (t: Tab) => boolean }) {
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
  const tint = (c: string, p: number) => `color-mix(in srgb, ${c} ${p}%, transparent)`
  // The job's colour pulled toward the text colour, so it reads on light and dark alike.
  const ink = (c: string) => `color-mix(in srgb, ${c} 82%, var(--text))`
  const badge = (it: Item, n: number) => n <= 0 ? null
    : it.count === 'unread' ? <UnreadDot n={n} /> : it.count === 'due' ? <UnreadDot n={n} what="due" /> : it.count === 'invites' ? <UnreadDot n={n} what="invites" /> : it.count === 'edits' ? <UnreadDot n={n} what="edits" /> : it.count === 'samples' ? <WaitDot n={n} />
    : <span className="text-[11px] font-bold tabular-nums rounded-full px-1.5 min-w-[20px] text-center" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>{n}</span>

  return (
    <nav aria-label="TRYBE" className="trybe-map rounded-2xl px-4 sm:px-5 py-4" style={{ background: 'var(--surface)', border: '1px solid var(--border-2, var(--border))' }}>
      <div className="trybe-map-grid grid gap-x-3 gap-y-5">
        {groups.map((g) => {
          const c = g.color ?? 'var(--accent)'
          const Icon = g.icon
          return (
            <section key={g.id} data-tour={`nav-${g.id}`} aria-label={g.label} className="min-w-0">
              {/* THE SIX JOBS, BOLD ON A DARK BAR (Seb, 2026-12-19: "Can we have that
                  top a little bit more bolder with a darker background, more
                  contrasty background, so we can actually see the difference?").
                  Black with white words on the light look, near white with black
                  words on the dark one (.trybe-map-head in globals.css). Fixed
                  colours, never the page's own: the dashboard's dark surface is
                  see-through, and words drawn in it vanished on the light bar
                  (Seb, 2026-12-19: "in dark mode.. we need the font text to be
                  visible"). The job's colour stays on its icon. */}
              <h3 className="trybe-map-head flex items-center gap-1.5 rounded-lg px-1.5 py-1.5 mb-2 text-[13.5px] font-extrabold" title={g.label}>
                <span className="w-5 h-5 shrink-0 rounded-md grid place-items-center" style={{ background: c, color: '#fff' }}><Icon size={12} aria-hidden="true" /></span>
                <span className="truncate">{g.label}</span>
              </h3>
              <ul className="space-y-0.5">
                {g.items.map((it) => {
                  const on = it.tabs.includes(tab)
                  const t = firstOf(it)
                  const line = PAGE_LINES[it.tabs[0]]
                  return (
                    <li key={it.label}>
                      <button type="button" aria-current={on ? 'page' : undefined} onClick={() => open(t)} title={line}
                        className="w-full h-8 flex items-center gap-1.5 rounded-lg px-2 text-left text-[13.5px] leading-tight transition-colors hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2"
                        style={on ? { background: tint(c, 12), color: ink(c), fontWeight: 700, outlineColor: c } : { color: 'var(--text-2)', fontWeight: 500, outlineColor: c }}>
                        <span className="truncate">{it.label}</span>
                        {locked?.(t) && <Lock size={12} aria-label="Not on your plan" className="shrink-0" style={{ color: 'var(--text-3)' }} />}
                        {line && <span className="sr-only">: {line}</span>}
                        <span className="ml-auto shrink-0 inline-flex">{badge(it, countOf(it))}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </nav>
  )
}

/** Unread replies, or sample videos due soon: the sidebar's red pill, so they read as one number. */
/** Samples on the way: orange, not red, as nothing is late; a tick is all it asks. */
function WaitDot({ n }: { n: number }) {
  return (
    <span className="text-[11px] tabular-nums min-w-[18px] h-[18px] px-1.5 rounded-full font-bold inline-flex shrink-0 items-center justify-center text-white"
      style={{ backgroundColor: '#EA580C' }} aria-label={`${n} sample${n === 1 ? '' : 's'} on the way`} title={`${n} sample${n === 1 ? '' : 's'} on the way: tick ${n === 1 ? 'it' : 'them'} when ${n === 1 ? 'it comes' : 'they come'}`}>
      {n > 99 ? '99+' : n}
    </span>
  )
}

function UnreadDot({ n, what = 'unread' }: { n: number; what?: 'unread' | 'due' | 'edits' | 'invites' }) {
  return (
    <span className="text-[11px] tabular-nums min-w-[18px] h-[18px] px-1.5 rounded-full font-bold inline-flex shrink-0 items-center justify-center text-white"
      style={{ backgroundColor: '#ff3b30' }} aria-label={what === 'invites' ? `${n} brand${n === 1 ? '' : 's'} invited you` : what === 'due' ? `${n} sample video${n === 1 ? '' : 's'} due soon` : what === 'edits' ? `${n} set${n === 1 ? '' : 's'} from your phone waiting to be made` : `${n} unread repl${n === 1 ? 'y' : 'ies'}`}
      title={what === 'invites' ? `${n} brand${n === 1 ? '' : 's'} invited you on TRYBE` : what === 'due' ? `${n} sample video${n === 1 ? '' : 's'} due within 3 days or late` : what === 'edits' ? `${n} set${n === 1 ? '' : 's'} you filmed on your phone, waiting to be made into videos` : undefined}>
      {n > 99 ? '99+' : n}
    </span>
  )
}
