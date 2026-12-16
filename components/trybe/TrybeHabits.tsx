/**
 * THE HABITS THAT PAY ON TRYBE, BUILT INTO MVP (Seb, 2026-12-07: "make those
 * lines into sales page add on", then "Add the same section to the main sales
 * page"). What creators who earn on TRYBE describe doing every day, each
 * matched to where MVP does it and the plan that has it. One component for
 * both sales pages (/trybe-free and the homepage), so the two never say
 * different things; each page passes its own colours.
 *
 * Every claim is a feature members on that plan have today: the plan of each
 * line was checked against lib/trybe-free FREE_TABS and FREE_ACTIONS,
 * lib/trybe-plan (the Video Builder) and lib/labs-preview (Drop, open to Pro),
 * and scripts/test-trybe-habits.ts holds it there. No creator is named.
 *
 * Server Component: no state, no effects.
 */
import type React from 'react'
import { Trophy, Search, Send, Wallet, Clapperboard, ShieldCheck, CalendarClock, Share2 } from 'lucide-react'
import { FREE_DAILY_SENDS } from '@/lib/trybe-free'
import { TRYBE_PLAN_NAME, PAID_DAILY_SENDS, PAID_VIDEOS_MONTHLY, PAID_BRAND_SCRIPTS } from '@/lib/trybe-plan'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'

export type HabitPlan = 'free' | 'plus' | 'pro'

const HABITS: { icon: React.ReactNode; t: string; they: string; mvp: string; plan: HabitPlan }[] = [
  { icon: <Trophy size={20} />, plan: 'free', t: 'Start from what already wins',
    they: 'Creators who earn on TRYBE study the Top 100 and build on what works, instead of starting from a blank page.',
    mvp: 'MVP keeps the script of every Top 100 video and shows why the winners work, so your next video starts from a proven hook.' },
  { icon: <Search size={20} />, plan: 'free', t: 'Pick brands that pay',
    they: 'The hardest part is finding the brands that approve fast and put money behind your videos.',
    mvp: 'Every TRYBE brand gets a plain verdict, from Strong pick to Skip it, with what it pays and, where MVP has counted them, the Meta ads it runs.' },
  { icon: <Send size={20} />, plan: 'free', t: 'Ask, then follow up',
    they: 'Brands are buried in requests, so the creators who get in reach out to the brand directly.',
    mvp: `Write your request once in your own words. SCOUT sends it to each brand at a steady pace, up to ${FREE_DAILY_SENDS} a day free or ${PAID_DAILY_SENDS} on ${TRYBE_PLAN_NAME}, and every reply lands in one inbox.` },
  { icon: <Wallet size={20} />, plan: 'free', t: 'Know your core brands',
    they: 'A few brands pay them every month, and that is where they put their filming time.',
    mvp: 'My brands shows what each brand paid you and approved, and which ones to focus on.' },
  { icon: <Clapperboard size={20} />, plan: 'plus', t: 'Post every day, never from scratch',
    they: 'The busiest creators post a couple of videos per brand a day by reworking what already sells.',
    mvp: `The Video Builder writes the hooks, bodies and CTAs and turns one shoot into many finished videos, up to ${PAID_VIDEOS_MONTHLY} a month.` },
  { icon: <ShieldCheck size={20} />, plan: 'plus', t: 'Follow each brand’s rules',
    they: 'A line that is fine in a Meta ad can break TikTok Shop’s rules, so they write for TRYBE on its own.',
    mvp: 'Scripts follow the brand’s TRYBE brief and its latest chat, and every video is checked against the brand’s rules before it goes out.' },
  { icon: <CalendarClock size={20} />, plan: 'free', t: 'Keep up with samples',
    they: 'Samples pile up fast, and every one is a video you owe a brand.',
    mvp: 'Deadlines lists every sample video you owe, soonest first, with what is already late.' },
  { icon: <Share2 size={20} />, plan: 'pro', t: 'Post one video in more places',
    they: 'The same video earns again when it also goes out on a Facebook Page and the other platforms.',
    mvp: 'Drop sends one finished video to TikTok, an Instagram Reel, a YouTube Short, a Reel on your Facebook Page, Pinterest, your Amazon storefront and its TRYBE brand, from one Launch button.' },
]

/** WHILE VIDEO EDITING IS OFF (lib/video-editing; TRYBE MVP Plus sold at $39
 *  without the Video Builder, lib/trybe-plan): the Plus lines say what Plus does
 *  then, the brand scripts, so no page sells a Video Builder nobody can use. */
const WITHOUT_BUILDER: Readonly<Record<string, string>> = {
  'Post every day, never from scratch': `MVP writes ten scripts at a time for the product, each a different angle with its hook, lines, B-roll and call to action, up to ${PAID_BRAND_SCRIPTS} a month.`,
  'Follow each brand’s rules': 'Scripts follow the brand’s TRYBE brief, which MVP reads before it writes.',
}

/** The colours a page gives the section: plain values on /trybe-free, the
 *  site's theme variables on the homepage (so it follows light and dark). */
export interface HabitsPalette {
  /** Section background; leave out to sit on the page's own. */
  bg?: string
  text: string
  muted: string
  soft: string
  card: string
  cardShadow: string
  border: string
  borderSoft: string
  accentText: string
  accentSoft: string
  grad: string
}

const EYEBROW = 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-bold uppercase tracking-[0.14em]'
const H2 = 'text-[32px] sm:text-[46px] font-extrabold tracking-[-0.03em] leading-[1.03] mt-5'
const DISPLAY = { fontFamily: 'var(--font-jakarta), var(--font-sans), system-ui, sans-serif' } as const

export default function TrybeHabits({ showPlus, palette: P, sectionClass = 'px-5 sm:px-8 lg:px-12 py-18 sm:py-24' }: {
  /** TRYBE MVP Plus is on sale: its cards show. Off, they are left out. */
  showPlus: boolean
  palette: HabitsPalette
  sectionClass?: string
}) {
  const gradText = { background: P.grad, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' } as const
  return (
    <section id="habits" className={sectionClass} style={P.bg ? { background: P.bg, borderTop: `1px solid ${P.borderSoft}` } : undefined}>
      <div className="max-w-6xl mx-auto">
        <div className="text-center max-w-2xl mx-auto">
          <span className={EYEBROW} style={{ backgroundColor: P.accentSoft, color: P.accentText }}>What works on TRYBE</span>
          <h2 className={H2} style={{ ...DISPLAY, color: P.text }}>The habits that pay on TRYBE, <span style={gradText}>built into MVP</span></h2>
          <p className="mt-4 text-[17px] leading-relaxed" style={{ color: P.muted }}>Creators who earn well on TRYBE do the same few things every day. MVP does the slow part of each one for you.</p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-11">
          {HABITS.filter(h => showPlus || h.plan !== 'plus').map(h => (
            <div key={h.t} className="rounded-3xl p-6 flex flex-col gap-3" style={{ background: P.card, boxShadow: P.cardShadow }}>
              <div className="flex items-center justify-between gap-2">
                <div className="w-11 h-11 rounded-2xl grid place-items-center" style={h.plan === 'free' ? { background: P.accentSoft, color: P.accentText } : { background: P.grad, color: '#fff' }}>{h.icon}</div>
                <span className="text-[11px] font-bold uppercase tracking-[0.1em] px-2.5 py-1 rounded-full" style={h.plan === 'free' ? { backgroundColor: P.accentSoft, color: P.accentText } : { border: `1px solid ${P.border}`, color: P.soft }}>
                  {h.plan === 'free' ? 'Free' : h.plan === 'plus' ? TRYBE_PLAN_NAME : 'Pro'}
                </span>
              </div>
              <h3 className="text-[18px] font-extrabold tracking-tight" style={{ ...DISPLAY, color: P.text }}>{h.t}</h3>
              <p className="text-[14.5px] leading-relaxed" style={{ color: P.soft }}>{h.they}</p>
              <p className="text-[14.5px] leading-relaxed mt-auto pt-3" style={{ color: P.text, borderTop: `1px solid ${P.borderSoft}` }}><b style={{ color: P.accentText }}>In MVP: </b>{VIDEO_EDITING_OFF ? (WITHOUT_BUILDER[h.t] ?? h.mvp) : h.mvp}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
