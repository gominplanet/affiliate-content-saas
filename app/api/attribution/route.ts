// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ATTRIBUTION CHECK (lib/attribution-check; Seb, 2026-12-15): how each brand
// the member works with counts their sales. MVP drafts the question, the
// member sends it (MVP never sends), and this keeps what was sent, the
// follow-ups and the answers, and pools the answers' facts across members.
//
//   POST { action: 'view', brands? }        the member's programs, with Ad Watch's facts and pooled answers
//   POST { action: 'sent', programId, kind, trigger, text, channel }
//   POST { action: 'followed-up', requestId }
//   POST { action: 'dismiss', requestId }
//   POST { action: 'read-reply', programId, text }   one AI read of the brand's reply, not saved
//   POST { action: 'answer', programId, ... }        the member's confirmed fields, saved
//   POST { action: 'settings', share }
//   POST { action: 'deal-answer', programId, kind, ... }  the brand's answer about an own ad set or a retainer (lib/brand-deals)
//   POST { action: 'not-now', programId, kind }       the member put off an ad set or retainer ask
//
// The brand programs are shared by every member; answers are shared only as
// facts about the brand, and only when the member leaves sharing on.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview, canUseTrybePreview } from '@/lib/labs-preview'
import { trybePlanStateFor } from '@/lib/trybe-plan-server'
import { plusCountWindow, PAID_REPLY_READS_MONTHLY, TRIAL_REPLY_READS, TRYBE_PLAN_NAME } from '@/lib/trybe-plan'
import { createAnthropicClient } from '@/lib/anthropic'
import { recordUsageNow, usageFromAnthropic } from '@/lib/ai-usage'
import { spendGate } from '@/lib/ai-spend'
import { brandKeyOf, linkHidden } from '@/lib/ad-watch'
import {
  DEAL_KINDS, REPLY_SYSTEM, checkReplyRead, isDealKind, nextFollowUpAt, normKey, parseListing, pooledFacts, ruleRead, waitingOf,
  type AdFacts, type Answer, type DealKind, type Model, type PayBasis, type Pooled, type ReqKind, type Request as AskRequest, type Store,
} from '@/lib/attribution-check'
import { salesCountedBy, type SalesCountedBy } from '@/lib/trybe-pay'
import { pooledAdSet, type Campaign, type DealAnswer, type OwnAdSet, type PooledAdSet, type RetainerSaid } from '@/lib/brand-deals'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Db = ReturnType<typeof createAdminClient>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const anyDb = (db: Db) => db as any
type DbErr = { message?: string; code?: string } | null | undefined

const NOT_SET_UP = 'Attribution Check needs a database update first: run migration 494 (attribution_check) in Supabase.'
const DEALS_NOT_SET_UP = 'Saving a brand’s answer about ad sets and retainers needs a database update first: run migration 496 (brand_deal_answers) in Supabase.'
const dealsMissing = (e: DbErr) => !!e && (e.code === '42P01' || (/brand_deal_answers/.test(String(e.message || '')) && /does not exist|schema cache/i.test(String(e.message || ''))))
const missingTable = (e: DbErr) => !!e && (e.code === '42P01' || (/brand_programs|attribution_/.test(String(e.message || '')) && /does not exist|schema cache/i.test(String(e.message || ''))))
const dbError = (e: DbErr) => NextResponse.json({ error: missingTable(e) ? NOT_SET_UP : (e?.message || 'database error') }, { status: missingTable(e) ? 503 : 500 })
const READ_MODEL = 'claude-opus-5-5'
const KINDS: ReqKind[] = ['first', 'confirm', 'window', 'gap', 'store', 'ad_spend', 'reconfirm']
const MODELS: Model[] = ['trybe', 'platform', 'not_applicable', 'unknown', 'no_clear_answer']
// Every basis lib/attribution-check knows, "a fee per click" included (a member's
// pick or an AI read of it was dropped before; overnight audit, 2026-12-20).
const BASES: PayBasis[] = ['pct_of_sales_or_gmv', 'ad_spend', 'per_submission', 'per_click', 'flat_fee', 'mixed', 'unknown']
const CHANNELS = ['trybe', 'email', 'group', 'other']
const CAMPAIGNS: Campaign[] = ['abo', 'cbo', 'both', 'unknown']
const OWN: OwnAdSet[] = ['yes', 'later', 'no', 'unknown']
const RETAINERS: RetainerSaid[] = ['yes', 'maybe', 'no', 'unknown']
/** The attribution question's lane, and the ad set and retainer lane: one open message in each at a brand. */
const laneOf = (k: string): string[] => (isDealKind(k) ? DEAL_KINDS : KINDS)

async function who() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth) return { error: auth.error }
  const db = createAdminClient()
  const { data } = await (createAdminClient() as any).from('integrations').select('tier').eq('user_id', auth.ownerId).maybeSingle()
  const tier = String(data?.tier || 'free')
  if (!canUseTrybePreview('attribution_check', tier)) return { error: NextResponse.json({ error: 'Attribution Check is not open on your plan yet.' }, { status: 403 }) }
  return { ownerId: auth.ownerId as string, db, tier }
}

const s = (v: unknown, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null)

type ProgramDb = { id: string; brand_key: string; program_key: string; brand_id: string | null; brand_name: string; name: string | null; pay_basis: string; rates_raw: string | null }
type AnswerDb = { id: string; brand_program_id: string; user_id: string; attribution_model: string; pay_basis: string | null; platform_window_raw: string | null; click_days: number | null; view_days: number | null; engaged_view: boolean | null; channels: string[] | null; stores: unknown; quote: string | null; answered_at: string; superseded_by: string | null; shared: boolean }
type RequestDb = { id: string; brand_program_id: string; brand_key: string; kind: string; trigger: string | null; draft_text: string; status: string; channel: string | null; created_at: string; sent_at: string | null; last_sent_at: string | null; follow_ups: number }
type DealDb = { id: string; user_id: string; brand_key: string; kind: string; campaign: string; own_ad_set: string; videos_min: number | null; videos_max: number | null; retainer: string; videos_per_month: number | null; quote: string | null; answered_at: string; superseded_by: string | null; shared: boolean }
const DEAL_COLS = 'id, user_id, brand_key, kind, campaign, own_ad_set, videos_min, videos_max, retainer, videos_per_month, quote, answered_at, superseded_by, shared'
/** A deal answer; another member's carries only the facts about the brand (no quote). */
const toDeal = (d: DealDb, mine: boolean): DealAnswer => ({
  id: d.id, memberId: mine ? undefined : d.user_id, kind: d.kind === 'retainer' ? 'retainer' : 'ad_set',
  campaign: CAMPAIGNS.includes(d.campaign as Campaign) ? d.campaign as Campaign : 'unknown',
  ownAdSet: OWN.includes(d.own_ad_set as OwnAdSet) ? d.own_ad_set as OwnAdSet : 'unknown',
  videosMin: d.videos_min, videosMax: d.videos_max,
  retainer: mine && RETAINERS.includes(d.retainer as RetainerSaid) ? d.retainer as RetainerSaid : 'unknown',
  videosPerMonth: mine ? d.videos_per_month : null, quote: mine ? d.quote : null,
  answeredAt: d.answered_at, supersededBy: d.superseded_by, shared: d.shared,
})

const storesOf = (v: unknown): Store[] => (Array.isArray(v) ? v : []).flatMap((x) => {
  if (!x || typeof x !== 'object') return []
  const r = x as Record<string, unknown>
  const domain = s(r.domain, 120).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return []
  return [{ domain, connected: r.connected === 'yes' || r.connected === 'no' ? r.connected : 'unknown', note: s(r.note, 200) || null } as Store]
}).slice(0, 12)

const toAnswer = (a: AnswerDb, withMember: boolean): Answer => ({
  id: a.id, memberId: withMember ? a.user_id : undefined,
  model: (MODELS.includes(a.attribution_model as Model) ? a.attribution_model : 'unknown') as Model,
  basis: BASES.includes(a.pay_basis as PayBasis) ? a.pay_basis as PayBasis : null,
  window: a.click_days != null || a.view_days != null || a.engaged_view != null || a.platform_window_raw ? { raw: a.platform_window_raw || '', clickDays: a.click_days, viewDays: a.view_days, engagedView: a.engaged_view } : null,
  channels: a.channels ?? [], stores: storesOf(a.stores), quote: a.quote, answeredAt: a.answered_at, supersededBy: a.superseded_by, shared: a.shared,
})
const toRequest = (r: RequestDb, programKey: string): AskRequest & { id: string; programId: string; text: string; channel: string | null; trigger: string | null } => ({
  id: r.id, programId: r.brand_program_id, brandKey: r.brand_key, programKey, kind: isDealKind(r.kind) ? r.kind : (KINDS.includes(r.kind as ReqKind) ? r.kind : 'first') as ReqKind,
  status: (['drafted', 'sent', 'answered', 'no_answer', 'dismissed'].includes(r.status) ? r.status : 'sent') as AskRequest['status'],
  sentAt: r.sent_at, lastSentAt: r.last_sent_at, followUps: r.follow_ups ?? 0, createdAt: r.created_at, text: r.draft_text, channel: r.channel, trigger: r.trigger,
})

/** A program, created when first seen; its listing kept fresh. */
async function upsertProgram(db: Db, p: { brandKey: string; programKey: string; brandId: string | null; brandName: string; name: string | null; listing: string | null }): Promise<{ row: ProgramDb | null; error: DbErr }> {
  const parsed = parseListing(p.listing)
  // SHARED BY EVERY MEMBER, SO NEVER BLANKED: a view with no pay words for the
  // brand (MVP's copy had none to hand) keeps the listing already there and
  // only refreshes the names (overnight audit, 2026-12-20).
  const pay = p.listing && p.listing.trim() ? {
    pay_basis: parsed.basis, rates_raw: p.listing,
    rates: { pct: parsed.pct, perSubmission: parsed.perSubmission, flatFee: parsed.flatFee, adSpendPct: parsed.adSpendPct, perOrder: parsed.perOrder, hint: parsed.hint },
  } : {}
  const row = {
    brand_key: p.brandKey, program_key: p.programKey, brand_id: p.brandId, brand_name: p.brandName, name: p.name,
    updated_at: new Date().toISOString(), ...pay,
  }
  const { data, error } = await anyDb(db).from('brand_programs').upsert(row, { onConflict: 'brand_key,program_key' }).select('id, brand_key, program_key, brand_id, brand_name, name, pay_basis, rates_raw').maybeSingle()
  return { row: data as ProgramDb | null, error }
}

type BrandIn = { id: string; name: string; programs: string[]; enrolledAt: string | null; submitted: number | null; approved: number | null }
const brandsIn = (v: unknown): BrandIn[] | null => (Array.isArray(v) ? v.slice(0, 400).flatMap((b) => {
  if (!b || typeof b !== 'object') return []
  const r = b as Record<string, unknown>
  const id = s(r.id, 80), name = s(r.name, 120)
  if (!name) return []
  return [{ id, name, programs: (Array.isArray(r.programs) ? r.programs : []).map((x) => s(x, 120)).filter(Boolean).slice(0, 6), enrolledAt: s(r.enrolledAt, 40) || null, submitted: typeof r.submitted === 'number' ? r.submitted : null, approved: int(r.approved, 0, 100_000) }]
}) : null)

/** Every row a query matches, a page of 1,000 at a time: the database answers
 *  at most 1,000 rows a read whatever .limit() asks (overnight audit,
 *  2026-12-20). Stops at `max`. The query must be ordered for stable pages. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function allPages<T>(make: () => any, max = 20_000): Promise<{ data: T[]; error: DbErr }> {
  const out: T[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await make().range(from, from + 999)
    if (error) return { data: out, error }
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) break
  }
  return { data: out, error: null }
}

async function view(db: Db, ownerId: string, brands: BrandIn[] | null) {
  const now = Date.now()
  const [settingsQ, awBrandsQ, awAdsQ, myReqQ, myAnsQ] = await Promise.all([
    anyDb(db).from('attribution_settings').select('share').eq('user_id', ownerId).maybeSingle(),
    anyDb(db).from('ad_watch_brands').select('brand_key, brand_id, name, other_advertisers, not_connected, pays_on_spend').eq('user_id', ownerId).limit(1000),
    allPages(() => anyDb(db).from('ad_watch_ads').select('id, brand_key, kind, rule, started_on, stopped_on, landing_domain, trybe_video_id').eq('user_id', ownerId).not('rule', 'is', null).is('stopped_on', null).order('id', { ascending: true })),
    anyDb(db).from('attribution_requests').select('id, brand_program_id, brand_key, kind, trigger, draft_text, status, channel, created_at, sent_at, last_sent_at, follow_ups').eq('user_id', ownerId).order('created_at', { ascending: false }).limit(1000),
    allPages<AnswerDb>(() => anyDb(db).from('attribution_answers').select('id, brand_program_id, user_id, attribution_model, pay_basis, platform_window_raw, click_days, view_days, engaged_view, channels, stores, quote, answered_at, superseded_by, shared').eq('user_id', ownerId).order('answered_at', { ascending: false }).order('id', { ascending: true })),
  ])
  if (settingsQ.error) return { error: settingsQ.error }
  if (myReqQ.error) return { error: myReqQ.error }
  if (myAnsQ.error) return { error: myAnsQ.error }
  // Ad Watch's tables may not be there yet: then there are no ad facts, nothing else changes.
  const awBrands = (awBrandsQ.error ? [] : awBrandsQ.data ?? []) as Array<{ brand_key: string; brand_id: string | null; name: string; other_advertisers: unknown; not_connected: boolean; pays_on_spend: boolean }>
  const awAds = (awAdsQ.error ? [] : awAdsQ.data ?? []) as Array<{ brand_key: string; kind: string; rule: string | null; started_on: string | null; landing_domain: string | null; trybe_video_id: string | null }>

  // The brands: those Trybe says the member works with, else those Ad Watch knows.
  const want = new Map<string, { brandKey: string; brandId: string | null; brandName: string; programs: Array<string | null>; joinedAt: string | null; submitted: number | null; approved: number | null }>()
  for (const b of brands ?? []) {
    const key = brandKeyOf({ brandId: b.id || null, name: b.name })
    want.set(key, { brandKey: key, brandId: b.id || null, brandName: b.name, programs: b.programs.length ? b.programs : [null], joinedAt: b.enrolledAt, submitted: b.submitted, approved: b.approved })
  }
  for (const b of awBrands) if (!want.has(b.brand_key)) want.set(b.brand_key, { brandKey: b.brand_key, brandId: b.brand_id, brandName: b.name, programs: [null], joinedAt: null, submitted: null, approved: null })

  // Listings and words from MVP's shared copy of Trybe (the same for every
  // member, one row a brand, kept fresh by each collection). It was read from
  // members' own brand rows, which hold one row per member: past 1,000 rows
  // some brands got none, and old pay words came back (overnight audit,
  // 2026-12-20). The member's own row fills a brand the shared copy lacks.
  const ids = Array.from(want.values()).map((w) => w.brandId).filter((x): x is string => !!x)
  const listing = new Map<string, { pay: string | null; words: string }>()
  const take = (r: { brand_id: string; pay_text: string | null; categories: string[] | null; about: string | null; site_products: string[] | null }) => {
    if (listing.get(r.brand_id)?.pay) return
    listing.set(r.brand_id, { pay: r.pay_text, words: [...(r.categories ?? []), r.about ?? '', ...(Array.isArray(r.site_products) ? r.site_products : []).slice(0, 12)].join(' ').slice(0, 2000) })
  }
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await anyDb(db).from('trybe_directory').select('brand_id, pay_text, categories, about, site_products').in('brand_id', ids.slice(i, i + 200))
    for (const r of (data ?? []) as Parameters<typeof take>[0][]) take(r)
  }
  const missingIds = ids.filter((id) => !listing.get(id)?.pay)
  for (let i = 0; i < missingIds.length; i += 200) {
    const { data } = await anyDb(db).from('trybe_brands').select('brand_id, pay_text, categories, about, site_products').eq('user_id', ownerId).in('brand_id', missingIds.slice(i, i + 200))
    for (const r of (data ?? []) as Parameters<typeof take>[0][]) take(r)
  }
  // Who counts each brand's sales, Trybe or Meta, from its pay rule in MVP's
  // copy of TRYBE's brand list (lib/trybe-pay salesCountedBy). Only the rules
  // and the offer's name are read. A read that fails leaves it unknown.
  const counted = new Map<string, { by: SalesCountedBy | null; program: string }>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await anyDb(db).from('trybe_directory').select('brand_id, rules:raw->program->rules, offer:raw->program->>name').in('brand_id', ids.slice(i, i + 200))
    if (error) break
    for (const r of (data ?? []) as Array<{ brand_id: string; rules: unknown; offer: string | null }>) counted.set(r.brand_id, { by: salesCountedBy(r.rules), program: normKey(r.offer ?? '') })
  }

  const programs: Array<ProgramDb & { joinedAt: string | null; submitted: number | null; approved: number | null; words: string; trybeCounts: SalesCountedBy | null }> = []
  for (const w of want.values()) {
    for (const name of w.programs.slice(0, 4)) {
      const l = w.brandId ? listing.get(w.brandId) : undefined
      const up = await upsertProgram(db, { brandKey: w.brandKey, programKey: normKey(name ?? ''), brandId: w.brandId, brandName: w.brandName, name, listing: l?.pay ?? null })
      if (up.error) return { error: up.error }
      // The rule is the brand's listed offer: the member's when they are in
      // one program there, or in the one of that name.
      const c = w.brandId ? counted.get(w.brandId) : undefined
      const trybeCounts = c && (w.programs.length <= 1 || (!!c.program && normKey(name ?? '') === c.program)) ? c.by : null
      if (up.row) programs.push({ ...up.row, joinedAt: w.joinedAt, submitted: w.submitted, approved: w.approved, words: l?.words ?? '', trybeCounts })
    }
  }
  // Programs the member asked about that Trybe no longer lists stay too.
  const known = new Set(programs.map((p) => p.id))
  const extra = Array.from(new Set([...(myReqQ.data ?? []).map((r: RequestDb) => r.brand_program_id), ...(myAnsQ.data ?? []).map((a: AnswerDb) => a.brand_program_id)])).filter((id) => !known.has(id))
  if (extra.length) {
    const { data, error } = await anyDb(db).from('brand_programs').select('id, brand_key, program_key, brand_id, brand_name, name, pay_basis, rates_raw').in('id', extra.slice(0, 500))
    if (error) return { error }
    for (const p of (data ?? []) as ProgramDb[]) programs.push({ ...p, joinedAt: null, submitted: null, approved: null, words: '', trybeCounts: null })
  }

  // Everyone's shared answers for these programs: pooled here, so no member id leaves the server.
  const pooledBy = new Map<string, Pooled | null>()
  const pids = programs.map((p) => p.id)
  const shared: AnswerDb[] = []
  for (let i = 0; i < pids.length; i += 200) {
    const { data, error } = await allPages<AnswerDb>(() => anyDb(db).from('attribution_answers').select('id, brand_program_id, user_id, attribution_model, pay_basis, platform_window_raw, click_days, view_days, engaged_view, channels, stores, quote, answered_at, superseded_by, shared').in('brand_program_id', pids.slice(i, i + 200)).is('superseded_by', null).eq('shared', true).order('id', { ascending: true }))
    if (error) return { error }
    shared.push(...((data ?? []) as AnswerDb[]))
  }
  for (const p of programs) pooledBy.set(p.id, pooledFacts(shared.filter((a) => a.brand_program_id === p.id).map((a) => toAnswer(a, true)), now))

  // A question unanswered after two follow-ups is marked so, once.
  const reqs = (myReqQ.data ?? []) as RequestDb[]
  const keyOf = new Map(programs.map((p) => [p.id, p.program_key]))
  for (const r of reqs) {
    if (r.status !== 'sent') continue
    if (waitingOf(toRequest(r, ''), now).state === 'no_answer') {
      r.status = 'no_answer'
      await anyDb(db).from('attribution_requests').update({ status: 'no_answer', closed_at: new Date(now).toISOString() }).eq('id', r.id).eq('user_id', ownerId)
    }
  }

  // Own ad set and retainer answers (lib/brand-deals): the member's own, and
  // other members' shared ad set facts pooled here, so no member id or quote
  // leaves the server. Before migration 496 there are none, said so.
  const brandKeys = Array.from(new Set(programs.map((p) => p.brand_key)))
  const mineDeals: DealDb[] = []
  const sharedDeals: DealDb[] = []
  let dealsReady = true
  {
    const q = await allPages<DealDb>(() => anyDb(db).from('brand_deal_answers').select(DEAL_COLS).eq('user_id', ownerId).order('answered_at', { ascending: false }).order('id', { ascending: true }))
    if (q.error) { if (dealsMissing(q.error)) dealsReady = false; else return { error: q.error } }
    else mineDeals.push(...((q.data ?? []) as DealDb[]))
    for (let i = 0; dealsReady && i < brandKeys.length; i += 200) {
      const { data, error } = await allPages<DealDb>(() => anyDb(db).from('brand_deal_answers').select(DEAL_COLS).in('brand_key', brandKeys.slice(i, i + 200)).eq('kind', 'ad_set').eq('shared', true).is('superseded_by', null).neq('user_id', ownerId).order('id', { ascending: true }))
      if (error) return { error }
      sharedDeals.push(...((data ?? []) as DealDb[]))
    }
  }
  const dealsBy = (brandKey: string): { mine: DealAnswer[]; pooled: PooledAdSet | null } => {
    const mine = mineDeals.filter((d) => d.brand_key === brandKey).map((d) => toDeal(d, true))
    const others = sharedDeals.filter((d) => d.brand_key === brandKey).map((d) => toDeal(d, false))
    // The member's own shared answer counts once among everyone's.
    const own = mine.filter((d) => d.kind === 'ad_set' && d.shared && !d.supersededBy).map((d) => ({ ...d, memberId: 'me' }))
    return { mine, pooled: pooledAdSet([...others, ...own]) }
  }

  const adsBy = (brandKey: string): AdFacts | null => {
    const b = awBrands.find((x) => x.brand_key === brandKey)
    const here = awAds.filter((a) => a.brand_key === brandKey)
    if (!b && !here.length) return null
    const starts = here.map((a) => a.started_on).filter((x): x is string => !!x).sort()
    const others = Array.isArray(b?.other_advertisers) ? (b!.other_advertisers as Array<{ name?: unknown }>).map((o) => s(o?.name, 80)).filter(Boolean) : []
    return {
      active: here.length, firstStart: starts[0] ?? null,
      // A link MVP could not see (none on the card, or a short link) is not known to lack the ID.
      withoutId: here.filter((a) => a.kind === 'partnership-mine' && !a.trybe_video_id && !linkHidden(a.landing_domain)).length,
      domains: Array.from(new Set(here.map((a) => (a.landing_domain || '').toLowerCase()).filter(Boolean))).slice(0, 8),
      otherPages: others.slice(0, 6), notConnected: !!b?.not_connected, paysOnSpend: !!b?.pays_on_spend,
    }
  }

  return {
    share: settingsQ.data?.share !== false,
    dealsReady,
    programs: programs.map((p) => ({
      programId: p.id, brandKey: p.brand_key, brandId: p.brand_id, brandName: p.brand_name, programKey: p.program_key, programName: p.name,
      listingText: p.rates_raw, joinedAt: p.joinedAt, submitted: p.submitted, approved: p.approved, words: p.words, trybeCounts: p.trybeCounts,
      ads: adsBy(p.brand_key),
      mine: ((myAnsQ.data ?? []) as AnswerDb[]).filter((a) => a.brand_program_id === p.id).map((a) => toAnswer(a, false)),
      requests: reqs.filter((r) => r.brand_program_id === p.id).map((r) => toRequest(r, keyOf.get(r.brand_program_id) ?? '')),
      pooled: pooledBy.get(p.id) ?? null,
      deals: dealsBy(p.brand_key),
    })),
  }
}

export async function POST(request: Request) {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId, tier } = w
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const action = String(body.action || '')
  const now = new Date().toISOString()

  if (action === 'view') {
    const v = await view(db, ownerId, brandsIn(body.brands))
    if ('error' in v) return dbError(v.error)
    return NextResponse.json(v)
  }

  const programOf = async (id: unknown) => {
    const { data, error } = await anyDb(db).from('brand_programs').select('id, brand_key, program_key, brand_id, brand_name, name, pay_basis, rates_raw').eq('id', s(id, 60)).maybeSingle()
    return { program: data as ProgramDb | null, error }
  }

  if (action === 'sent') {
    const { program, error } = await programOf(body.programId)
    if (error) return dbError(error)
    if (!program) return NextResponse.json({ error: 'That brand program is not known.' }, { status: 404 })
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : ''
    if (!text) return NextResponse.json({ error: 'The message is empty.' }, { status: 400 })
    const kind: ReqKind | DealKind = isDealKind(body.kind) ? body.kind : KINDS.includes(body.kind as ReqKind) ? body.kind as ReqKind : 'first'
    // One message per brand at a time in each lane: the attribution question,
    // and the ad set or retainer ask.
    const { data: open, error: oErr } = await anyDb(db).from('attribution_requests').select('id').eq('user_id', ownerId).eq('brand_key', program.brand_key).in('kind', laneOf(kind)).in('status', ['drafted', 'sent']).limit(1)
    if (oErr) return dbError(oErr)
    if ((open ?? []).length) return NextResponse.json({ error: isDealKind(kind) ? `Your ask about an own ad set or a retainer at ${program.brand_name} is still waiting for a reply. Record the answer or close it first.` : `A question to ${program.brand_name} is already waiting for a reply. Record the answer or close it first.` }, { status: 409 })
    const at = Date.now()
    const row = {
      user_id: ownerId, brand_program_id: program.id, brand_key: program.brand_key, kind, trigger: s(body.trigger, 40) || null, draft_text: text,
      status: 'sent', channel: CHANNELS.includes(String(body.channel)) ? String(body.channel) : null,
      sent_at: now, last_sent_at: now, follow_ups: 0, next_follow_up_at: nextFollowUpAt(0, at),
    }
    const { data, error: iErr } = await anyDb(db).from('attribution_requests').insert(row).select('id').maybeSingle()
    if (iErr) return dbError(iErr)
    return NextResponse.json({ ok: true, id: data?.id ?? null })
  }

  if (action === 'followed-up' || action === 'dismiss') {
    const id = s(body.requestId, 60)
    const { data: r, error } = await anyDb(db).from('attribution_requests').select('id, follow_ups, status').eq('id', id).eq('user_id', ownerId).maybeSingle()
    if (error) return dbError(error)
    if (!r) return NextResponse.json({ error: 'That question is not known.' }, { status: 404 })
    if (action === 'dismiss') {
      const { error: uErr } = await anyDb(db).from('attribution_requests').update({ status: 'dismissed', closed_at: now }).eq('id', id).eq('user_id', ownerId)
      return uErr ? dbError(uErr) : NextResponse.json({ ok: true })
    }
    if (r.status !== 'sent') return NextResponse.json({ error: 'That question is no longer waiting for a reply.' }, { status: 409 })
    if ((r.follow_ups ?? 0) >= 2) return NextResponse.json({ error: 'Two follow-ups were already sent.' }, { status: 409 })
    const after = (r.follow_ups ?? 0) + 1
    const { error: uErr } = await anyDb(db).from('attribution_requests').update({ follow_ups: after, last_sent_at: now, next_follow_up_at: nextFollowUpAt(after, Date.now()) }).eq('id', id).eq('user_id', ownerId)
    return uErr ? dbError(uErr) : NextResponse.json({ ok: true, followUps: after })
  }

  if (action === 'read-reply') {
    const { program, error } = await programOf(body.programId)
    if (error) return dbError(error)
    if (!program) return NextResponse.json({ error: 'That brand program is not known.' }, { status: 404 })
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 6000) : ''
    if (text.length < 2) return NextResponse.json({ error: 'Paste the brand’s reply first.' }, { status: 400 })
    let ai: unknown = null
    let how: 'ai' | 'rules' = 'rules'
    let why: string | null = null
    // The AI read is on Pro and TRYBE MVP Plus; TRYBE MVP Free gets MVP's own
    // rules (Seb opened Sales tracking to Free on 2026-12-15), and is told so.
    // TRYBE MVP Plus has PAID_REPLY_READS_MONTHLY a billing month (the free
    // days TRIAL_REPLY_READS), then the rules, said so (2026-12-16: the plan at
    // $39 has a most it can cost). A count that fails spends nothing either.
    const pro = canUsePreview('attribution_check', tier)
    const plus = pro ? null : await trybePlanStateFor(db as Parameters<typeof trybePlanStateFor>[0], ownerId)
    let aiOpen = pro || !!plus?.plan
    // Each why is the reason alone: the page adds ", so MVP read it by simple
    // rules" (components/labs/TrybeAttribution), which these once said twice.
    // On Free it says what Plus gives (lib/trybe-upsell, Seb 2026-12-20).
    if (!aiOpen) why = `The AI read of a brand\u2019s answer comes with ${TRYBE_PLAN_NAME} (${PAID_REPLY_READS_MONTHLY} reads a month)`
    else if (plus?.plan) {
      const monthly = plus.trialing ? TRIAL_REPLY_READS : PAID_REPLY_READS_MONTHLY
      const since = plusCountWindow({ periodStart: plus.periodStart, periodEnd: plus.periodEnd }).startISO
      const { count, error: cErr } = await anyDb(db).from('ai_usage').select('id', { count: 'exact', head: true })
        .eq('user_id', ownerId).eq('feature', 'attribution_reply_read').gte('created_at', since)
      if (cErr) { aiOpen = false; why = 'MVP could not count your AI reads just now' }
      else if ((count ?? 0) >= monthly) { aiOpen = false; why = `You have used the ${monthly} AI reads of brand replies ${plus.trialing ? 'in your free trial' : 'this month'}` }
    }
    // THE MONTH'S AI CEILING applies here too (Pro's, and Plus's that every
    // Plus action counts against; overnight audit, 2026-12-20). Past it, the
    // reply is read by MVP's rules, and the page says why.
    // A failed card is said as one (audit, 2026-12-21): it opens again on
    // payment, not when the allowance resets.
    if (aiOpen) {
      const gate = await spendGate(ownerId, tier)
      if (gate) {
        const said = await gate.clone().json().catch(() => null) as { cap?: string } | null
        aiOpen = false
        why = said?.cap === 'past_due' ? 'Your last MVP payment did not go through, so AI reads are paused until it is paid' : 'MVP has paused AI reads on your account until your allowance resets'
      }
    }
    if (aiOpen) try {
      const msg = await createAnthropicClient().messages.create({
        model: READ_MODEL, max_tokens: 900, system: REPLY_SYSTEM,
        messages: [{ role: 'user', content: `Brand: ${program.brand_name}\nProgram: ${program.name || program.brand_name}\nThe brand's reply, between the markers:\n<<<\n${text}\n>>>` }],
      }, { signal: AbortSignal.timeout(40_000), maxRetries: 0 })
      try { const u = usageFromAnthropic(msg); await recordUsageNow({ userId: ownerId, tier, feature: 'attribution_reply_read', model: READ_MODEL, input: u.input, output: u.output }) } catch { /* best-effort */ }
      const out = msg.content.map((c) => (c.type === 'text' ? c.text : '')).join('')
      const m = /\{[\s\S]*\}/.exec(out)
      ai = m ? JSON.parse(m[0]) : null
      how = ai ? 'ai' : 'rules'
      if (!ai) why = 'The AI read gave no fields'
    } catch (e) {
      why = e instanceof Error && /abort|timeout/i.test(e.name + e.message) ? 'The AI read took too long' : 'The AI read failed'
    }
    const read = ai ? checkReplyRead(ai, text) : ruleRead(text)
    return NextResponse.json({ ok: true, read, how, why })
  }

  if (action === 'answer') {
    const { program, error } = await programOf(body.programId)
    if (error) return dbError(error)
    if (!program) return NextResponse.json({ error: 'That brand program is not known.' }, { status: 404 })
    const model = MODELS.includes(body.model as Model) ? body.model as Model : null
    if (!model) return NextResponse.json({ error: 'Choose how the brand counts sales (or "not known").' }, { status: 400 })
    const { data: st } = await anyDb(db).from('attribution_settings').select('share').eq('user_id', ownerId).maybeSingle()
    const row = {
      brand_program_id: program.id, user_id: ownerId, attribution_model: model,
      pay_basis: BASES.includes(body.basis as PayBasis) ? body.basis : null,
      platform_window_raw: s(body.windowRaw, 120) || null,
      click_days: int(body.clickDays, 0, 90), view_days: int(body.viewDays, 0, 90), engaged_view: typeof body.engagedView === 'boolean' ? body.engagedView : null,
      channels: (Array.isArray(body.channels) ? body.channels : []).map((c) => s(c, 20)).filter((c) => ['Meta', 'TikTok', 'AppLovin', 'Other'].includes(c)),
      stores: storesOf(body.stores), quote: typeof body.quote === 'string' ? body.quote.trim().slice(0, 1500) || null : null,
      answered_by_role: s(body.role, 60) || null, channel: CHANNELS.includes(String(body.channel)) ? String(body.channel) : null,
      answered_at: /^\d{4}-\d{2}-\d{2}/.test(String(body.answeredAt || '')) ? new Date(String(body.answeredAt)).toISOString() : now,
      shared: st?.share !== false,
    }
    const { data: added, error: aErr } = await anyDb(db).from('attribution_answers').insert(row).select('id').maybeSingle()
    if (aErr) return dbError(aErr)
    // Never overwritten: the older answers are marked superseded by this one.
    const { error: sErr } = await anyDb(db).from('attribution_answers').update({ superseded_by: added?.id }).eq('user_id', ownerId).eq('brand_program_id', program.id).is('superseded_by', null).neq('id', added?.id)
    if (sErr) return dbError(sErr)
    // The question waiting at this brand is answered (not an ad set or retainer ask).
    const { error: rErr } = await anyDb(db).from('attribution_requests').update({ status: 'answered', closed_at: now }).eq('user_id', ownerId).eq('brand_key', program.brand_key).in('kind', KINDS).in('status', ['drafted', 'sent', 'no_answer'])
    if (rErr) return dbError(rErr)
    return NextResponse.json({ ok: true, id: added?.id ?? null, shared: row.shared })
  }

  if (action === 'settings') {
    const share = body.share !== false
    const { error } = await anyDb(db).from('attribution_settings').upsert({ user_id: ownerId, share, updated_at: now }, { onConflict: 'user_id' })
    if (error) return dbError(error)
    const { error: uErr } = await anyDb(db).from('attribution_answers').update({ shared: share }).eq('user_id', ownerId)
    if (uErr) return dbError(uErr)
    // Ad set answers follow the choice; a retainer answer is never shared.
    const { error: dErr } = await anyDb(db).from('brand_deal_answers').update({ shared: share }).eq('user_id', ownerId).eq('kind', 'ad_set')
    if (dErr && !dealsMissing(dErr)) return dbError(dErr)
    return NextResponse.json({ ok: true, share })
  }

  if (action === 'deal-answer') {
    const { program, error } = await programOf(body.programId)
    if (error) return dbError(error)
    if (!program) return NextResponse.json({ error: 'That brand program is not known.' }, { status: 404 })
    const kind: DealKind | null = isDealKind(body.kind) ? body.kind : null
    if (!kind) return NextResponse.json({ error: 'Say whether the answer is about an own ad set or a retainer.' }, { status: 400 })
    const { data: st } = await anyDb(db).from('attribution_settings').select('share').eq('user_id', ownerId).maybeSingle()
    const lo = int(body.videosMin, 1, 1000), hi = int(body.videosMax, 1, 1000)
    const row = {
      user_id: ownerId, brand_key: program.brand_key, brand_name: program.brand_name, kind,
      campaign: kind === 'ad_set' && CAMPAIGNS.includes(body.campaign as Campaign) ? body.campaign : 'unknown',
      own_ad_set: kind === 'ad_set' && OWN.includes(body.ownAdSet as OwnAdSet) ? body.ownAdSet : 'unknown',
      videos_min: kind === 'ad_set' ? lo : null,
      videos_max: kind === 'ad_set' && lo != null && hi != null && hi > lo ? hi : null,
      retainer: kind === 'retainer' && RETAINERS.includes(body.retainer as RetainerSaid) ? body.retainer : 'unknown',
      videos_per_month: kind === 'retainer' ? int(body.videosPerMonth, 1, 1000) : null,
      quote: typeof body.quote === 'string' ? body.quote.trim().slice(0, 1500) || null : null,
      channel: CHANNELS.includes(String(body.channel)) ? String(body.channel) : null,
      answered_at: /^\d{4}-\d{2}-\d{2}/.test(String(body.answeredAt || '')) ? new Date(String(body.answeredAt)).toISOString() : now,
      // A retainer's terms are what the member earns: never shared.
      shared: kind === 'ad_set' && st?.share !== false,
    }
    const { data: added, error: aErr } = await anyDb(db).from('brand_deal_answers').insert(row).select('id').maybeSingle()
    if (aErr) return dealsMissing(aErr) ? NextResponse.json({ error: DEALS_NOT_SET_UP }, { status: 503 }) : dbError(aErr)
    // Never overwritten: the older answers of this kind are marked superseded.
    const { error: sErr } = await anyDb(db).from('brand_deal_answers').update({ superseded_by: added?.id }).eq('user_id', ownerId).eq('brand_key', program.brand_key).eq('kind', kind).is('superseded_by', null).neq('id', added?.id)
    if (sErr) return dbError(sErr)
    const { error: rErr } = await anyDb(db).from('attribution_requests').update({ status: 'answered', closed_at: now }).eq('user_id', ownerId).eq('brand_key', program.brand_key).eq('kind', kind).in('status', ['drafted', 'sent', 'no_answer'])
    if (rErr) return dbError(rErr)
    return NextResponse.json({ ok: true, id: added?.id ?? null, shared: row.shared })
  }

  if (action === 'not-now') {
    const { program, error } = await programOf(body.programId)
    if (error) return dbError(error)
    if (!program) return NextResponse.json({ error: 'That brand program is not known.' }, { status: 404 })
    const kind: DealKind | null = isDealKind(body.kind) ? body.kind : null
    if (!kind) return NextResponse.json({ error: 'Only an ad set or retainer ask can be put off.' }, { status: 400 })
    // Kept as a closed ask, so it is not offered again for a while (lib/brand-deals NOT_NOW_DAYS).
    const { error: iErr } = await anyDb(db).from('attribution_requests').insert({
      user_id: ownerId, brand_program_id: program.id, brand_key: program.brand_key, kind, trigger: s(body.trigger, 40) || null,
      draft_text: '(not sent: put off)', status: 'dismissed', closed_at: now,
    })
    return iErr ? dbError(iErr) : NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
