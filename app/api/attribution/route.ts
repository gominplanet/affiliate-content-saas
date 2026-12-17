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
//
// The brand programs are shared by every member; answers are shared only as
// facts about the brand, and only when the member leaves sharing on.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview, canUseTrybePreview } from '@/lib/labs-preview'
import { trybePlanStateFor } from '@/lib/trybe-plan-server'
import { plusCountWindow, PAID_REPLY_READS_MONTHLY, TRIAL_REPLY_READS } from '@/lib/trybe-plan'
import { createAnthropicClient } from '@/lib/anthropic'
import { recordUsage, usageFromAnthropic } from '@/lib/ai-usage'
import { brandKeyOf, linkHidden } from '@/lib/ad-watch'
import {
  REPLY_SYSTEM, checkReplyRead, nextFollowUpAt, normKey, parseListing, pooledFacts, ruleRead, waitingOf,
  type AdFacts, type Answer, type Model, type PayBasis, type Pooled, type ReqKind, type Request as AskRequest, type Store,
} from '@/lib/attribution-check'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Db = ReturnType<typeof createAdminClient>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const anyDb = (db: Db) => db as any
type DbErr = { message?: string; code?: string } | null | undefined

const NOT_SET_UP = 'Attribution Check needs a database update first: run migration 494 (attribution_check) in Supabase.'
const missingTable = (e: DbErr) => !!e && (e.code === '42P01' || (/brand_programs|attribution_/.test(String(e.message || '')) && /does not exist|schema cache/i.test(String(e.message || ''))))
const dbError = (e: DbErr) => NextResponse.json({ error: missingTable(e) ? NOT_SET_UP : (e?.message || 'database error') }, { status: missingTable(e) ? 503 : 500 })
const READ_MODEL = 'claude-opus-5-5'
const KINDS: ReqKind[] = ['first', 'confirm', 'window', 'gap', 'store', 'ad_spend', 'reconfirm']
const MODELS: Model[] = ['trybe', 'platform', 'not_applicable', 'unknown', 'no_clear_answer']
const BASES: PayBasis[] = ['pct_of_sales_or_gmv', 'ad_spend', 'per_submission', 'flat_fee', 'mixed', 'unknown']
const CHANNELS = ['trybe', 'email', 'group', 'other']

async function who() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth) return { error: auth.error }
  const db = createAdminClient()
  const { data } = await anyDb(db).from('integrations').select('tier').eq('user_id', auth.ownerId).maybeSingle()
  const tier = String(data?.tier || 'free')
  if (!canUseTrybePreview('attribution_check', tier)) return { error: NextResponse.json({ error: 'Attribution Check is not open on your plan yet.' }, { status: 403 }) }
  return { ownerId: auth.ownerId as string, db, tier }
}

const s = (v: unknown, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null)

type ProgramDb = { id: string; brand_key: string; program_key: string; brand_id: string | null; brand_name: string; name: string | null; pay_basis: string; rates_raw: string | null }
type AnswerDb = { id: string; brand_program_id: string; user_id: string; attribution_model: string; pay_basis: string | null; platform_window_raw: string | null; click_days: number | null; view_days: number | null; engaged_view: boolean | null; channels: string[] | null; stores: unknown; quote: string | null; answered_at: string; superseded_by: string | null; shared: boolean }
type RequestDb = { id: string; brand_program_id: string; brand_key: string; kind: string; trigger: string | null; draft_text: string; status: string; channel: string | null; created_at: string; sent_at: string | null; last_sent_at: string | null; follow_ups: number }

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
  id: r.id, programId: r.brand_program_id, brandKey: r.brand_key, programKey, kind: (KINDS.includes(r.kind as ReqKind) ? r.kind : 'first') as ReqKind,
  status: (['drafted', 'sent', 'answered', 'no_answer', 'dismissed'].includes(r.status) ? r.status : 'sent') as AskRequest['status'],
  sentAt: r.sent_at, lastSentAt: r.last_sent_at, followUps: r.follow_ups ?? 0, createdAt: r.created_at, text: r.draft_text, channel: r.channel, trigger: r.trigger,
})

/** A program, created when first seen; its listing kept fresh. */
async function upsertProgram(db: Db, p: { brandKey: string; programKey: string; brandId: string | null; brandName: string; name: string | null; listing: string | null }): Promise<{ row: ProgramDb | null; error: DbErr }> {
  const parsed = parseListing(p.listing)
  const row = {
    brand_key: p.brandKey, program_key: p.programKey, brand_id: p.brandId, brand_name: p.brandName, name: p.name,
    pay_basis: parsed.basis, rates_raw: p.listing, updated_at: new Date().toISOString(),
    rates: { pct: parsed.pct, perSubmission: parsed.perSubmission, flatFee: parsed.flatFee, adSpendPct: parsed.adSpendPct, perOrder: parsed.perOrder, hint: parsed.hint },
  }
  const { data, error } = await anyDb(db).from('brand_programs').upsert(row, { onConflict: 'brand_key,program_key' }).select('id, brand_key, program_key, brand_id, brand_name, name, pay_basis, rates_raw').maybeSingle()
  return { row: data as ProgramDb | null, error }
}

type BrandIn = { id: string; name: string; programs: string[]; enrolledAt: string | null; submitted: number | null }
const brandsIn = (v: unknown): BrandIn[] | null => (Array.isArray(v) ? v.slice(0, 400).flatMap((b) => {
  if (!b || typeof b !== 'object') return []
  const r = b as Record<string, unknown>
  const id = s(r.id, 80), name = s(r.name, 120)
  if (!name) return []
  return [{ id, name, programs: (Array.isArray(r.programs) ? r.programs : []).map((x) => s(x, 120)).filter(Boolean).slice(0, 6), enrolledAt: s(r.enrolledAt, 40) || null, submitted: typeof r.submitted === 'number' ? r.submitted : null }]
}) : null)

async function view(db: Db, ownerId: string, brands: BrandIn[] | null) {
  const now = Date.now()
  const [settingsQ, awBrandsQ, awAdsQ, myReqQ, myAnsQ] = await Promise.all([
    anyDb(db).from('attribution_settings').select('share').eq('user_id', ownerId).maybeSingle(),
    anyDb(db).from('ad_watch_brands').select('brand_key, brand_id, name, other_advertisers, not_connected, pays_on_spend').eq('user_id', ownerId).limit(1000),
    anyDb(db).from('ad_watch_ads').select('brand_key, kind, rule, started_on, stopped_on, landing_domain, trybe_video_id').eq('user_id', ownerId).not('rule', 'is', null).is('stopped_on', null).limit(5000),
    anyDb(db).from('attribution_requests').select('id, brand_program_id, brand_key, kind, trigger, draft_text, status, channel, created_at, sent_at, last_sent_at, follow_ups').eq('user_id', ownerId).order('created_at', { ascending: false }).limit(1000),
    anyDb(db).from('attribution_answers').select('id, brand_program_id, user_id, attribution_model, pay_basis, platform_window_raw, click_days, view_days, engaged_view, channels, stores, quote, answered_at, superseded_by, shared').eq('user_id', ownerId).order('answered_at', { ascending: false }).limit(2000),
  ])
  if (settingsQ.error) return { error: settingsQ.error }
  if (myReqQ.error) return { error: myReqQ.error }
  if (myAnsQ.error) return { error: myAnsQ.error }
  // Ad Watch's tables may not be there yet: then there are no ad facts, nothing else changes.
  const awBrands = (awBrandsQ.error ? [] : awBrandsQ.data ?? []) as Array<{ brand_key: string; brand_id: string | null; name: string; other_advertisers: unknown; not_connected: boolean; pays_on_spend: boolean }>
  const awAds = (awAdsQ.error ? [] : awAdsQ.data ?? []) as Array<{ brand_key: string; kind: string; rule: string | null; started_on: string | null; landing_domain: string | null; trybe_video_id: string | null }>

  // The brands: those Trybe says the member works with, else those Ad Watch knows.
  const want = new Map<string, { brandKey: string; brandId: string | null; brandName: string; programs: Array<string | null>; joinedAt: string | null; submitted: number | null }>()
  for (const b of brands ?? []) {
    const key = brandKeyOf({ brandId: b.id || null, name: b.name })
    want.set(key, { brandKey: key, brandId: b.id || null, brandName: b.name, programs: b.programs.length ? b.programs : [null], joinedAt: b.enrolledAt, submitted: b.submitted })
  }
  for (const b of awBrands) if (!want.has(b.brand_key)) want.set(b.brand_key, { brandKey: b.brand_key, brandId: b.brand_id, brandName: b.name, programs: [null], joinedAt: null, submitted: null })

  // Listings and words from MVP's copy of Trybe (the same for every member).
  const ids = Array.from(want.values()).map((w) => w.brandId).filter((x): x is string => !!x)
  const listing = new Map<string, { pay: string | null; words: string }>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await anyDb(db).from('trybe_brands').select('brand_id, pay_text, categories, about, site_products').in('brand_id', ids.slice(i, i + 200)).limit(2000)
    for (const r of (data ?? []) as Array<{ brand_id: string; pay_text: string | null; categories: string[] | null; about: string | null; site_products: string[] | null }>) {
      const had = listing.get(r.brand_id)
      if (had?.pay) continue
      listing.set(r.brand_id, { pay: r.pay_text, words: [...(r.categories ?? []), r.about ?? '', ...(r.site_products ?? []).slice(0, 12)].join(' ').slice(0, 2000) })
    }
  }

  const programs: Array<ProgramDb & { joinedAt: string | null; submitted: number | null; words: string }> = []
  for (const w of want.values()) {
    for (const name of w.programs.slice(0, 4)) {
      const l = w.brandId ? listing.get(w.brandId) : undefined
      const up = await upsertProgram(db, { brandKey: w.brandKey, programKey: normKey(name ?? ''), brandId: w.brandId, brandName: w.brandName, name, listing: l?.pay ?? null })
      if (up.error) return { error: up.error }
      if (up.row) programs.push({ ...up.row, joinedAt: w.joinedAt, submitted: w.submitted, words: l?.words ?? '' })
    }
  }
  // Programs the member asked about that Trybe no longer lists stay too.
  const known = new Set(programs.map((p) => p.id))
  const extra = Array.from(new Set([...(myReqQ.data ?? []).map((r: RequestDb) => r.brand_program_id), ...(myAnsQ.data ?? []).map((a: AnswerDb) => a.brand_program_id)])).filter((id) => !known.has(id))
  if (extra.length) {
    const { data, error } = await anyDb(db).from('brand_programs').select('id, brand_key, program_key, brand_id, brand_name, name, pay_basis, rates_raw').in('id', extra.slice(0, 500))
    if (error) return { error }
    for (const p of (data ?? []) as ProgramDb[]) programs.push({ ...p, joinedAt: null, submitted: null, words: '' })
  }

  // Everyone's shared answers for these programs: pooled here, so no member id leaves the server.
  const pooledBy = new Map<string, Pooled | null>()
  const pids = programs.map((p) => p.id)
  const shared: AnswerDb[] = []
  for (let i = 0; i < pids.length; i += 200) {
    const { data, error } = await anyDb(db).from('attribution_answers').select('id, brand_program_id, user_id, attribution_model, pay_basis, platform_window_raw, click_days, view_days, engaged_view, channels, stores, quote, answered_at, superseded_by, shared').in('brand_program_id', pids.slice(i, i + 200)).is('superseded_by', null).eq('shared', true).limit(5000)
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
    programs: programs.map((p) => ({
      programId: p.id, brandKey: p.brand_key, brandId: p.brand_id, brandName: p.brand_name, programKey: p.program_key, programName: p.name,
      listingText: p.rates_raw, joinedAt: p.joinedAt, submitted: p.submitted, words: p.words,
      ads: adsBy(p.brand_key),
      mine: ((myAnsQ.data ?? []) as AnswerDb[]).filter((a) => a.brand_program_id === p.id).map((a) => toAnswer(a, false)),
      requests: reqs.filter((r) => r.brand_program_id === p.id).map((r) => toRequest(r, keyOf.get(r.brand_program_id) ?? '')),
      pooled: pooledBy.get(p.id) ?? null,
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
    const kind = KINDS.includes(body.kind as ReqKind) ? body.kind as ReqKind : 'first'
    // One message per brand at a time.
    const { data: open, error: oErr } = await anyDb(db).from('attribution_requests').select('id').eq('user_id', ownerId).eq('brand_key', program.brand_key).in('status', ['drafted', 'sent']).limit(1)
    if (oErr) return dbError(oErr)
    if ((open ?? []).length) return NextResponse.json({ error: `A question to ${program.brand_name} is already waiting for a reply. Record the answer or close it first.` }, { status: 409 })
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
    if (!aiOpen) why = 'The AI read of a reply is on Pro and TRYBE MVP Plus, so MVP read it by its own rules'
    else if (plus?.plan) {
      const monthly = plus.trialing ? TRIAL_REPLY_READS : PAID_REPLY_READS_MONTHLY
      const since = plusCountWindow({ periodStart: plus.periodStart, periodEnd: plus.periodEnd }).startISO
      const { count, error: cErr } = await anyDb(db).from('ai_usage').select('id', { count: 'exact', head: true })
        .eq('user_id', ownerId).eq('feature', 'attribution_reply_read').gte('created_at', since)
      if (cErr) { aiOpen = false; why = 'MVP could not count your AI reads just now, so it read this one by its own rules' }
      else if ((count ?? 0) >= monthly) { aiOpen = false; why = `You have used the ${monthly} AI reads of brand replies ${plus.trialing ? 'in your free trial' : 'this month'}, so MVP read it by its own rules` }
    }
    if (aiOpen) try {
      const msg = await createAnthropicClient().messages.create({
        model: READ_MODEL, max_tokens: 900, system: REPLY_SYSTEM,
        messages: [{ role: 'user', content: `Brand: ${program.brand_name}\nProgram: ${program.name || program.brand_name}\nThe brand's reply, between the markers:\n<<<\n${text}\n>>>` }],
      }, { signal: AbortSignal.timeout(40_000), maxRetries: 0 })
      try { const u = usageFromAnthropic(msg); recordUsage({ userId: ownerId, tier, feature: 'attribution_reply_read', model: READ_MODEL, input: u.input, output: u.output }) } catch { /* best-effort */ }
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
    // The question waiting at this brand is answered.
    const { error: rErr } = await anyDb(db).from('attribution_requests').update({ status: 'answered', closed_at: now }).eq('user_id', ownerId).eq('brand_key', program.brand_key).in('status', ['drafted', 'sent', 'no_answer'])
    if (rErr) return dbError(rErr)
    return NextResponse.json({ ok: true, id: added?.id ?? null, shared: row.shared })
  }

  if (action === 'settings') {
    const share = body.share !== false
    const { error } = await anyDb(db).from('attribution_settings').upsert({ user_id: ownerId, share, updated_at: now }, { onConflict: 'user_id' })
    if (error) return dbError(error)
    const { error: uErr } = await anyDb(db).from('attribution_answers').update({ shared: share }).eq('user_id', ownerId)
    if (uErr) return dbError(uErr)
    return NextResponse.json({ ok: true, share })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
