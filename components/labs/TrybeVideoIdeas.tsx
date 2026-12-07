'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// VIDEO IDEAS FOR ONE BRAND, NEXT TO WHAT ALREADY WINS FOR IT (Cole on Oink;
// Seb 2026-10-12: "build 1, 2 and 3"). Cole studies a brand's best videos
// before he films, then makes one body with many hooks. Here:
//   - the brand's own best videos on TRYBE (brand details, read through
//     SCOUT), with their words when TRYBE shares them;
//   - the video plan (one body, ten hooks), planned from those words when
//     there are any, so it copies an angle that already sells.
// Used on the Sent tab (after a brand accepts) and on My brands. Every empty
// or failed read says which it is.

import TrybeTopHooks from '@/components/labs/TrybeTopHooks'
import TrybeTemplates from '@/components/labs/TrybeTemplates'
import TrybeBrandDocs from '@/components/labs/TrybeBrandDocs'
import TrybeFilmIt, { type FilmScript } from '@/components/labs/TrybeFilmIt'
import WhyThisHook from '@/components/labs/WhyThisHook'
import { BuyersCard, ScriptVideoCard, BuiltOnLine } from '@/components/labs/ScriptParts'
import { ScriptDoneBar, clearSavedScript, restoreSavedSet } from '@/components/labs/TrybeSavedScripts'
import { readBuyersInChrome, shrinkPicture } from '@/lib/buyer-read-client'
import { linkKind, buyerReportWords } from '@/lib/product-scripts'
import { SCOUT_AMAZON_REVIEWS_MIN_VERSION } from '@/lib/scout-version'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Copy, Check, Clapperboard, ChevronDown, ChevronUp, RotateCcw, Trophy, Play, AlertTriangle, Printer, FileText, Target, Type, ImagePlus, X } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readTrybePublic, publicWhyWords } from '@/lib/trybe-public'
import { readBrandChat } from '@/components/labs/brand-chat'
import { planFollowedWords } from '@/lib/brand-direction'
import { scriptFor, ideaText, planText, HOOK_STYLE_WORDS, VIDEO_IDEAS, OPENER_VIDEOS, BUILT_ON_VIDEOS, type VideoPlan } from '@/lib/trybe-playbook'
import { readBrandCard, readPromotedProducts, mergeProducts, readSampleRequests, sampleStage, brandPageUrl, type PromotedProduct } from '@/lib/trybe-brand-page'
import { readTopVideos, readScript, keysOf, type TopVideo } from '@/lib/trybe-mybrands'
import { readMyHooks } from '@/components/labs/trybe-my-hooks-read'
import { withTeamWords, type WinnerVideo } from '@/lib/trybe-scripts'

const PURPLE = 'var(--accent)'
const GREEN = '#16A34A'
const AMBER = '#B45309'

export type SavedPlan = (VideoPlan & { onSale?: string[]; products?: string[] }) | null

interface Winners { videos: WinnerVideo[]; wordsRead: number; wordsTried: number; fromTeam: number; note: string | null }

/** The brand's Top 100 videos the team already collected, with their words
 *  (How they win's store). Nothing collected, or no answer, is an empty list:
 *  the live read still stands on its own. */
async function teamWords(brandId: string): Promise<Parameters<typeof withTeamWords>[1]> {
  try {
    const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'top_scripts', brandId }), signal: AbortSignal.timeout(20_000) })
    const d = await r.json().catch(() => ({}))
    return r.ok && Array.isArray(d.videos) ? d.videos : []
  } catch { return [] }
}

// Read once per brand per visit: the best videos change slowly.
const winnersCache = new Map<string, { at: number; w: Winners }>()
const KEEP_MS = 15 * 60_000

const apiWords = (e: string | undefined) => e === 'not-allowed' ? 'This needs SCOUT 1.46.0 or newer. Update SCOUT, then reload this page.' : (e || 'SCOUT did not answer.')

async function loadWinners(brandId: string, isAdmin: boolean): Promise<Winners> {
  const hit = winnersCache.get(brandId)
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.w
  const id = encodeURIComponent(brandId)
  const d = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/${id}/details`)
  let videos = d.ok ? readTopVideos(d.json) : []
  let seen = d.ok ? `details: ${keysOf(d.json)}` : ''
  let readNote: string | null = null
  if (!videos.length) {
    const f = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/${id}/top-formats`)
    if (f.ok) { videos = readTopVideos(f.json); seen += `${seen ? '; ' : ''}top-formats: ${keysOf(f.json)}` }
    else if (!d.ok) readNote = `MVP could not read this brand's best videos: ${apiWords(d.error || f.error)}${d.status ? ` (TRYBE answered ${d.status})` : ''}`
  }
  // Their words, for the first three, one at a time.
  const out: Array<TopVideo & { words: string | null }> = []
  let wordsRead = 0
  const top = videos.slice(0, 6)
  for (let i = 0; i < top.length; i++) {
    let words: string | null = null
    if (i < 3) {
      const s = await requestTrybeApi('GET', `/backend/api/creator/v2/submissions/${encodeURIComponent(top[i].id)}/script`)
      words = s.ok ? readScript(s.json) : null
      if (words) wordsRead++
    }
    out.push({ ...top[i], words })
  }
  // THE TEAM'S TOP 100 WORDS, here where the creator plans (Seb, 2026-10-18).
  // Fills the videos TRYBE gave no words for and adds the brand's other Top
  // 100 videos that have words, so "Plan videos like their winners" has more
  // than three to learn from.
  const merged = withTeamWords(out, await teamWords(brandId), 9)
  if (!merged.videos.length) {
    return { videos: [], wordsRead: 0, wordsTried: 0, fromTeam: 0, note: readNote || `TRYBE shows no top videos for this brand yet.${isAdmin && seen ? ` (TRYBE sent ${seen})` : ''}` }
  }
  const w: Winners = { videos: merged.videos, wordsRead, wordsTried: Math.min(3, top.length), fromTeam: merged.fromTeam, note: readNote }
  winnersCache.set(brandId, { at: Date.now(), w })
  return w
}

/** The brand's creative brief on TRYBE, read through SCOUT. Which of the
 *  three it is (words, a document only, none) is kept and said. */
export interface BrandPage {
  /** The brief's words: TRYBE's own, or read by MVP from its document link. */
  brief: string | null
  briefUrl: string | null
  /** Why the document link gave no words, when it did not. */
  briefWhy: string | null
  state: 'text' | 'link_only' | 'none' | 'unread'
  /** TRYBE's "Promote These" first (promoted), then the brand's own store
   *  catalog, the way TrybeDaily shows it. */
  products: Array<PromotedProduct & { promoted?: boolean; sample?: { status: string; at: string | null } }>
  /** Your sample requests to this brand were read ('old': SCOUT before 1.46.5). */
  samplesRead?: 'ok' | 'old' | 'failed'
  /** Why the store catalog is missing, when it is. */
  storeWhy?: string | null
  /** TRYBE's own product list was not read fresh just now, in words: an older
   *  SCOUT, a read that failed, or a copy kept earlier (lib/trybe-public). */
  productsNote?: string | null
  /** The website TRYBE lists for the brand, when the page was read. */
  website?: string | null
  keys: string
}

/** The brand's page on TRYBE, read through SCOUT: its creative brief and the
 *  products it asks creators to promote. A brief kept as a document link is
 *  opened by MVP's server and read (Seb, 2026-10-13: "the brief should be
 *  openable"). */
export async function loadBrandPage(brandId: string): Promise<BrandPage> {
  const [page, req] = await Promise.all([loadBrandPageInner(brandId), requestTrybeApi('GET', `/backend/api/creator/sample-requests?brandId=${encodeURIComponent(brandId)}&limit=50`).catch(() => null)])
  // YOUR SAMPLES FIRST (Seb, 2026-10-13: the brand's Product Samples list):
  // what you asked this brand for, marked with where it stands.
  if (!req || !req.ok) return { ...page, samplesRead: req && req.error === 'not-allowed' ? 'old' : 'failed' }
  const key = (n: string) => n.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
  const mine = readSampleRequests(req.json).filter((r) => sampleStage(r.status) !== 'no')
  const products = [...page.products]
  for (const r of mine) {
    const k = key(r.product)
    const twin = products.find((p) => key(p.name) === k) || products.find((p) => { const pk = key(p.name); return pk.length > 3 && (pk.includes(k) || k.includes(pk)) })
    const sample = { status: r.status, at: r.at }
    if (twin) twin.sample = sample
    else products.push({ id: null, name: r.product, image: r.image, url: null, price: null, sample })
  }
  products.sort((a, b) => Number(!!b.sample) - Number(!!a.sample))
  return { ...page, products, samplesRead: 'ok' }
}

async function loadBrandPageInner(brandId: string): Promise<BrandPage> {
  const empty: BrandPage = { brief: null, briefUrl: null, briefWhy: null, state: 'unread', products: [], keys: '' }
  const store = async (website: string | null) => {
    // TRYBE'S OWN CATALOG, READ BY SCOUT (owner's decision, 2026-12-07: TRYBE
    // data reaches MVP only through members' SCOUT): handed to MVP, which
    // keeps it a day; MVP's server never asks TRYBE (lib/trybe-public).
    const pr = await readTrybePublic((m, path) => requestTrybeApi(m, path), brandId).catch(() => null)
    const trybe = pr?.read ? { trybe: pr.read } : { trybeWhy: pr?.why ?? 'failed' }
    try {
      const r = await api({ action: 'brand_products', brandId, ...(website ? { website } : {}), ...trybe })
      const whyTrybe = publicWhyWords(pr) || (pr ? '' : 'SCOUT did not answer.')
      const note = typeof r.trybeNotRead === 'string'
        ? r.stale && typeof r.keptAt === 'string'
          ? `${whyTrybe} These are TRYBE\u2019s products as MVP last read them on ${new Date(r.keptAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`.trim()
          : `${whyTrybe} These are from the brand\u2019s own store.`.trim()
        : null
      return { list: (r.products || []) as PromotedProduct[], why: (r.error as string) || null, note }
    }
    catch (e) { return { list: [] as PromotedProduct[], why: e instanceof Error ? e.message : 'not read', note: publicWhyWords(pr) || null } }
  }
  try {
    const d = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/${encodeURIComponent(brandId)}/details`)
    if (!d.ok) { const st = await store(null); return { ...empty, products: mergeProducts([], st.list), storeWhy: st.why, productsNote: st.note } }
    const c = readBrandCard(d.json)
    // EVERY BRIEF MVP READS IS KEPT (Seb, 2026-12-02, on the phone: "MVP has
    // read the brief for zip string ... it shouldn't be asking me this"): the
    // brief from the brand's TRYBE page goes to the creator's brand info
    // (trybe-studio remember), so the phone and every script writer have it.
    const keep = (doc: string | null) => {
      if (!c.brief && !doc) return
      void fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({ action: 'remember', brandId, ...(c.name ? { brandName: c.name } : {}), ...(c.brief ? { brief: c.brief } : {}), ...(c.briefUrl ? { briefUrl: c.briefUrl } : {}), ...(doc ? { briefDoc: doc } : {}) }) }).catch(() => null)
    }
    const st = await store(c.website)
    const products = mergeProducts(readPromotedProducts(d.json), st.list)
    const keys = keysOf(d.json)
    const website = c.website || null
    if (c.brief) { keep(null); return { brief: c.brief, briefUrl: c.briefUrl, briefWhy: null, state: 'text', products, storeWhy: st.why, productsNote: st.note, website, keys } }
    if (!c.briefUrl) return { brief: null, briefUrl: null, briefWhy: null, state: 'none', products, storeWhy: st.why, productsNote: st.note, website, keys }
    let text: string | null = null
    let why: string | null = null
    try { const r = await api({ action: 'brief_read', url: c.briefUrl, brandId }); text = r.text || null; why = r.why || null } catch (e) { why = e instanceof Error ? e.message : 'MVP could not open the brief link.' }
    if (text) keep(text)
    return { brief: text, briefUrl: c.briefUrl, briefWhy: why, state: text ? 'text' : 'link_only', products, storeWhy: st.why, productsNote: st.note, website, keys }
  } catch { return empty }
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** A clean page to print or save as PDF, opened from the press itself. */
function printPlan(plan: VideoPlan, brand: string): boolean {
  const w = window.open('', '_blank', 'width=820,height=900')
  if (!w) return false
  const blocks = planText(plan, brand).split('\n\n').map((b, i) => i === 0 ? `<h1>${esc(b)}</h1>` : `<section>${esc(b).replace(/\n/g, '<br>')}</section>`).join('')
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(brand)} video ideas</title><style>body{font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:720px;margin:32px auto;padding:0 16px}h1{font-size:18px}section{border-top:1px solid #ddd;padding:12px 0;break-inside:avoid}</style></head><body>${blocks}</body></html>`)
  w.document.close()
  w.focus()
  setTimeout(() => { try { w.print() } catch { /* the page stays open to print by hand */ } }, 300)
  return true
}

async function api(body: Record<string, unknown>) {
  const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(295_000) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
  return d
}

export default function TrybeVideoIdeas({ brandId, name, plan: initial, canRead, isAdmin = false, emphasize = false, onPlan, sampleId, product: fixedProduct, page: givenPage, auto = false, buyerLink: givenLink = '', buyerShot: givenShot = null, context = '' }: {
  /** The creator's context from the brand page: what the videos are about beyond the product. */
  context?: string
  /** Where it sells and a screenshot of its reviews, given in the step before. */
  buyerLink?: string
  buyerShot?: string | null
  /** Make videos (TrybeCreate): the product the creator picked. The ideas
   *  are about it; its saved ideas show, else MVP writes them at once. */
  product?: string
  /** The brand's page, already read by the step before. */
  page?: BrandPage | null
  auto?: boolean
  /** Empty for a sample from a brand MVP has no TRYBE id for. */
  brandId: string
  /** The week plan: ideas about this sample's product, kept on the sample. */
  sampleId?: string
  name: string
  plan: SavedPlan
  /** SCOUT 1.46.0+ on TRYBE: the brand's best videos can be read. */
  canRead: boolean
  isAdmin?: boolean
  /** The brand answered: planning videos is the next step. */
  emphasize?: boolean
  onPlan?: (p: SavedPlan) => void
}) {
  const [plan, setPlan] = useState<SavedPlan>(initial)
  const [planOpen, setPlanOpen] = useState(false)
  const [planning, setPlanning] = useState(false)
  const [planNote, setPlanNote] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)
  const [copied, setCopied] = useState<number | null>(null)
  const [winners, setWinners] = useState<Winners | null>(null)
  const [winOpen, setWinOpen] = useState(false)
  const [winLoading, setWinLoading] = useState(false)
  const [step, setStep] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  // The script open for filming (Film it), if any.
  const [filming, setFilming] = useState<FilmScript | null>(null)
  // WHERE IT SELLS, FOR ITS BUYERS (Seb, 2026-11-06: "this agent should be
  // the one doing the work"): the product's Amazon or TikTok Shop link and a
  // screenshot, read by the script agent before it writes. The product's
  // own link on TRYBE is used when it is one.
  const [buyerOpen, setBuyerOpen] = useState(false)
  const [buyerLink, setBuyerLink] = useState(givenLink)
  const [buyerShot, setBuyerShot] = useState<string | null>(givenShot)
  const shotRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setPlan(initial) }, [initial])
  // WHICH SAVED SET THIS PLAN IS (Your saved scripts): a script shot or not
  // wanted is cleared from it here too. A sample's plan is kept on the sample
  // as well (This week), so it is cleared from Your saved scripts only.
  const [savedId, setSavedId] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [clearing, setClearing] = useState<number | null>(null)
  const isSavedId = (id: string | null | undefined) => !!id && /^[0-9a-f-]{36}$/i.test(id)

  // IDEAS KEPT FOR EVERY BRAND (migration 429): the newest plan per product,
  // read when this brand opens, so ideas made for a brand joined on TRYBE
  // directly are there next visit.
  const [kept, setKept] = useState<Array<{ id: string; product: string | null; plan: SavedPlan; created_at: string }> | null>(null)
  useEffect(() => {
    if (initial || !brandId || sampleId) return
    let stop = false
    api({ action: 'ideas', brandId }).then((d) => {
      if (stop) return
      const list = (d.plans || []) as Array<{ id: string; product: string | null; plan: SavedPlan; created_at: string }>
      setKept(list)
      // Make videos picks its own product's plan (below), never another's.
      if (list.length && !fixedProduct) setPlan((cur) => cur || list[0].plan)
    }).catch(() => { if (!stop) setKept([]) })
    return () => { stop = true }
  }, [initial, brandId, sampleId])

  async function showWinners() {
    if (winners) { setWinOpen((v) => !v); return }
    setWinOpen(true); setWinLoading(true)
    try { setWinners(await loadWinners(brandId, isAdmin)) }
    catch (e) { setWinners({ videos: [], wordsRead: 0, wordsTried: 0, fromTeam: 0, note: e instanceof Error ? e.message : 'MVP could not read the best videos.' }) }
    finally { setWinLoading(false) }
  }

  const winnerWords = (winners?.videos || []).map((v) => v.words || v.caption || '').filter((t) => t.length >= 12)
  // Of those, the ones with real spoken words: a caption is not a script and
  // is never said to be one.

  // STEP 1, BEFORE ANY PLAN: the brand's page (brief and products), and the
  // product the creator has on hand (Seb, 2026-10-13: "the user needs to
  // select the actual product they have on hand. mvp will plan the video
  // based on that").
  const [picking, setPicking] = useState(false)
  const [page, setPage] = useState<BrandPage | null>(givenPage ?? null)
  const [pageLoading, setPageLoading] = useState(false)
  const [chosen, setChosen] = useState<string>('')
  const [other, setOther] = useState('')
  const [briefOpen, setBriefOpen] = useState(false)

  // MAKE VIDEOS: the product is already picked. Its saved ideas show when
  // there are some; otherwise MVP writes them straight away.
  const autoDone = useRef(false)
  useEffect(() => {
    if (!fixedProduct || autoDone.current || kept === null) return
    autoDone.current = true
    const match = kept.find((k) => sameProduct(k.product, fixedProduct))
    // A context typed on the brand page asks for a new set written around it.
    if (match && !context.trim()) { setPlan(match.plan); setPlanOpen(true); if (isSavedId(match.id)) { setSavedId(match.id); setSavedAt(match.created_at) } setPlanNote({ tone: 'ok', text: `Your saved ideas for ${fixedProduct}, from ${new Date(match.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}. Press New scripts for a fresh set.` }) }
    else if (auto) void makePlan(fixedProduct)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept, fixedProduct, auto])

  // Making videos for one product: only that product's saved ideas, never
  // another product's plan one tap away from being filmed for this one.
  const sameProduct = (a: string | null | undefined, b: string) => (a || '').trim().toLowerCase() === b.trim().toLowerCase()
  const shownKept = (kept || []).filter((k) => !fixedProduct || sameProduct(k.product, fixedProduct))
  // A plan with scripts says everything in its videos: the older body, calls
  // to action and stage list repeat it in another shape, so they are kept
  // only for plans from before scripts.
  const scripted = !!plan?.videos?.some((v) => v.say?.length)

  async function startPick() {
    if (fixedProduct) { void makePlan(fixedProduct); return }
    setPicking(true); setPlanOpen(false); setPlanNote(null)
    if (page || !canRead || !brandId) return
    setPageLoading(true)
    try { setPage(await loadBrandPage(brandId)) } finally { setPageLoading(false) }
  }

  async function makePlan(product?: string) {
    setPlanning(true); setPlanNote(null)
    try {
      // The brief first: what the brand asked creators for.
      setStep('Reading the brand\'s creative brief on TRYBE')
      const b = page || (canRead && brandId ? await loadBrandPage(brandId) : null)
      if (b && !page) setPage(b)
      const state = b ? b.state : 'unread'
      // THE BRAND'S OWN BEST VIDEOS ON TRYBE, every time (Seb, 2026-11-06:
      // "utilize all of the data that is possible to get ... reading
      // transcripts from Tribe"): read here when they were not opened yet.
      let w = winners
      if (!w && canRead && brandId) {
        setStep('Reading the brand\'s best videos on TRYBE')
        try { w = await loadWinners(brandId, isAdmin); setWinners(w) } catch { w = null }
      }
      // WHAT THE BRAND SAID IN CHAT, read now (Seb, 2026-12-02: "the latest
      // information in the chat, especially when it comes to hooks and
      // ideas"); without SCOUT, MVP's server uses what it last kept.
      let chatLines: Array<{ at: number; who: string; text: string }> = []
      if (canRead && brandId) {
        setStep(`Reading what ${name} said in chat`)
        try { const ch = await readBrandChat({ id: brandId, name }); if (ch.ok) chatLines = ch.lines } catch { chatLines = [] }
      }
      const bestWords = (w?.videos || []).map((v) => v.words || v.caption || '').filter((t) => t.length >= 12)
      const bestSpoken = (w?.videos || []).filter((v) => (v.words || '').length >= 12).length
      // THE BUYERS: the link given, or the product's own link on TRYBE when it
      // is an Amazon or TikTok Shop one. Amazon's reviews are read by SCOUT.
      const ownLink = (b?.products || []).find((x) => x.url && (!product || sameProduct(x.name, product)) && ['amazon', 'tiktok'].includes(linkKind(x.url).kind))?.url || ''
      const link = buyerLink.trim() || ownLink
      const got = link ? await readBuyersInChrome(link, (u) => api({ action: 'buyer_resolve', url: u }), setStep) : null
      const buyerBits = got && (got.kind === 'amazon' || got.kind === 'tiktok') ? { buyerUrl: got.url, ...(got.amazon ? { amazon: got.amazon } : {}), ...(got.reviews ? { reviews: got.reviews } : {}), ...(got.reviewsWhy ? { reviewsWhy: got.reviewsWhy } : {}) } : {}
      setStep(`Writing ${VIDEO_IDEAS} scripts${product ? ` for ${product}` : ''} from ${b?.brief ? 'the brief, ' : ''}${got?.kind === 'amazon' || got?.kind === 'tiktok' ? 'what its buyers say, ' : ''}the brand and its website. This takes about a minute.`)
      // What TRYBE's own page says about the brand goes too, so a brand MVP's
      // directory has not collected yet is still planned, not refused.
      // Your own best hooks on TRYBE's ads (lib/trybe-my-hooks): none is fine.
      const myHooks = canRead ? await readMyHooks() : []
      const d = await api({ action: 'video_plan', myHooks, brandId, brandName: name, ...(b?.website ? { website: b.website } : {}), ...(b?.products.length ? { knownProducts: b.products.slice(0, 15).map((x) => x.name) } : {}), ...(sampleId ? { sampleId } : {}), ...(product ? { product } : {}), winners: bestWords, ...(b?.brief ? { brief: b.brief } : state !== 'unread' ? { briefState: state } : {}) , ...buyerBits, ...(buyerShot ? { image: buyerShot } : {}), ...(context.trim() ? { context: context.trim().slice(0, 2000) } : {}), ...(chatLines.length ? { chat: { messages: chatLines } } : {}) })
      setPicking(false)
      const s0 = state as string
      const b0 = { state: s0 }
      const p = { ...(d.plan as VideoPlan), onSale: d.onSale || [], products: d.products || [] }
      setPlan(p); setPlanOpen(true)
      setSavedId(!sampleId && isSavedId(d.ideaId) ? d.ideaId : null); setSavedAt(new Date().toISOString())
      onPlan?.(p)
      if (!sampleId && d.saved) setKept((ks) => [{ id: isSavedId(d.ideaId) ? d.ideaId : `new-${Date.now()}`, product: product || p.product || null, plan: p, created_at: new Date().toISOString() }, ...(ks || []).filter((k) => (k.product || '').toLowerCase() !== (product || p.product || '').toLowerCase())])
      const spoken = Math.min(bestSpoken, Number(d.fromWinners) || 0), captions = (Number(d.fromWinners) || 0) - spoken
      const fromWin = d.fromWinners ? `Planned from ${[spoken ? `the words of ${spoken}` : '', captions ? `the captions of ${captions}` : ''].filter(Boolean).join(' and ')} of their best video${d.fromWinners === 1 ? '' : 's'}.` : ''
      const briefSaid = b0.state === 'text' ? 'Planned from their creative brief.'
        : b0.state === 'link_only' ? `MVP could not read their brief${b?.briefWhy ? ` (${b.briefWhy.replace(/\.$/, '')})` : ''}: check these ideas against it.`
        : b0.state === 'none' ? 'TRYBE shows no brief for this brand, so these come from the brand and its website.'
        : !brandId ? 'MVP has no TRYBE page for this brand, so these come from the product and what MVP knows of the brand.'
        : canRead ? 'MVP could not read their brief on TRYBE, so these come from the brand and its website.' : 'Update SCOUT to 1.46.0 or newer and MVP also plans from the brand\'s brief.'
      // HOW MANY WINNING TRYBE ADS WENT IN, said, so a plan written with
      // none of them (the Top 100 had no words yet) never reads as one that had.
      const ranked = typeof d.fromRanked === 'number' ? d.fromRanked : d.fromTop100, fromPages = (Number(d.fromTop100) || 0) - (Number(ranked) || 0)
      const fromTop = d.fromTop100 ? `Written with ${[ranked ? `${ranked} winning ad${ranked === 1 ? '' : 's'} from TRYBE’s Top 100` : '', fromPages ? `${fromPages} top video${fromPages === 1 ? '' : 's'} from brands’ own TRYBE pages` : ''].filter(Boolean).join(' and ')} as examples.` : ''
      // THE BRAND'S OWN META ADS AND TRYBE PRODUCTS that went in, said, so a
      // plan written without them never reads as one that had them.
      const metaN = Number(d.fromMetaAds) || 0, longest = typeof d.metaAdsLongest === 'number' ? d.metaAdsLongest : null
      const fromMeta = metaN ? `Read ${metaN} of the brand's own Meta ads${longest != null ? ` (the longest running ${longest} day${longest === 1 ? '' : 's'})` : ''} for who it sells to.` : ''
      const tp = Number(d.fromTrybeProducts) || 0
      const fromTrybe = tp ? `Knows the ${tp} product${tp === 1 ? '' : 's'} it lists on TRYBE.` : ''
      // COMPETING VIDEOS AND THE AMAZON LISTING that went in, said the same way.
      const rivals = Number(d.fromCompetitors) || 0
      const fromRivals = rivals ? `Studied ${rivals} competing brand${rivals === 1 ? '' : 's'}' longest running Meta ads in its category.` : ''
      const fromListing = d.fromAmazonListing ? 'Read its Amazon listing.' : ''
      // THE WINNING TEMPLATES (lib/trybe-templates), said the same way: how many stand on one.
      const tpl = Number(d.fromTemplates) || 0
      const fromTpl = tpl ? `${tpl} written on this week\u2019s winning Top 100 templates.` : Number(d.templatesOffered) ? 'None named a winning Top 100 template this time.' : ''
      // Said only when they went in, so a plan without them never reads as one with them.
      const fromMine = d.fromMyHooks ? `Opened the way your ${d.fromMyHooks} best-hooking video${d.fromMyHooks === 1 ? ' opens' : 's open'} on TRYBE.` : ''
      const from = [briefSaid, fromWin, fromMine, fromTop, fromTpl, fromMeta, fromRivals, fromTrybe, fromListing].filter(Boolean).join(' ')
      // A plan that did not save says so: every brand's plans are kept now
      // (migration 429), so "not on your list" was never the reason.
      if (!d.saved) setPlanNote({ tone: 'warn', text: `${from ? `${from} ` : ''}These scripts are shown but could not be saved, so they will be gone next visit. Copy or print what you want to keep.` })
      else if (from) setPlanNote({ tone: 'ok', text: from })
    } catch (e) { setPlanNote({ tone: 'warn', text: e instanceof Error ? (/abort|timed? ?out/i.test(e.message) ? 'The scripts took too long to write. Try again.' : e.message) : 'MVP could not plan the videos.' }) }
    finally { setPlanning(false); setStep(null) }
  }

  // SHOT IT OR DELETE (Seb, 2026-11-06): off this list and Your saved
  // scripts at once, with a few seconds to undo. A clear that failed leaves
  // the script where it is and says so.
  async function clearHere(i: number, how: 'shot' | 'delete') {
    const v = plan?.videos?.[i]
    if (!plan || !v || !savedId) return
    const before = plan
    setClearing(i)
    try {
      await clearSavedScript(savedId, i, v)
      const next = { ...before, videos: (before.videos || []).filter((_, j) => j !== i) }
      setPlan(next)
      setKept((ks) => (ks || []).map((k) => (k.id === savedId ? { ...k, plan: next } : k)).filter((k) => (k.plan?.videos?.length ?? 1) > 0))
      const label = v.angle || HOOK_STYLE_WORDS[v.style]
      const id = savedId
      toast.success(how === 'shot' ? `Shot it: "${label}" is off your list.` : `Deleted "${label}".`, {
        duration: 8000,
        action: { label: 'Undo', onClick: () => {
          void restoreSavedSet({ id, brand_id: brandId, brand_name: name, product: fixedProduct || before.product || null, plan: before, created_at: savedAt || undefined })
            .then(() => { setPlan(before); setKept((ks) => (ks || []).some((k) => k.id === id) ? (ks || []).map((k) => (k.id === id ? { ...k, plan: before } : k)) : [{ id, product: fixedProduct || before.product || null, plan: before, created_at: savedAt || new Date().toISOString() }, ...(ks || [])]); toast.success('Put back.') })
            .catch((e) => toast.error(`Not put back: ${e instanceof Error ? e.message : 'MVP did not answer'}`))
        } },
      })
    } catch (e) { toast.error(`Not cleared: ${e instanceof Error ? e.message : 'MVP did not answer'}. It is still on your list.`) }
    finally { setClearing(null) }
  }

  const copyText = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopiedKey(key); setTimeout(() => setCopiedKey(null), 2000) } catch { toast.error('Could not copy. Select the text instead.') }
  }

  const copy = async (i: number) => {
    if (!plan) return
    try { await navigator.clipboard.writeText(scriptFor(plan, i)); setCopied(i); setTimeout(() => setCopied(null), 2000) } catch { toast.error('Could not copy. Select the text instead.') }
  }

  const soft = { color: 'var(--text-soft)' }
  const btn = 'inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-50'

  return (
    <div className="text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => (plan ? setPlanOpen((v) => !v) : sampleId ? void makePlan() : void startPick())} disabled={planning} className={btn}
          style={emphasize ? { background: PURPLE, color: '#fff' } : { border: `1px solid ${PURPLE}`, color: PURPLE }}>
          {planning ? <Loader2 size={12} className="animate-spin" /> : <Clapperboard size={12} />} {plan ? (planOpen ? 'Hide scripts' : 'Scripts') : winnerWords.length ? 'Write scripts like their winners' : 'Write scripts'}
          {plan && (planOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
        </button>
        {brandId && <button onClick={() => void showWinners()} disabled={!canRead || winLoading} className={btn} style={{ border: '1px solid var(--border)' }}
          title={canRead ? 'The videos that already sell best for this brand on TRYBE' : 'Needs SCOUT 1.46.0 or newer, allowed on TRYBE.'}>
          {winLoading ? <Loader2 size={12} className="animate-spin" /> : <Trophy size={12} />} Their best videos
          {winners && (winOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
        </button>}
      </div>

      {/* WHERE IT SELLS: read for its buyers before the scripts are written. */}
      <div className="mt-1.5">
        <button type="button" onClick={() => setBuyerOpen((o) => !o)} className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: PURPLE }}>
          {buyerOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />} {buyerLink || buyerShot ? 'Where it sells: added' : 'Add where it sells, so MVP reads its reviews'}
        </button>
        {buyerOpen && (
          <div className="mt-1.5 flex flex-col sm:flex-row gap-1.5">
            <input value={buyerLink} onChange={(e) => setBuyerLink(e.target.value)} placeholder="Its Amazon or TikTok Shop link (optional)"
              className="flex-1 min-w-0 rounded-lg border px-2.5 py-1.5 text-[12.5px]" style={{ borderColor: 'var(--border)', background: 'var(--bg)', color: 'var(--text)' }} />
            <button type="button" onClick={() => shotRef.current?.click()} className={btn} style={{ border: '1px solid var(--border)' }}>
              <ImagePlus size={12} /> {buyerShot ? 'Change screenshot' : 'Screenshot of its reviews'}
            </button>
            {buyerShot && <button type="button" onClick={() => setBuyerShot(null)} className="inline-flex items-center gap-1 text-[12px]" style={soft}><X size={12} /> Remove</button>}
            <input ref={shotRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void shrinkPicture(f).then(setBuyerShot, () => toast.error('MVP could not open that picture.')) }} />
          </div>
        )}
      </div>

      <TrybeTopHooks />
      <TrybeTemplates />

      {winOpen && (
        <div className="mt-2 rounded-lg border px-3 py-2.5" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          {winLoading && <p className="inline-flex items-center gap-1" style={soft}><Loader2 size={12} className="animate-spin" /> Reading {name}&rsquo;s best videos on TRYBE through SCOUT.</p>}
          {winners?.note && <p className="inline-flex items-start gap-1" style={{ color: AMBER }}><AlertTriangle size={12} className="mt-0.5 shrink-0" />{winners.note}</p>}
          {winners && winners.videos.length > 0 && (<>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={soft}>What already sells for {name}: copy the angle, not the words</p>
            <div className="mt-2 grid gap-2 grid-cols-[repeat(auto-fill,minmax(120px,1fr))]">
              {winners.videos.map((v, i) => (
                <div key={v.id} className="min-w-0">
                  <a href={v.video || v.thumbnail || '#'} target="_blank" rel="noopener noreferrer" className="relative block rounded-lg overflow-hidden border" style={{ borderColor: 'var(--border)', aspectRatio: '9 / 16', background: 'var(--surface-2, rgba(0,0,0,0.05))' }}
                    title={v.video ? 'Watch it' : 'Open the cover'}>
                    {v.thumbnail
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={v.thumbnail} alt={`${name} top video ${i + 1}`} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                      : <span className="absolute inset-0 flex items-center justify-center" style={soft}>No cover</span>}
                    {v.video && <span className="absolute bottom-1.5 right-1.5 rounded-full p-1" style={{ background: 'rgba(0,0,0,0.6)', color: '#fff' }}><Play size={11} /></span>}
                    <span className="absolute top-1.5 left-1.5 rounded-full px-1.5 text-[10px] font-bold" style={{ background: 'rgba(0,0,0,0.6)', color: '#fff' }}>#{i + 1}</span>
                  </a>
                  {(v.words || v.caption) && <p className="mt-1 text-[11px] line-clamp-4" title={v.words || v.caption || ''}>{v.words || v.caption}</p>}
                  {/* WHERE THE WORDS CAME FROM, per video: what MVP heard is
                      never passed off as what TRYBE shared. */}
                  {v.from && v.from !== 'trybe' && (
                    <p className="mt-0.5 text-[10.5px]" style={soft}>{v.from === 'top100_listened' ? 'From the Top 100: MVP listened to it' : 'From the Top 100: TRYBE shared it'}</p>
                  )}
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-[11px]" style={winners.wordsRead || winners.fromTeam ? { color: GREEN } : soft}>
              {winners.wordsRead || winners.fromTeam
                ? `${[
                  winners.wordsRead ? `TRYBE shared the words of ${winners.wordsRead} of these` : '',
                  winners.fromTeam ? `MVP has the words of ${winners.fromTeam}${winners.wordsRead ? ' more' : ' of these'}, written down from the brand’s top videos` : '',
                ].filter(Boolean).join(', and ')}. ${plan ? 'Press New scripts' : 'Press Write scripts'} to build hooks from them.`
                : `TRYBE did not share the words of ${winners.wordsTried === 1 ? 'this video' : 'these videos'}. Watch them, then plan: note the first 2 seconds and what they show.`}
            </p>
          </>)}
        </div>
      )}

      {picking && !planning && (
        <div className="mt-3 rounded-xl border p-3.5 space-y-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          {pageLoading && <p className="inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading {name}&rsquo;s page on TRYBE: its brief and the products it promotes.</p>}

          {/* The brief, readable and openable. */}
          {!pageLoading && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1" style={soft}><FileText size={11} /> Their creative brief</p>
              {page?.brief ? (
                <>
                  <button onClick={() => setBriefOpen((v) => !v)} className="mt-1 text-[12.5px] font-semibold" style={{ color: PURPLE }}>{briefOpen ? 'Hide the brief' : 'Read the brief'} </button>
                  {briefOpen && <p className="mt-1 text-[12.5px] whitespace-pre-line max-h-72 overflow-y-auto rounded-lg border p-2.5" style={{ borderColor: 'var(--border)' }}>{page.brief}</p>}
                  <p className="mt-1 text-[12px]" style={{ color: GREEN }}>MVP plans the videos from it.</p>
                </>
              ) : (
                <p className="mt-1 text-[12.5px]" style={{ color: page?.state === 'link_only' ? AMBER : 'var(--text-soft)' }}>
                  {page?.state === 'link_only' ? `MVP could not read it${page.briefWhy ? `: ${page.briefWhy}` : '.'}`
                    : page?.state === 'none' ? 'TRYBE shows no brief for this brand.'
                    : !brandId ? 'MVP has no TRYBE page for this brand.'
                    : canRead ? 'MVP could not read this brand\u2019s page on TRYBE.' : 'Allow SCOUT on TRYBE and MVP reads the brief.'}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-3 text-[12.5px] font-semibold">
                {page?.briefUrl && <a href={page.briefUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1" style={{ color: PURPLE }}><FileText size={12} /> Open the brief document</a>}
                {brandId && <a href={brandPageUrl(brandId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1" style={{ color: PURPLE }}>Open {name} on TRYBE (Creative Brief is on that page)</a>}
              </div>
            </div>
          )}

          {/* What the brand sent: its PDFs and documents, read for the scripts (2026-11-11). */}
          {!pageLoading && brandId && <TrybeBrandDocs brandId={brandId} brandName={name} accent={PURPLE} />}

          {/* The product on hand. */}
          {!pageLoading && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider" style={soft}>Which product do you have on hand?</p>
              {/* TRYBE's own product list not read fresh just now (lib/trybe-public): said, never shown as current. */}
              {page?.productsNote && <p className="mt-1 text-[12px]" style={{ color: AMBER }}>{page.productsNote}</p>}
              {page && page.products.length > 0 ? (
                <div className="mt-1.5 grid gap-2 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
                  {page.products.map((pr) => {
                    const on = chosen === pr.name
                    return (
                      <button key={pr.id || pr.name} onClick={() => { setChosen(pr.name); setOther('') }} aria-pressed={on}
                        className="text-left rounded-xl border p-2 flex items-center gap-2" style={{ borderColor: on ? PURPLE : 'var(--border)', background: on ? 'rgb(var(--brand-rgb) / 0.06)' : 'transparent' }}>
                        {pr.image
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={pr.image} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0 border" style={{ borderColor: 'var(--border)' }} />
                          : <span className="w-10 h-10 rounded-lg shrink-0" style={{ background: 'rgb(var(--brand-rgb) / 0.08)' }} />}
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-semibold leading-snug">{pr.name}</span>
                          {pr.price && <span className="block text-[11.5px]" style={soft}>{pr.price}</span>}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="mt-1 text-[12.5px]" style={soft}>{page ? page.productsNote ? 'No products to pick from yet. Type the one you have below.' : `TRYBE lists no products to promote for ${name}${isAdmin && page.keys ? ` (TRYBE sent: ${page.keys})` : ''}. Type the one you have below.` : 'Type the product you have below.'}</p>
              )}
              <input value={other} onChange={(e) => { setOther(e.target.value); if (e.target.value) setChosen('') }} placeholder={page?.products.length ? 'Or type another product you have' : 'The product you have on hand'}
                className="mt-2 w-full rounded-lg border bg-transparent px-2.5 py-1.5 text-[12.5px]" style={{ borderColor: 'var(--border)', color: 'var(--text)' }} />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void makePlan((other.trim() || chosen).slice(0, 140) || undefined)} disabled={pageLoading || !(other.trim() || chosen)} className={btn} style={{ background: PURPLE, color: '#fff' }}>
              <Clapperboard size={12} /> Write {VIDEO_IDEAS} scripts{(other.trim() || chosen) ? ` for ${(other.trim() || chosen).slice(0, 40)}` : ''}
            </button>
            <button onClick={() => setPicking(false)} className="text-[12px] font-semibold" style={soft}>Cancel</button>
            {!(other.trim() || chosen) && !pageLoading && <span className="text-[12px]" style={soft}>Pick the product you have, so every idea is about it.</span>}
          </div>
        </div>
      )}

      {planning && step && <p className="mt-1.5 inline-flex items-center gap-1" style={soft}><Loader2 size={12} className="animate-spin" /> {step}</p>}
      {shownKept.length > 1 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider" style={soft}>Saved ideas</span>
          {shownKept.map((k) => {
            const on = plan === k.plan
            return (
              <button key={k.id} onClick={() => { setPlan(k.plan); setPlanOpen(true) }} aria-pressed={on} className="rounded-full border px-2.5 py-0.5 text-[12px] font-semibold"
                style={on ? { background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE, borderColor: 'transparent' } : { borderColor: 'var(--border)' }}>
                {k.product || 'The whole brand'} <span className="font-normal" style={soft}>{new Date(k.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
              </button>
            )
          })}
        </div>
      )}
      {planNote && <p className="mt-1.5" style={{ color: planNote.tone === 'ok' ? GREEN : AMBER }}>{planNote.text}</p>}

      {plan && planOpen && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <button onClick={() => void copyText('all', planText(plan, name))} className={btn} style={{ border: '1px solid var(--border)' }}>
              {copiedKey === 'all' ? <Check size={12} /> : <Copy size={12} />} {copiedKey === 'all' ? 'Copied' : 'Copy all'}
            </button>
            <button onClick={() => { if (!printPlan(plan, name)) toast.error('Your browser blocked the print window. Allow pop ups for MVP, or use Copy all.') }} className={btn} style={{ border: '1px solid var(--border)' }}>
              <Printer size={12} /> Print or save as PDF
            </button>
          </div>
          {((plan.wants?.length ?? 0) > 0 || (plan.avoid?.length ?? 0) > 0) && (
            <div className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
              <p className="text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1" style={soft}><FileText size={11} /> What their brief asks for</p>
              {plan.wants && plan.wants.length > 0 && <ul className="mt-1 list-disc pl-4 space-y-0.5">{plan.wants.map((w, i) => <li key={i}>{w}</li>)}</ul>}
              {plan.avoid && plan.avoid.length > 0 && (<>
                <p className="mt-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: AMBER }}>It rules out</p>
                <ul className="mt-0.5 list-disc pl-4 space-y-0.5">{plan.avoid.map((w, i) => <li key={i}>{w}</li>)}</ul>
              </>)}
            </div>
          )}
          {plan.brief === 'link_only' && <p style={{ color: AMBER }}>Their brief is a document MVP cannot open. Open it from the brand page and check these ideas against it.</p>}
          {/* WHAT THE SCRIPTS FOLLOWED (lib/brand-direction; Seb, 2026-12-02): the brief and the chat, how fresh, or that there were none. */}
          {/* Only for sets written since 2026-12-02, which say whether a chat went in (chat: null when none). */}
          {'chat' in plan && (() => {
            const w = planFollowedWords(plan, name)
            return <p className="text-[12px]" style={{ color: w.tone === 'ok' ? GREEN : AMBER }}>{w.text}</p>
          })()}
          {/* WHICH DOCUMENTS THE SCRIPTS FOLLOWED (2026-11-11): named, and any that did not fit whole said. */}
          {plan.brandDocs && plan.brandDocs.length > 0 && (() => {
            const part = plan.brandDocs.filter((d) => !d.whole)
            return <p className="text-[12px]" style={{ color: part.length ? AMBER : GREEN }}>Written following what {name} sent: {plan.brandDocs.map((d) => `\u201C${d.title}\u201D`).join(', ')}.{part.length ? ` Only the first part of ${part.map((d) => `\u201C${d.title}\u201D`).join(', ')} fit, so check the scripts against the rest.` : ''}</p>
          })()}
          {filming && <TrybeFilmIt script={filming} onClose={() => setFilming(null)} />}
          {/* WHO BUYS IT, as the script agent read the buyers, and what it read. */}
          {plan.context && (() => {
            // What came of the context, video by video (Seb, 2026-11-16: "make sure that the context is being actually listened to").
            const k = plan.contextCheck
            const ctx = plan.context.length > 140 ? `${plan.context.slice(0, 140)}...` : plan.context
            if (!k || !k.checked) return <p className="text-[12px]" style={{ color: AMBER }}>Written around your context ({ctx}). MVP could not check each video against it, so read them before you film.</p>
            if (!k.missed.length) return <p className="text-[12px]" style={{ color: GREEN }}>All {k.of} follow your context ({ctx}).{k.fixed ? ` MVP rewrote ${k.fixed} that missed it the first time.` : ''}</p>
            return <p className="text-[12px]" style={{ color: AMBER }}>{k.followed} of {k.of} follow your context ({ctx}). {k.missed.length === 1 ? 'Video' : 'Videos'} {k.missed.join(', ')} still {k.missed.length === 1 ? 'misses' : 'miss'} it after a rewrite: skip {k.missed.length === 1 ? 'it' : 'them'}, or press New scripts for a fresh set.</p>
          })()}
          {plan.buyerReport && <p className="text-[12px]" style={{ color: plan.buyerReport.reviews || plan.buyerReport.critical || plan.buyerReport.customersSay ? GREEN : AMBER }}>{buyerReportWords(plan.buyerReport, SCOUT_AMAZON_REVIEWS_MIN_VERSION)}</p>}
          {plan.buyers && <BuyersCard b={plan.buyers} fromReviews={!!(plan.buyerReport && (plan.buyerReport.reviews || plan.buyerReport.critical || plan.buyerReport.customersSay))} />}
          {savedId && plan.videos && plan.videos.length === 0 && <p className="text-[12.5px]" style={{ color: GREEN }}>Every script in this set is cleared. Press New scripts for a fresh set.</p>}
          {plan.videos && plan.videos.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider" style={soft}>{plan.videos.length} videos, {plan.videos.length} angles{plan.product ? `: ${plan.product}` : ''}</p>
              {/* HOW MANY OPEN WITH A PROVEN OPENER, read from the hooks
                  themselves, so a plan short of them says so. Only on plans
                  made since MVP asked for them (they carry who it is for). */}
              {plan.videos.some((v) => v.who || v.why?.length) && <BuiltOnLine videos={plan.videos} asked={BUILT_ON_VIDEOS} />}
              {plan.videos.some((v) => v.who || v.why?.length) && (() => {
                const n = plan.videos!.filter((v) => v.opener).length
                return <p className="mt-0.5 text-[12px]" style={{ color: n >= OPENER_VIDEOS ? GREEN : AMBER }}>{n === 0 ? 'None of these open with one of your proven openers. Press New scripts to try again.' : `${n} of ${plan.videos!.length} open with one of your proven openers${n < OPENER_VIDEOS ? `, fewer than the ${OPENER_VIDEOS} MVP asked for` : ''}.`}</p>
              })()}
              <ol className="mt-1 space-y-1.5">
                {plan.videos.map((v, i) => (v.who || v.why?.length) && v.say?.length ? (
                  // THE SCRIPT AGENT'S CARD (the same as Video Scripts): scene by scene.
                  <ScriptVideoCard key={i} v={v} n={i + 1} copied={copiedKey === `v${i}`} onCopy={() => void copyText(`v${i}`, ideaText(v, i + 1))}
                    onFilm={() => setFilming({ title: `${i + 1}. ${v.angle || HOOK_STYLE_WORDS[v.style]}`, say: v.say!, broll: v.broll || [], shot: v.shot || null, forBrief: v.forBrief || null, onScreen: v.onScreen || null })}
                    footer={<>
                      {v.forBrief && <p className="mt-1.5 text-[12.5px]" style={{ color: GREEN }}>For the brief: {v.forBrief}</p>}
                      {savedId && <ScriptDoneBar busy={clearing === i} onShot={() => void clearHere(i, 'shot')} onDelete={() => void clearHere(i, 'delete')} />}
                    </>} />
                ) : (
                  <li key={i} className="rounded-lg border px-2.5 py-2" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                    <div className="flex items-start gap-2">
                      <span className="shrink-0 text-[11px] font-bold mt-0.5" style={soft}>{i + 1}</span>
                      <span className="flex-1 min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold">{v.angle || HOOK_STYLE_WORDS[v.style]}</span>
                          <span className="text-[10px] font-bold rounded-full px-1.5 py-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>{HOOK_STYLE_WORDS[v.style]}</span>
                          {v.opener && <span className="text-[10px] font-bold rounded-full px-1.5 py-0.5" style={{ background: GREEN, color: '#fff' }} title="This hook starts with one of MVP's proven openers">Proven opener</span>}
                        </span>
                        {(v.who || v.when) && (
                          <span className="block mt-1 text-[12.5px]">
                            <Target size={12} className="inline -mt-0.5 mr-1" style={{ color: PURPLE }} />
                            <b>For</b> {v.who || 'the buyer'}{v.when ? <>, <b>when</b> {v.when}</> : null}
                          </span>
                        )}
                        {v.say?.length ? (<>
                          {/* THE WORDS TO SAY (Seb, 2026-10-22): one short line at a
                              time, so each is memorized, filmed, then the next. */}
                          {v.onScreen && (
                            <span className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              <span className="text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1" style={soft}><Type size={11} /> On screen, first 2 seconds</span>
                              <span className="rounded-md px-2 py-0.5 text-[13px] font-extrabold" style={{ background: '#FFFFFF', color: '#0B1416', border: '1px solid var(--border)', boxShadow: '0 1px 2px rgb(0 0 0 / 0.12)' }}>{v.onScreen}</span>
                            </span>
                          )}
                          <span className="block mt-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: PURPLE }}>Say, one line at a time</span>
                          <ol className="mt-1 space-y-1">
                            {v.say.map((l, j) => (
                              <li key={j} className="flex items-start gap-2">
                                <span className="shrink-0 w-5 h-5 rounded-full inline-flex items-center justify-center text-[10.5px] font-bold" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>{j + 1}</span>
                                <span className="text-[14px] leading-snug font-medium">&ldquo;{l}&rdquo;</span>
                              </li>
                            ))}
                          </ol>
                          {v.broll && v.broll.length > 0 && (<>
                            <span className="block mt-2 text-[11px] font-bold uppercase tracking-wider" style={soft}>B-roll to film</span>
                            <ul className="mt-0.5 list-disc pl-5 space-y-0.5">{v.broll.map((b, j) => <li key={j}>{b}</li>)}</ul>
                          </>)}
                          {v.shot && <span className="block mt-1" style={soft}>First 2 seconds: {v.shot}</span>}
                          <WhyThisHook v={v} />
                        </>) : (<>
                          <span className="block mt-0.5"><b>Hook:</b> {v.hook}</span>
                          {v.shot && <span className="block" style={soft}>First 2 seconds: {v.shot}</span>}
                          <ol className="mt-1 list-decimal pl-4 space-y-0.5">{v.beats.map((b, j) => <li key={j}>{b}</li>)}</ol>
                          {v.cta && <span className="block mt-0.5"><b>Close:</b> {v.cta}</span>}
                          {i === 0 && <span className="block mt-1" style={{ color: AMBER }}>These ideas are from before scripts. Press New scripts for the words to say, line by line, and the B-roll for each video.</span>}
                        </>)}
                        {v.forBrief && <span className="block mt-0.5" style={{ color: GREEN }}>For the brief: {v.forBrief}</span>}
                      </span>
                      <span className="shrink-0 flex flex-col items-end gap-1.5">
                        {/* FILM IT: the script opened for filming, a line at a time. */}
                        {v.say?.length ? (
                          <button onClick={() => setFilming({ title: `${i + 1}. ${v.angle || HOOK_STYLE_WORDS[v.style]}`, say: v.say!, broll: v.broll || [], shot: v.shot || null, forBrief: v.forBrief || null, onScreen: v.onScreen || null })}
                            className="inline-flex items-center gap-1 text-[11px] font-bold rounded-full px-2.5 py-1" style={{ background: 'var(--accent)', color: '#fff' }} title="Open the script for filming: one line at a time, big, then the B-roll to tick off">
                            <Clapperboard size={12} /> Film it
                          </button>
                        ) : null}
                        <button onClick={() => void copyText(`v${i}`, ideaText(v, i + 1))} className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: PURPLE }} title={v.say?.length ? "Copy this video's script and B-roll" : "Copy this video's plan"}>
                          {copiedKey === `v${i}` ? <Check size={12} /> : <Copy size={12} />} {copiedKey === `v${i}` ? 'Copied' : 'Copy'}
                        </button>
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div>
            {!scripted && <>
              <p className="text-[11px] font-bold uppercase tracking-wider" style={soft}>One body, many hooks{plan.product ? `: ${plan.product}` : ''}</p>
              <p className="mt-1 text-[13px]">{plan.body}</p>
            </>}
            {plan.onSale && plan.onSale.length > 0
              ? <p className="mt-1" style={{ color: GREEN }}>On sale on their store now: {plan.onSale.slice(0, 3).join(', ')}</p>
              : <p className="mt-1" style={soft}>Nothing marked down on their store right now, so no sale line is offered.</p>}
          </div>
          {!plan.videos?.length && <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={soft}>Hooks: film the body once, swap the first 2 seconds</p>
            <ol className="mt-1 space-y-1.5">
              {plan.hooks.map((h, i) => (
                <li key={i} className="flex items-start gap-2 rounded-lg border px-2.5 py-1.5" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                  <span className="shrink-0 text-[10px] font-bold rounded-full px-1.5 py-0.5 mt-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>{HOOK_STYLE_WORDS[h.style]}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-semibold">{h.line}</span>
                    {h.shot && <span className="block" style={soft}>{h.shot}</span>}
                  </span>
                  <button onClick={() => void copy(i)} className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: PURPLE }} title="Copy hook, body and call to action as one script">
                    {copied === i ? <Check size={12} /> : <Copy size={12} />} {copied === i ? 'Copied' : 'Script'}
                  </button>
                </li>
              ))}
            </ol>
          </div>}
          {!scripted && plan.ctas.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider" style={soft}>Calls to action</p>
              <ul className="mt-1 space-y-0.5">{plan.ctas.map((c, i) => <li key={i}>{c.line}</li>)}</ul>
            </div>
          )}
          {!scripted && (plan.funnel.top || plan.funnel.middle || plan.funnel.bottom) && <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={soft}>One video per stage</p>
            <ul className="mt-1 space-y-0.5">
              {plan.funnel.top && <li><b>New to the problem:</b> {plan.funnel.top}</li>}
              {plan.funnel.middle && <li><b>Comparing:</b> {plan.funnel.middle}</li>}
              {plan.funnel.bottom && <li><b>Ready to buy:</b> {plan.funnel.bottom}</li>}
            </ul>
          </div>}
          <button onClick={() => (sampleId ? void makePlan() : void startPick())} disabled={planning} className={btn} style={{ border: '1px solid var(--border)' }}>
            {planning ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />} New scripts{winnerWords.length ? ' from their winners' : ''}
          </button>
        </div>
      )}
    </div>
  )
}

