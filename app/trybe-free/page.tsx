/**
 * /trybe-free: public landing page for the free TRYBE feature on MVP Affiliate
 * (mvpaffiliate.io/trybe-free).
 *
 * The acquisition door for the TRYBE crowd: a creator with no plan and no card
 * can use MVP Affiliate's TRYBE feature for free (lib/trybe-free), and this page
 * sells that first, with the no-card sign-up (/signup?for=trybe). While TRYBE
 * MVP is on sale (lib/trybe-plan, TRYBE_PLAN_LIVE, or the team's
 * ?preview=mvp), it sells that too (Seb, 2026-11-30: "rework the sales page"):
 * the tour in the hero, the Video Builder in four steps, the three plans side
 * by side, and the questions people ask before paying.
 *
 * IMPORTANT framing (Seb, 2026-11-23): the free thing is MVP Affiliate's TRYBE
 * FEATURE, not the TRYBE marketplace (which MVP does not own). So every headline
 * ties "free" to MVP, never to TRYBE itself. TRYBE is a separate service the
 * creator brings their own account to, through the free SCOUT Chrome extension.
 *
 * Caps and prices are READ from lib/trybe-free and lib/trybe-plan, never typed, so the page can never drift from what the server enforces.
 *
 * Look: the warm-cream / single-teal Creator-Lens system shared with /features
 * and the homepage. Server Component. Public (whitelisted in middleware.ts).
 */
import type { Metadata } from 'next'
import { TRYBE_FREE_SIGNUP, FREE_DAILY_SENDS, FREE_BRAND_SCRIPTS } from '@/lib/trybe-free'
import { TRYBE_TRIAL_HOLDS, TRYBE_TRIAL_SHORT, TRYBE_TRIAL_DAYS, TRYBE_TRIAL_CTA, TRYBE_TRIAL_CARD, TRYBE_TRIAL_THEN, TRYBE_TRIAL_UNDER_BUTTON, TRYBE_TRIAL_ONCE, TRYBE_PLAN_LIVE, TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE, TRYBE_PLAN_INCLUDES, PAID_VIDEOS_MONTHLY, PAID_BRAND_SCRIPTS, PAID_REPLIES_MONTHLY, PAID_DAILY_SENDS } from '@/lib/trybe-plan'
import TrybePlanButton from '@/components/trybe/TrybePlanButton'
import TopStrip from '@/components/trybe/TopStrip'
import { readTopStrip } from '@/lib/trybe-strip-server'
import { stripDay } from '@/lib/trybe-strip'
import NextImage from 'next/image'
import {
  Search, Trophy, Send, Video, Inbox, Clapperboard, Wallet,
  ArrowRight, Check, Handshake, ShieldCheck, Sparkles,
  FileText, PenLine, Scissors, Layers, Play, ChevronDown,
  CalendarClock, Share2,
} from 'lucide-react'

export const revalidate = 600 // the ?preview=mvp view renders per request

export const metadata: Metadata = {
  title: 'TRYBE on MVP Affiliate: start free, let MVP make the videos',
  description:
    "MVP Affiliate's TRYBE feature is free for every creator: find the brands that pay, message them in your own words, and track every dollar, with no credit card. TRYBE MVP Plus adds the Video Builder, with 3 days free on the monthly plan.",
}

// ── Warm cream palette with a single teal accent. Shared with /features. ──
const C = {
  bg: '#FBF7F2', band: '#F6EDE4', card: '#FFFFFF',
  text: '#1C1917', muted: '#57534E', soft: '#78716C', faint: '#A8A29E',
  border: 'rgba(28,25,23,0.10)', borderSoft: 'rgba(28,25,23,0.07)',
  accent: '#008080', accentText: '#0C6E6B', accentSoft: 'rgba(0,128,128,0.10)',
  grad: 'linear-gradient(135deg, #2DD4BF 0%, #008080 100%)',
  cardShadow: '0 1px 3px rgba(28,25,23,0.04), 0 16px 38px -16px rgba(28,25,23,0.20)',
  glow: '0 10px 28px rgba(0,128,128,0.34)',
  ok: '#16A34A',
} as const
const DISPLAY = { fontFamily: 'var(--font-jakarta), var(--font-sans), system-ui, sans-serif' } as const
/** The tour, wide and upright, each with its poster (public/videos): TOUR is
 *  TRYBE MVP Free alone, `${TOUR}-full` is TRYBE MVP Free then TRYBE MVP Plus. */
const TOUR = '/videos/trybe-free-tour'

function Nav() {
  return (
    <nav className="sticky top-0 z-20 backdrop-blur-md px-5 sm:px-8 lg:px-12 py-4 flex items-center justify-between"
      style={{ backgroundColor: 'rgba(251,247,242,0.82)', borderBottom: `1px solid ${C.borderSoft}` }}>
      <a href="/" className="flex items-center gap-2.5">
        <NextImage src="/png/mvp-affiliate-trial.png" alt="MVP Affiliate" width={32} height={32} className="w-8 h-8 rounded-lg" />
        <span className="text-[17px] font-extrabold tracking-tight" style={{ ...DISPLAY, color: C.text }}>MVP Affiliate</span>
      </a>
      <div className="hidden lg:flex items-center gap-3 absolute left-1/2 -translate-x-1/2">
        {[{ label: 'Features', href: '/features' }, { label: 'Pricing', href: '/pricing' }, { label: 'Affiliates', href: '/affiliates' }].map(a => (
          <a key={a.href} href={a.href} className="px-3 py-2 rounded-lg text-[15px] font-medium transition-colors hover:opacity-70" style={{ color: C.muted }}>{a.label}</a>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <a href="/login" className="hidden sm:inline px-3 py-2 text-[15px] font-medium transition-colors hover:opacity-70" style={{ color: C.muted }}>Sign in</a>
        <a href={TRYBE_FREE_SIGNUP} className="px-5 py-2.5 rounded-full text-[15px] font-bold text-white transition-transform hover:-translate-y-px whitespace-nowrap" style={{ backgroundColor: C.accent, boxShadow: C.glow }}>Start free on MVP</a>
      </div>
    </nav>
  )
}

const CHIPS = [
  { icon: <Search size={16} />, t: 'Find brands that pay' },
  { icon: <Send size={16} />, t: `Ask ${FREE_DAILY_SENDS} brands a day` },
  { icon: <Trophy size={16} />, t: 'Top 100 winning hooks' },
  { icon: <Video size={16} />, t: 'Attach your intro video' },
]

const BENEFITS: { icon: React.ReactNode; title: string; desc: string }[] = [
  { icon: <Search size={20} />, title: 'See which brands actually pay', desc: 'Browse every TRYBE brand ranked by real payouts, how few creators are already on it, and what people actually earn, so you spend time on the deals worth chasing. Add your channel later and MVP tailors the picks to you.' },
  { icon: <Trophy size={20} />, title: "See what's winning right now", desc: 'The Top 100 board shows the top-performing videos and the exact hooks behind them, so you know how to open yours before you hit record.' },
  { icon: <Send size={20} />, title: `Ask ${FREE_DAILY_SENDS} brands a day, in your words`, desc: `Write your outreach message once and SCOUT sends it for you, up to ${FREE_DAILY_SENDS} brands a day. It is your words, not a generic AI blast.` },
  { icon: <Video size={20} />, title: 'Put your face on every pitch', desc: 'MVP can attach your introduction video to each outgoing request, so a brand meets you before it even replies. It is the fastest way to stand out in a crowded inbox.' },
  { icon: <Inbox size={20} />, title: 'Never miss a yes', desc: 'Every brand conversation sits in one inbox inside MVP, so a reply never gets buried and a deal never slips because you missed the message.' },
  { icon: <Clapperboard size={20} />, title: 'Film what is waiting', desc: `Track your samples, upload your finished video straight to TRYBE from MVP, and get ${FREE_BRAND_SCRIPTS} AI brand scripts a month to shape what you shoot.` },
  { icon: <Wallet size={20} />, title: 'Know who pays you', desc: 'See your earnings by brand, which submissions were approved, and whether a bonus challenge is still in reach, all in one place.' },
]

const STEPS = [
  { n: '01', t: 'Sign up free', d: 'Create your MVP account with no plan and no card, then connect your own TRYBE account through SCOUT, MVP\u2019s free extension for Google Chrome on a computer.' },
  { n: '02', t: 'Find and ask', d: `Pick the brands that pay and send your request in your own words, with your intro video attached, up to ${FREE_DAILY_SENDS} a day.` },
  { n: '03', t: 'Film and get paid', d: 'Upload your finished videos to TRYBE from MVP, keep every conversation in one inbox, and track your approvals and earnings.' },
]

/** THE VIDEO BUILDER, step by step (TRYBE MVP Plus). Each step is what the
 *  Video Builder really does (components/labs/TrybeStudio). */
const BUILDER = [
  { icon: <FileText size={20} />, t: 'The brand’s rules, read', d: 'Pick a brand and a product. MVP reads its brief, its rules and its messages to you, so every video follows them.' },
  { icon: <PenLine size={20} />, t: 'Your scripts, written', d: 'Hooks, bodies and calls to action written from that brief, ready to film.' },
  { icon: <Scissors size={20} />, t: 'One take, every part cut', d: 'Record them all in one go. MVP finds each hook, body and call to action and cuts each one out for you.' },
  { icon: <Layers size={20} />, t: 'Every mix, checked and sent', d: 'Every hook with every body and ending, with captions, B-roll that matches what you say, and music. Each one is checked against the brand’s rules, then sent to the brand in one press.' },
]

/** THE HABITS THAT PAY ON TRYBE, BUILT IN (Seb, 2026-12-07: "make those
 *  lines into sales page add on"). What creators who earn on TRYBE describe
 *  doing every day, each matched to where MVP does it and the plan that has
 *  it. Every claim is a feature members on that plan have today: the plan of
 *  each line was checked against lib/trybe-free FREE_TABS and FREE_ACTIONS,
 *  lib/trybe-plan (the Video Builder) and lib/labs-preview (Drop, open to Pro).
 *  No creator is named. */
type HabitPlan = 'free' | 'plus' | 'pro'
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

const PRO_ADDS = [
  'A different message written for each brand, in your voice',
  '20 best-fit brands found and written for you every day',
  'Batches, the planner, Star brands and Match my TikTok',
  'The rest of MVP: Review Editor, your blog, YouTube, Shorts, Deal Radar and more',
]

const FREE_LIST = ['Find brands sorted by payouts and competition', 'Top 100 board of winning videos and hooks', `Send ${FREE_DAILY_SENDS} requests a day in your own words`, 'Attach your intro video to every request', 'Every conversation in one inbox', 'Upload to TRYBE, track samples and earnings', `${FREE_BRAND_SCRIPTS} AI brand scripts a month`]

const EYEBROW = 'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-bold uppercase tracking-[0.14em]'
const H2 = 'text-[32px] sm:text-[46px] font-extrabold tracking-[-0.03em] leading-[1.03] mt-5'
const gradText = { background: C.grad, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' } as const

/** TRYBE MVP Free and, while it is on sale (or in the team's ?preview=mvp),
 *  TRYBE MVP Plus (lib/trybe-plan). Everything said about either is read from
 *  lib/trybe-free and lib/trybe-plan. */
export default async function TrybeFreePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const showPlan = TRYBE_PLAN_LIVE || sp.preview === 'mvp'
  // THE TOP 100 STRIP (lib/trybe-strip): numbers only, never a name.
  const strip = await readTopStrip()
  // THE TOUR: TRYBE MVP Free alone, or with TRYBE MVP Plus after it where the plan shows.
  const tour = showPlan ? `${TOUR}-full` : TOUR
  const FAQ: Array<{ q: string; a: string }> = [
    { q: 'Is TRYBE part of MVP?', a: 'No. TRYBE is its own marketplace for brand deals. MVP works with your own TRYBE account through the free SCOUT Chrome extension, and adds everything on this page on top.' },
    // SAID BEFORE THEY PAY (Seb, 2026-12-01: "because scout cannot be run on
    // chrome for phone im not sure how viable trybe is with mvp on mobile").
    { q: 'Does it work on my phone?', a: `Partly. MVP reaches your TRYBE through SCOUT, a free extension for Google Chrome on a computer, and phones cannot add browser extensions. So finding brands, sending requests, replies and uploads to TRYBE happen on your computer. On your phone, MVP shows what is waiting, the Top 100 and the winning templates, and with ${TRYBE_PLAN_NAME} the scripts to film and takes your recordings for the Video Builder.` },
    { q: 'What is free?', a: `Finding and scoring brands, the Top 100, ${FREE_DAILY_SENDS} requests a day in your own words, your inbox, uploads, samples and earnings, and ${FREE_BRAND_SCRIPTS} brand scripts a month. No card, and it stays free.` },
    ...(showPlan ? [
      { q: `What does ${TRYBE_PLAN_NAME} add?`, a: `${TRYBE_PLAN_INCLUDES.join('. ')}.` },
      // THE 3-DAY TRIAL WITH CARD (Seb, 2026-12-03; lib/trybe-plan TRYBE_TRIAL).
      { q: `Is there a free trial of ${TRYBE_PLAN_NAME}?`, a: `Yes, on the monthly plan: ${TRYBE_TRIAL_DAYS} days free. ${TRYBE_TRIAL_UNDER_BUTTON} ${TRYBE_TRIAL_HOLDS} The yearly plan, $${TRYBE_PLAN_PRICE.year} a year, has no free trial and is charged when you join.` },
      { q: 'Why does the free trial need my card?', a: `So your plan carries on without a gap if you keep it. ${TRYBE_TRIAL_CARD} Cancel any time before then on your Billing page in MVP and you are never charged. ${TRYBE_TRIAL_ONCE}` },
      { q: `I am on Pro. Do I need ${TRYBE_PLAN_NAME}?`, a: `No. Pro already includes everything in ${TRYBE_PLAN_NAME}, with more.` },
      { q: `Can I move from ${TRYBE_PLAN_NAME} to Pro later?`, a: `Yes. Pro replaces ${TRYBE_PLAN_NAME} on the same subscription and charges only the difference.` },
    ] : []),
  ]
  return (
    <div style={{ backgroundColor: C.bg, color: C.text }} className="min-h-screen antialiased font-[family-name:var(--font-sans)]">
      <Nav />

      {/* Hero: what it is on the left, the tour beside it. */}
      <header className="px-5 sm:px-8 lg:px-12 pt-12 sm:pt-20 pb-14 sm:pb-20">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-[1.02fr_1fr] gap-10 lg:gap-14 items-center">
          <div className="text-center lg:text-left">
            <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[12.5px] font-extrabold uppercase tracking-[0.14em] text-white" style={{ background: C.grad, boxShadow: C.glow }}>
              <span className="w-2 h-2 rounded-full bg-white" /> TRYBE on MVP · Free to start
            </span>
            <h1 className="text-[40px] sm:text-[58px] lg:text-[64px] font-extrabold tracking-[-0.035em] leading-[1.02] mt-6" style={{ ...DISPLAY, color: C.text }}>
              Win more brand deals on TRYBE.{' '}
              <span style={gradText}>{showPlan ? 'Start free. Let MVP make the videos.' : 'Free, only on MVP.'}</span>
            </h1>
            <p className="mt-6 text-[18px] sm:text-[20px] leading-relaxed max-w-xl mx-auto lg:mx-0" style={{ color: C.muted }}>
              <b style={{ color: C.text }}>MVP Affiliate&apos;s TRYBE feature</b> scores every brand, sends your requests in your own words and keeps every reply in one inbox, free.
              {showPlan ? <> When you want MVP to make the videos too, try <b style={{ color: C.text }}>{TRYBE_PLAN_NAME}</b> free for {TRYBE_TRIAL_DAYS} days, then ${TRYBE_PLAN_PRICE.month} a month.</> : ' No credit card.'}
            </p>
            <div className="flex flex-wrap gap-3 justify-center lg:justify-start mt-8">
              <a href={TRYBE_FREE_SIGNUP} className="inline-flex items-center gap-2 rounded-full px-7 py-4 text-[17px] font-bold text-white transition-transform hover:-translate-y-px" style={{ backgroundColor: C.accent, boxShadow: C.glow }}>Start free on MVP <ArrowRight size={18} /></a>
              {showPlan
                ? <a href="#plans" className="inline-flex items-center gap-2 rounded-full px-7 py-4 text-[17px] font-bold transition-transform hover:-translate-y-px" style={{ backgroundColor: C.card, border: `1px solid ${C.border}`, color: C.text }}>{TRYBE_TRIAL_CTA}</a>
                : <a href="#whats-free" className="inline-flex items-center gap-2 rounded-full px-7 py-4 text-[17px] font-bold transition-transform hover:-translate-y-px" style={{ backgroundColor: C.card, border: `1px solid ${C.border}`, color: C.text }}>See what is included</a>}
            </div>
            <p className="mt-5 text-[14px] inline-flex items-center gap-1.5" style={{ color: C.faint }}><ShieldCheck size={14} /> No card for TRYBE MVP Free.{showPlan ? ` ${TRYBE_PLAN_NAME}: ${TRYBE_TRIAL_THEN}, cancel any time.` : ' Move up to Pro whenever you want.'}</p>
            <div className="flex flex-wrap gap-2 justify-center lg:justify-start mt-7">
              {CHIPS.map(c => (
                <span key={c.t} className="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[13.5px] font-bold" style={{ background: C.card, border: '1px solid rgba(0,128,128,0.22)', color: C.text }}>
                  <span style={{ color: C.accentText }}>{c.icon}</span>{c.t}
                </span>
              ))}
            </div>
          </div>
          {/* THE TOUR, IN THE HERO (Seb, 2026-11-30: "add the video to the trybe
              sales page"; "I want both videos in the same video"): animated, in
              Seb's own voice, captions in the picture, made-up brands and
              numbers said as such. TRYBE MVP Free first, then TRYBE MVP Plus; the whole
              of it only where the plan shows (on sale, or the team's preview),
              since it names the plan's price; everywhere else TRYBE MVP Free alone.
              Wide on larger screens, upright on phones; nothing loads until played. */}
          <figure aria-label="A tour of TRYBE on MVP" className="m-0">
            <div className="mx-auto max-w-[340px] sm:max-w-none rounded-[28px] overflow-hidden" style={{ boxShadow: '0 2px 6px rgba(28,25,23,0.06), 0 30px 60px -24px rgba(0,80,80,0.35)', border: `1px solid ${C.border}`, background: C.card }}>
              <video key={`${tour}-wide`} className="hidden sm:block w-full h-auto" controls playsInline preload="none" poster={`${tour}-wide.jpg`} width={1920} height={1080} aria-label="A tour of TRYBE on MVP">
                <source src={`${tour}-wide.mp4`} type="video/mp4" />
              </video>
              <video key={`${tour}-tall`} className="sm:hidden w-full h-auto" controls playsInline preload="none" poster={`${tour}-tall.jpg`} width={1080} height={1920} aria-label="A tour of TRYBE on MVP">
                <source src={`${tour}-tall.mp4`} type="video/mp4" />
              </video>
            </div>
            <figcaption className="mt-3 text-center text-[13.5px] inline-flex w-full items-center justify-center gap-1.5" style={{ color: C.soft }}>
              <Play size={13} style={{ color: C.accentText }} /> {showPlan ? 'Two minute tour' : 'One minute tour'}, sound on.{showPlan ? ` TRYBE MVP Free, then ${TRYBE_PLAN_NAME}.` : ''}
            </figcaption>
          </figure>
        </div>
      </header>

      <TopStrip items={strip.items} day={stripDay(strip.date)} />

      {/* What you get, free */}
      <section id="whats-free" className="px-5 sm:px-8 lg:px-12 py-18 sm:py-24" style={{ backgroundColor: C.band, borderTop: `1px solid ${C.borderSoft}`, borderBottom: `1px solid ${C.borderSoft}` }}>
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto">
            <span className={EYEBROW} style={{ backgroundColor: C.accentSoft, color: C.accentText }}>TRYBE MVP Free</span>
            <h2 className={H2} style={{ ...DISPLAY, color: C.text }}>The whole brand-deal workflow, for free</h2>
            <p className="mt-4 text-[17px] leading-relaxed" style={{ color: C.muted }}>Finding good brands and keeping up with the inbox is the hard part. MVP does the heavy lifting on TRYBE, and this part costs nothing.</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-11">
            {BENEFITS.map(b => (
              <div key={b.title} className="rounded-3xl p-7 flex flex-col gap-3" style={{ background: C.card, boxShadow: C.cardShadow }}>
                <div className="w-12 h-12 rounded-2xl grid place-items-center" style={{ background: C.accentSoft, color: C.accentText }}>{b.icon}</div>
                <h3 className="text-[19px] font-extrabold tracking-tight" style={{ ...DISPLAY, color: C.text }}>{b.title}</h3>
                <p className="text-[15px] leading-relaxed" style={{ color: C.soft }}>{b.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* TRYBE MVP Plus: MVP makes the videos too. */}
      {showPlan && (
        <section id="video-builder" className="px-5 sm:px-8 lg:px-12 py-18 sm:py-24" style={{ background: C.bg }}>
          <div className="max-w-6xl mx-auto">
            <div className="text-center max-w-2xl mx-auto">
              <span className={`${EYEBROW} text-white`} style={{ background: C.grad }}>{TRYBE_PLAN_NAME}</span>
              <h2 className={H2} style={{ ...DISPLAY, color: C.text }}>When you want MVP to <span style={gradText}>make the videos too</span></h2>
              <p className="mt-4 text-[17px] leading-relaxed" style={{ color: C.muted }}>Everything in TRYBE MVP Free, plus the Video Builder: from the brand&apos;s brief to finished videos in the brand&apos;s inbox.</p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-11">
              {BUILDER.map((s, i) => (
                <div key={s.t} className="rounded-3xl p-7 flex flex-col gap-3 relative" style={{ background: C.card, boxShadow: C.cardShadow }}>
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-2xl grid place-items-center text-white" style={{ background: C.grad }}>{s.icon}</div>
                    <span className="text-[13px] font-extrabold tabular-nums" style={{ color: C.faint }}>Step {i + 1}</span>
                  </div>
                  <h3 className="text-[19px] font-extrabold tracking-tight" style={{ ...DISPLAY, color: C.text }}>{s.t}</h3>
                  <p className="text-[15px] leading-relaxed" style={{ color: C.soft }}>{s.d}</p>
                </div>
              ))}
            </div>
            <div className="mt-8 rounded-3xl p-6 sm:p-8 grid grid-cols-2 lg:grid-cols-4 gap-5" style={{ background: C.card, border: `1px solid ${C.border}` }} aria-label={`What ${TRYBE_PLAN_NAME} gives you`}>
              {[
                [PAID_VIDEOS_MONTHLY, 'finished videos a month, each with its script', 'Video Builder'],
                [PAID_BRAND_SCRIPTS, 'brand scripts a month', 'Plus, for ideas'],
                [PAID_REPLIES_MONTHLY, 'suggested replies a month', 'In your voice'],
                [PAID_DAILY_SENDS, 'requests a day', 'In your own words'],
              ].map(([n, what, tag]) => (
                <div key={String(what)} className="flex flex-col gap-1">
                  <span className="text-[11.5px] font-bold uppercase tracking-[0.12em]" style={{ color: C.accentText }}>{tag}</span>
                  <span className="text-[38px] sm:text-[44px] font-extrabold leading-none tabular-nums" style={{ ...DISPLAY, color: C.text }}>{n}</span>
                  <span className="text-[14.5px]" style={{ color: C.muted }}>{what}</span>
                </div>
              ))}
            </div>
            <div className="mt-8 flex flex-col items-center gap-2">
              <TrybePlanButton accent={C.accent} />
              <p className="text-[13px] max-w-[62ch] text-center" style={{ color: C.faint }}>{TRYBE_TRIAL_HOLDS} Cancel any time.</p>
            </div>
          </div>
        </section>
      )}

      {/* The habits that pay on TRYBE, built into MVP (HABITS). */}
      <section id="habits" className="px-5 sm:px-8 lg:px-12 py-18 sm:py-24" style={{ background: C.bg, borderTop: `1px solid ${C.borderSoft}` }}>
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto">
            <span className={EYEBROW} style={{ backgroundColor: C.accentSoft, color: C.accentText }}>What works on TRYBE</span>
            <h2 className={H2} style={{ ...DISPLAY, color: C.text }}>The habits that pay on TRYBE, <span style={gradText}>built into MVP</span></h2>
            <p className="mt-4 text-[17px] leading-relaxed" style={{ color: C.muted }}>Creators who earn well on TRYBE do the same few things every day. MVP does the slow part of each one for you.</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-11">
            {HABITS.filter(h => showPlan || h.plan !== 'plus').map(h => (
              <div key={h.t} className="rounded-3xl p-6 flex flex-col gap-3" style={{ background: C.card, boxShadow: C.cardShadow }}>
                <div className="flex items-center justify-between gap-2">
                  <div className="w-11 h-11 rounded-2xl grid place-items-center" style={h.plan === 'free' ? { background: C.accentSoft, color: C.accentText } : { background: C.grad, color: '#fff' }}>{h.icon}</div>
                  <span className="text-[11px] font-bold uppercase tracking-[0.1em] px-2.5 py-1 rounded-full" style={h.plan === 'free' ? { backgroundColor: C.accentSoft, color: C.accentText } : { border: `1px solid ${C.border}`, color: C.soft }}>
                    {h.plan === 'free' ? 'Free' : h.plan === 'plus' ? TRYBE_PLAN_NAME : 'Pro'}
                  </span>
                </div>
                <h3 className="text-[18px] font-extrabold tracking-tight" style={{ ...DISPLAY, color: C.text }}>{h.t}</h3>
                <p className="text-[14.5px] leading-relaxed" style={{ color: C.soft }}>{h.they}</p>
                <p className="text-[14.5px] leading-relaxed mt-auto pt-3" style={{ color: C.text, borderTop: `1px solid ${C.borderSoft}` }}><b style={{ color: C.accentText }}>In MVP: </b>{h.mvp}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* The plans, side by side */}
      <section id="plans" className="px-5 sm:px-8 lg:px-12 py-18 sm:py-24" style={{ backgroundColor: C.band, borderTop: `1px solid ${C.borderSoft}`, borderBottom: `1px solid ${C.borderSoft}` }}>
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto">
            <span className={EYEBROW} style={{ backgroundColor: C.accentSoft, color: C.accentText }}>{showPlan ? 'Pick your way in' : 'The one free part of MVP'}</span>
            <h2 className={H2} style={{ ...DISPLAY, color: C.text }}>Start free. Grow into the rest.</h2>
            <p className="mt-4 text-[17px] leading-relaxed" style={{ color: C.muted }}>{showPlan ? `TRYBE MVP Free finds and asks the brands. ${TRYBE_PLAN_NAME} makes the videos. Pro is the whole machine.` : 'TRYBE is the free way in. When you want MVP to do even more of the work, Pro is the whole machine.'}</p>
          </div>
          <div className={`grid gap-5 mt-11 items-stretch ${showPlan ? 'lg:grid-cols-3' : 'md:grid-cols-2'}`}>
            <div className="rounded-3xl p-8 flex flex-col" style={{ background: C.card, boxShadow: C.cardShadow, border: showPlan ? `1px solid ${C.border}` : `2px solid ${C.accent}` }}>
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl grid place-items-center text-white" style={{ background: C.grad }}><Handshake size={18} /></span>
                <span className="text-[13px] font-extrabold uppercase tracking-[0.12em]" style={{ color: C.accentText }}>TRYBE MVP Free</span>
              </div>
              <h3 className="text-[34px] font-extrabold tracking-tight mt-4 leading-none" style={{ ...DISPLAY, color: C.text }}>Free</h3>
              <p className="text-[14px] mt-2" style={{ color: C.soft }}>No card. It stays free.</p>
              <ul className="mt-5 grid gap-3 flex-1 content-start">
                {FREE_LIST.map(t => (
                  <li key={t} className="flex gap-2.5 text-[15px]" style={{ color: C.text }}><Check size={18} className="flex-none mt-0.5" style={{ color: C.accentText }} /><span>{t}</span></li>
                ))}
              </ul>
              <a href={TRYBE_FREE_SIGNUP} className="mt-7 inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-[15.5px] font-bold" style={{ border: `1.5px solid ${C.accent}`, color: C.accentText }}>Start free on MVP <ArrowRight size={16} /></a>
            </div>
            {/* TRYBE MVP Plus: the paid TRYBE plan, between Free and Pro. */}
            {showPlan && (
              <div id="trybe-mvp" className="rounded-3xl p-8 flex flex-col relative" style={{ background: C.card, boxShadow: '0 1px 3px rgba(28,25,23,0.05), 0 28px 50px -22px rgba(0,100,100,0.40)', border: `2px solid ${C.accent}` }}>
                <span className="absolute -top-3.5 left-8 rounded-full px-3 py-1 text-[11.5px] font-extrabold uppercase tracking-[0.12em] text-white" style={{ background: C.grad }}>MVP makes the videos</span>
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl grid place-items-center text-white" style={{ background: C.grad }}><Clapperboard size={18} /></span>
                  <span className="text-[13px] font-extrabold uppercase tracking-[0.12em]" style={{ color: C.accentText }}>{TRYBE_PLAN_NAME}</span>
                </div>
                <h3 className="mt-4 leading-none" style={{ ...DISPLAY, color: C.text }}><span className="text-[34px] font-extrabold tracking-tight">${TRYBE_PLAN_PRICE.month}</span><span className="text-[16px] font-bold" style={{ color: C.muted }}> a month</span></h3>
                <p className="text-[14px] mt-2 font-bold" style={{ color: C.accentText }}>{TRYBE_TRIAL_SHORT} on the monthly plan. Nothing is charged until day {TRYBE_TRIAL_DAYS + 1}.</p>
                <p className="text-[14px] mt-1" style={{ color: C.soft }}>Or ${TRYBE_PLAN_PRICE.year} a year, charged when you join. Cancel any time.</p>
                <ul className="mt-5 grid gap-3 flex-1 content-start">
                  {TRYBE_PLAN_INCLUDES.map(t => (
                    <li key={t} className="flex gap-2.5 text-[15px]" style={{ color: C.text }}><Check size={18} className="flex-none mt-0.5" style={{ color: C.accentText }} /><span>{t}</span></li>
                  ))}
                </ul>
                <div className="mt-7">
                  {TRYBE_PLAN_LIVE ? <TrybePlanButton accent={C.accent} /> : <><TrybePlanButton accent={C.accent} /><p className="text-[12.5px] mt-2" style={{ color: C.faint }}>Preview: on sale to the MVP team only until it opens.</p></>}
                </div>
              </div>
            )}
            <div className="rounded-3xl p-8 flex flex-col" style={{ background: C.card, boxShadow: C.cardShadow }}>
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl grid place-items-center" style={{ background: C.accentSoft, color: C.accentText }}><Sparkles size={18} /></span>
                <span className="text-[13px] font-extrabold uppercase tracking-[0.12em]" style={{ color: C.soft }}>Pro</span>
              </div>
              <h3 className="text-[22px] font-extrabold tracking-tight mt-4" style={{ ...DISPLAY, color: C.text }}>The whole of MVP</h3>
              <p className="text-[14px] mt-2" style={{ color: C.soft }}>{showPlan ? `Everything in ${TRYBE_PLAN_NAME}, and also:` : 'When you want more done for you:'}</p>
              <ul className="mt-5 grid gap-3 flex-1 content-start">
                {PRO_ADDS.map(t => (
                  <li key={t} className="flex gap-2.5 text-[15px]" style={{ color: C.muted }}><Check size={18} className="flex-none mt-0.5" style={{ color: C.faint }} /><span>{t}</span></li>
                ))}
              </ul>
              <a href="/pricing" className="inline-flex items-center gap-1.5 mt-7 text-[15px] font-bold" style={{ color: C.accentText }}>See what Pro costs on the pricing page <ArrowRight size={15} /></a>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="px-5 sm:px-8 lg:px-12 py-18 sm:py-24" style={{ background: C.bg }}>
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-2xl mx-auto">
            <span className={EYEBROW} style={{ backgroundColor: C.accentSoft, color: C.accentText }}>Three steps</span>
            <h2 className={H2} style={{ ...DISPLAY, color: C.text }}>Up and running in minutes</h2>
          </div>
          <div className="grid md:grid-cols-3 gap-5 mt-11">
            {STEPS.map(s => (
              <div key={s.n} className="rounded-3xl p-7" style={{ background: C.card, boxShadow: C.cardShadow }}>
                <span className="w-10 h-10 rounded-full grid place-items-center text-[16px] font-extrabold text-white" style={{ background: C.grad }}>{s.n.replace('0', '')}</span>
                <h3 className="text-[19px] font-extrabold tracking-tight mt-4" style={{ ...DISPLAY, color: C.text }}>{s.t}</h3>
                <p className="text-[15px] leading-relaxed mt-2" style={{ color: C.soft }}>{s.d}</p>
              </div>
            ))}
          </div>
          <p className="text-center mt-8 text-[14px]" style={{ color: C.faint }}>Works with your own TRYBE account through SCOUT, the free extension for Google Chrome on a computer. TRYBE is a separate service.</p>
        </div>
      </section>

      {/* Questions */}
      <section id="questions" className="px-5 sm:px-8 lg:px-12 py-18 sm:py-24" style={{ backgroundColor: C.band, borderTop: `1px solid ${C.borderSoft}`, borderBottom: `1px solid ${C.borderSoft}` }}>
        <div className="max-w-3xl mx-auto">
          <div className="text-center">
            <span className={EYEBROW} style={{ backgroundColor: C.accentSoft, color: C.accentText }}>Questions</span>
            <h2 className={H2} style={{ ...DISPLAY, color: C.text }}>Before you start</h2>
          </div>
          <div className="mt-10 grid gap-3">
            {FAQ.map(f => (
              <details key={f.q} className="group rounded-2xl px-6 py-5" style={{ background: C.card, boxShadow: C.cardShadow }}>
                <summary className="cursor-pointer list-none flex items-center justify-between gap-4 text-[17px] font-bold" style={{ ...DISPLAY, color: C.text }}>
                  {f.q}<ChevronDown size={18} className="flex-none transition-transform group-open:rotate-180" style={{ color: C.accentText }} />
                </summary>
                <p className="mt-3 text-[15.5px] leading-relaxed" style={{ color: C.muted }}>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="px-5 sm:px-8 lg:px-12 py-20 sm:py-28 text-center" style={{ background: C.bg }}>
        <h2 className="text-[36px] sm:text-[52px] font-extrabold tracking-[-0.03em] leading-[1.02] max-w-[20ch] mx-auto" style={{ ...DISPLAY, color: C.text }}>Start landing brand deals today.</h2>
        <p className="mt-5 text-[18px] leading-relaxed max-w-[50ch] mx-auto" style={{ color: C.muted }}>{showPlan ? `Start free, with no card. When you want MVP to make the videos, try ${TRYBE_PLAN_NAME} free for ${TRYBE_TRIAL_DAYS} days.` : 'Free for every creator, no credit card. Find the brands that pay, pitch them in your own words, and track every dollar.'}</p>
        <div className="flex flex-wrap gap-3.5 justify-center mt-9">
          <a href={TRYBE_FREE_SIGNUP} className="inline-flex items-center gap-2 rounded-full px-9 py-4 text-[18px] font-bold text-white transition-transform hover:-translate-y-px" style={{ backgroundColor: C.accent, boxShadow: C.glow }}>Start free on MVP <ArrowRight size={18} /></a>
          {showPlan && <a href="#trybe-mvp" className="inline-flex items-center gap-2 rounded-full px-9 py-4 text-[18px] font-bold transition-transform hover:-translate-y-px" style={{ backgroundColor: C.card, border: `1px solid ${C.border}`, color: C.text }}>{TRYBE_TRIAL_CTA}</a>}
        </div>
        <p className="mt-6 text-[14px]" style={{ color: C.faint }}>No card for TRYBE MVP Free. Takes a minute.{showPlan ? ` ${TRYBE_PLAN_NAME}: ${TRYBE_TRIAL_UNDER_BUTTON}` : ''}</p>
      </section>

      <footer className="py-10 text-center text-[13.5px]" style={{ borderTop: `1px solid ${C.borderSoft}`, color: C.faint, background: C.bg }}>
        <a href="/" className="hover:opacity-70" style={{ color: C.soft }}>Back to home</a>
        <span className="mx-3">·</span>
        <a href="/features" className="hover:opacity-70" style={{ color: C.soft }}>Features</a>
        <span className="mx-3">·</span>
        <a href="/pricing" className="hover:opacity-70" style={{ color: C.soft }}>Pricing</a>
        <div className="mt-3">MVP Affiliate: the workflow for Amazon influencers.</div>
      </footer>
    </div>
  )
}
