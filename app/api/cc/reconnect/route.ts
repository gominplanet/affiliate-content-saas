// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS (lib/reconnect; Seb, 2026-12-10). One message to each
// Creator Connections brand the member picks, sent by SCOUT from the Reconnect
// page in the member's own Amazon session, spread across a window (11 PM for
// 6 hours by default, or any time they choose), at most 1,000 a day.
//
//   GET                       the three lists' counts, the run and its progress
//   POST { action: 'draft' }  MVP writes three versions of the message
//   POST { action: 'start' }  a run: who, the versions, the pace and window
//   POST { action: 'next' }   the next brand to send, if the window and the day allow
//   POST { action: 'result' } what happened to it (the message is logged for Brand Hub)
//   POST { action: 'pause' | 'resume' | 'stop' | 'retry' | 'skip_brand' }
//   POST { action: 'brands_save' }  Update brand list: the accepted campaigns
//                             SCOUT read from Amazon, kept one row per brand
//
// Behind Labs (lib/labs-preview cc_reconnect). WHAT FAILURE LOOKS LIKE: a
// brand that did not go is "failed" with SCOUT's reason, never "sent".

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview } from '@/lib/labs-preview'
import { createAnthropicClient } from '@/lib/anthropic'
import { spendGate } from '@/lib/ai-spend'
import { recordUsage, usageFromAnthropic } from '@/lib/ai-usage'
import { outreachNiche } from '@/lib/outreach-niche'
import { nextBrand, recordResult, sentTimes, newRunnerKey, hashKey, type RunRow } from '@/lib/reconnect-server'
import {
  buildAudiences, chatAudience, brandKey, allowance, inWindow, gapSeconds, nightsFor, nextSendAt, roomAt, messageFor, messageProblems,
  campaignBrands, brandRowsAsCampaigns, amazonTotalOf, cleanSaved, savedName, SAVED_MAX,
  AUDIENCES, ASKS, ASK_SAYS, RECONNECT_MAX_PER_DAY, RECONNECT_DEFAULT_PER_DAY, WINDOW_HOURS, SKIP_DAYS_DEFAULT, MESSAGE_MAX,
  type Audience, type Ask, type CampaignLite, type BrandRow, type BrandRead, type SavedMessage,
} from '@/lib/reconnect'
import { retainerAsk, retainerCommit, amountIn, mentionsRetainer } from '@/lib/retainer-ask'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const WRITER_MODEL = 'claude-sonnet-4-6'
/** Tried when the writer fails or is slow, so the member always gets versions. */
const QUICK_MODEL = 'claude-haiku-4-5-20251001'
/** How long each version may take on each model: 25 + 15 seconds, inside maxDuration and the page's minute. */
const WRITE_MS = 25_000
const QUICK_MS = 15_000
/** Each version opens its own way, so brands do not all get the same words. */
const OPENINGS = [
  'Open with a warm hello to [[BRAND]].',
  'Open with what the creator makes, then greet [[BRAND]].',
  'Open with the news (what the creator is open to right now), then greet [[BRAND]].',
]
type Db = ReturnType<typeof createAdminClient>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const anyDb = (db: Db) => db as any

async function who() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth) return { error: auth.error }
  const db = createAdminClient()
  const { data } = await (createAdminClient() as any).from('integrations').select('tier').eq('user_id', auth.ownerId).maybeSingle()
  const tier = String(data?.tier || 'free')
  if (!canUsePreview('cc_reconnect', tier)) return { error: NextResponse.json({ error: 'Reconnect with brands is part of Pro.' }, { status: 403 }) }
  return { ownerId: auth.ownerId, tier, db }
}

const missingTable = (e: { message?: string; code?: string } | null) => !!e && (e.code === '42P01' || /reconnect_(runs|targets|skip)/.test(String(e.message || '')) && /does not exist|schema cache/i.test(String(e.message || '')))

/** The member's campaigns MVP holds (accepted, or messaged), in pages, up to 60,000. */
async function campaignsOf(db: Db, userId: string): Promise<CampaignLite[]> {
  const out: CampaignLite[] = []
  for (let from = 0; from < 60_000; from += 1000) {
    const { data, error } = await anyDb(db).from('campaigns')
      .select('asin,brand_name,cc_campaign_id,product_title,accepted_at,amazon_joined_at,messaged_at,ends_at')
      .eq('user_id', userId).not('brand_name', 'is', null)
      .or('accepted_at.not.is.null,amazon_joined_at.not.is.null,messaged_at.not.is.null')
      .order('id', { ascending: true }).range(from, from + 999)
    if (error || !Array.isArray(data)) break
    out.push(...(data as CampaignLite[]))
    if (data.length < 1000) break
  }
  return out
}
/** The brands Update brand list read from Amazon (migration 490), up to 150,000. Empty before the SQL. */
async function brandRowsOf(db: Db, userId: string): Promise<Array<BrandRow & { seen_at: string }>> {
  const out: Array<BrandRow & { seen_at: string }> = []
  for (let from = 0; from < 150_000; from += 1000) {
    const { data, error } = await anyDb(db).from('reconnect_brands').select('brand_key,brand_name,asin,cc_campaign_id,product,seen_at')
      .eq('user_id', userId).order('brand_key', { ascending: true }).range(from, from + 999)
    if (error || !Array.isArray(data)) break
    out.push(...(data as Array<BrandRow & { seen_at: string }>))
    if (data.length < 1000) break
  }
  return out
}
/** Where the brand read stands, with the brands it has found. null before the first read or the SQL. */
async function readOf(db: Db, userId: string, brands: number): Promise<BrandRead | null> {
  const { data, error } = await anyDb(db).from('reconnect_brand_reads').select('status,campaigns_read,amazon_total,next_token,next_page,updated_at').eq('user_id', userId).maybeSingle()
  if (error || !data) return null
  return { ...(data as Omit<BrandRead, 'brands'>), brands }
}
/** Accepted campaigns MVP holds, plus the brands read from Amazon, as one list. */
async function allRowsOf(db: Db, userId: string) {
  const held = await campaignsOf(db, userId)
  const read = await brandRowsOf(db, userId)
  return { rows: [...held, ...brandRowsAsCampaigns(read)], held: held.filter((r) => r.accepted_at || r.amazon_joined_at).length, read }
}
const missingReadTable = (e: { message?: string; code?: string } | null) => !!e && (e.code === '42P01' || /reconnect_brand(s|_reads)/.test(String(e.message || '')) && /does not exist|schema cache/i.test(String(e.message || '')))

/** Up to 20,000 rows of a read, 1,000 at a time in the read's own order. A
 *  page that fails throws: a partial list must not pass as the whole one,
 *  since a brand missing from it would be messaged again. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function pagedNewest(make: () => any): Promise<unknown[]> {
  const out: unknown[] = []
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await make().range(from, from + 999)
    // A table not made yet holds nothing, as before; any other failure stops.
    if (error && /does not exist|schema cache/i.test(String(error.message || ''))) return out
    if (error) throw new Error(`MVP could not read who you already messaged (${error.message}), so nothing was sent.`)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

/** When each brand was last talked with outside the campaigns table: MVP's sent messages, earlier reconnects, and the Amazon inbox the page read. */
async function talkedOf(db: Db, userId: string, inbox: Array<{ brand?: unknown; lastMsgTs?: unknown }>): Promise<Map<string, string>> {
  const talked = new Map<string, string>()
  const note = (name: unknown, at: string | null | undefined) => { const k = brandKey(String(name || '')); if (!k || !at) return; const cur = talked.get(k); if (!cur || at > cur) talked.set(k, at) }
  // Paged, newest first (overnight audit, 2026-12-20): .limit(20_000) still
  // stops at 1,000 rows, and the sent reconnects were read in no order, so a
  // creator past 1,000 sends could have a brand messaged again inside its
  // skip window.
  const msgs = await pagedNewest(() => anyDb(db).from('brand_messages').select('brand_name,created_at').eq('user_id', userId).order('created_at', { ascending: false }).order('id', { ascending: true }))
  for (const m of msgs as Array<{ brand_name: string | null; created_at: string }>) note(m.brand_name, m.created_at)
  const sent = await pagedNewest(() => anyDb(db).from('reconnect_targets').select('brand_name,sent_at').eq('user_id', userId).not('sent_at', 'is', null).order('sent_at', { ascending: false }).order('id', { ascending: true }))
  for (const s of sent as Array<{ brand_name: string; sent_at: string }>) note(s.brand_name, s.sent_at)
  for (const c of inbox.slice(0, 20_000)) { const ts = Number(c.lastMsgTs); if (ts > 0) note(c.brand, new Date(ts).toISOString()) }
  return talked
}
async function blockedOf(db: Db, userId: string): Promise<Set<string>> {
  const data = await pagedNewest(() => anyDb(db).from('reconnect_skip').select('brand_key').eq('user_id', userId).order('brand_key', { ascending: true }))
  return new Set((data as Array<{ brand_key: string }>).map((r) => r.brand_key))
}
async function latestRun(db: Db, userId: string) {
  const { data, error } = await anyDb(db).from('reconnect_runs').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle()
  return { run: data as Run | null, error }
}
interface Run { id: string; audience: Audience; versions: string[][]; per_day: number; window_hours: number; start_hour: number; time_zone: string; skip_days: number; status: string; total: number; created_at: string }

async function progressOf(db: Db, run: Run) {
  const counts: Record<string, number> = { queued: 0, sending: 0, sent: 0, failed: 0, skipped: 0 }
  for (const state of Object.keys(counts)) {
    const { count } = await anyDb(db).from('reconnect_targets').select('id', { count: 'exact', head: true }).eq('run_id', run.id).eq('state', state)
    counts[state] = count ?? 0
  }
  const { data: recent } = await anyDb(db).from('reconnect_targets').select('id,brand_name,brand_key,product,state,reason,sent_at,updated_at').eq('run_id', run.id).neq('state', 'queued').order('updated_at', { ascending: false }).limit(40)
  return { counts, recent: recent ?? [] }
}

/** The member's saved messages, oldest first; null before migration 491. */
async function savedOf(db: Db, userId: string): Promise<SavedMessage[] | null> {
  const { data, error } = await anyDb(db).from('reconnect_saved_messages').select('id,name,versions,updated_at').eq('user_id', userId).order('created_at', { ascending: true }).limit(SAVED_MAX)
  if (error) return null
  return (data ?? []) as SavedMessage[]
}
const SAVED_SQL = 'Saving messages needs one more database step first (migration 491).'
/** A day's amount over 500 before migration 492: the database's own check refuses it. */
const overDaySql = (e: { message?: string } | null) => !!e && /per_day_check/.test(String(e.message || ''))
const OVER_500_SQL = 'More than 500 a day needs one more database step first (migration 492).'

async function getReconnect() {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId } = w
  const { run, error } = await latestRun(db, ownerId)
  if (missingTable(error)) return NextResponse.json({ needsSql: true })
  const now = new Date()
  const all = await allRowsOf(db, ownerId)
  const aud = buildAudiences(all.rows, { now, skipDays: run?.skip_days ?? SKIP_DAYS_DEFAULT, talked: await talkedOf(db, ownerId, []), blocked: await blockedOf(db, ownerId) })
  const sent = await sentTimes(db, ownerId)
  const prog = run ? await progressOf(db, run) : null
  const left = run ? allowance(sent, run.per_day, now).left : 0
  return NextResponse.json({
    counts: { accepted: aud.accepted.length, messaged: aud.messaged.length, never: aud.never.length, recent: aud.recent, blocked: aud.blocked, noChat: aud.noChat, campaigns: all.held },
    brandRead: await readOf(db, ownerId, all.read.length),
    saved: await savedOf(db, ownerId),
    run, progress: prog ? {
      ...prog, sentToday: sent.length, leftToday: left, nights: nightsFor(prog.counts.queued, run!.per_day, run!.window_hours),
      // When the next brand can go, and whether earlier sends (any reconnect) fill the day's amount until then.
      nextAt: nextSendAt({ now, sentAt: sent, perDay: run!.per_day, timeZone: run!.time_zone, startHour: run!.start_hour, hours: run!.window_hours }).toISOString(),
      roomAt: roomAt(sent, run!.per_day, now)?.toISOString() ?? null,
      windowOpen: inWindow(now, { timeZone: run!.time_zone, startHour: run!.start_hour, hours: run!.window_hours }).open,
    } : null,
    limits: { maxPerDay: RECONNECT_MAX_PER_DAY, windows: WINDOW_HOURS, messageMax: MESSAGE_MAX },
  })
}

async function postReconnect(request: Request) {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId, tier } = w
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action || '')
  const now = new Date()

  // SAVED MESSAGES (Seb, 2026-12-11: "save the outgoing message so users can go back and use it.. save up to 5
  // different messages"): the versions as written, by name; saving over one keeps its place.
  if (action === 'save_message') {
    const versions = cleanSaved(body.versions)
    if (!versions.length) return NextResponse.json({ error: 'Write the message first, then save it.' }, { status: 400 })
    const name = savedName(body.name, versions)
    const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null
    const before = await savedOf(db, ownerId)
    if (before === null) return NextResponse.json({ needsSql: true, error: SAVED_SQL }, { status: 409 })
    if (id && before.some((s) => s.id === id)) {
      const { error } = await anyDb(db).from('reconnect_saved_messages').update({ name, versions, updated_at: now.toISOString() }).eq('id', id).eq('user_id', ownerId)
      if (error) return NextResponse.json({ error: 'MVP could not save the message. Try again.' }, { status: 500 })
    } else {
      if (before.length >= SAVED_MAX) return NextResponse.json({ error: `You have ${SAVED_MAX} saved messages. Delete one to save another.`, saved: before }, { status: 409 })
      const { error } = await anyDb(db).from('reconnect_saved_messages').insert({ user_id: ownerId, name, versions })
      if (error) return NextResponse.json({ error: 'MVP could not save the message. Try again.' }, { status: 500 })
    }
    return NextResponse.json({ ok: true, saved: await savedOf(db, ownerId) })
  }
  if (action === 'delete_message') {
    const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null
    if (!id) return NextResponse.json({ error: 'No message named.' }, { status: 400 })
    const { error } = await anyDb(db).from('reconnect_saved_messages').delete().eq('id', id).eq('user_id', ownerId)
    if (error) return NextResponse.json({ error: 'MVP could not delete the message. Try again.' }, { status: 500 })
    return NextResponse.json({ ok: true, saved: await savedOf(db, ownerId) })
  }

  // THE COUNTS AS START WOULD SEE THEM (Seb, 2026-12-11, asking how "95 brands I have talked with" is worked out):
  // the skip the member picked, and the Amazon chats SCOUT read on the page, not the last run's skip without them.
  if (action === 'counts') {
    const skipDays = Math.max(0, Math.min(365, Math.round(Number(body.skipDays ?? SKIP_DAYS_DEFAULT))))
    const inbox = Array.isArray(body.inbox) ? (body.inbox as Array<{ brand?: unknown; lastMsgTs?: unknown }>) : []
    const brands = (Array.isArray(body.brands) ? body.brands : []).slice(0, 60_000).map((b) => ({ gcorId: String((b as { gcorId?: unknown })?.gcorId || ''), brand: String((b as { brand?: unknown })?.brand || '') })).filter((b) => /^[0-9]{1,12}$/.test(b.gcorId) && b.brand.trim())
    const all = await allRowsOf(db, ownerId)
    const talked = await talkedOf(db, ownerId, inbox), blocked = await blockedOf(db, ownerId)
    const aud = buildAudiences(all.rows, { now, skipDays, talked, blocked })
    const chats = brands.length ? chatAudience(brands, all.rows, { now, skipDays, talked, blocked }).list.length : null
    // Every brand MVP knows you have a chat with, so the page can say when Amazon's Messages list came back short
    // (Seb, 2026-12-11: it listed 40 the morning after Reconnect sent to 330, every one of which landed).
    const talkedEver = new Set([...talked.keys(), ...all.rows.filter((r) => r.messaged_at).map((r) => brandKey(r.brand_name))].filter(Boolean)).size
    return NextResponse.json({ ok: true, counts: { accepted: aud.accepted.length, messaged: aud.messaged.length, never: aud.never.length, recent: aud.recent, blocked: aud.blocked, noChat: aud.noChat, campaigns: all.held, talkedEver, ...(chats == null ? {} : { chats }) } })
  }

  if (action === 'draft') {
    const asks = (Array.isArray(body.asks) ? body.asks : []).filter((a): a is Ask => (ASKS as readonly string[]).includes(String(a)))
    const note = String(body.note || '').slice(0, 600)
    // RETAINERS (Seb, 2026-12-17): the videos a month the member could commit to, the only commitment the message makes.
    const retainer = asks.includes('retainer'), commit = retainer ? retainerCommit(body.commit) : null
    // The creator's own facts, as the bulk message writer reads them (app/api/campaigns/outreach).
    const { data: bpRow } = await anyDb(db).from('brand_profiles').select('*').eq('user_id', ownerId).maybeSingle()
    const bp = (bpRow || {}) as Record<string, unknown>
    const s = (k: string) => { const v = bp[k]; return typeof v === 'string' && v.trim() ? v.trim() : '' }
    const op = (bp.outreach_profile && typeof bp.outreach_profile === 'object' ? bp.outreach_profile : {}) as Record<string, unknown>
    const ops = (k: string) => { const v = op[k]; return typeof v === 'string' && v.trim() ? v.trim() : '' }
    const niche = outreachNiche(bp)
    const name = (ops('signoff') || s('brand_name') || s('creator_name') || s('display_name')).slice(0, 80)
    const intro = ops('intro').slice(0, 400)
    const links = asks.includes('links') ? [ops('storefrontUrl'), s('media_kit_url'), ops('linktree') || s('linktree_url') || s('website_url')].filter((x) => /^https?:\/\//.test(x)).slice(0, 3) : []
    // A GENERAL HELLO, NOT A THANK YOU (Seb, 2026-12-10): most of these brands never talked with the
    // creator, and the ones that did work with thousands of creators.
    const sys = `You write short, friendly chat messages a UGC and affiliate creator sends to Amazon brands through Amazon Creator Connections' brand chat. Most of these brands have never talked with this creator, and the ones that have work with thousands of creators, so this is a warm, general hello that rekindles a connection, not a thank you. Rules: under 450 characters; plain, natural sentences; address the brand as [[BRAND]] once; never say or suggest that you worked together before, loved working with them or enjoyed their products; ${asks.includes('product') ? 'name [[PRODUCT]] once, neutrally, never as past work together' : 'never mention [[PRODUCT]] or any specific product'}; if you say what the creator makes, at most three categories; never a price, a percent, a claim about sales or results, or a promise${commit ? ` (the one exception: the creator could commit to ${commit} ${commit === 1 ? 'video' : 'videos'} a month)` : ''};${retainer ? ' ask the retainer question as a question, without naming any amount, rate, fee, budget or price;' : ''} no long dashes; no subject line; no emoji unless one at most at the end; sign off with the creator's name if given. ${niche.rule || ''}`
    const user = [
      name ? `Sign off as: ${name}` : '', intro ? `Who the creator is (true, may be used): ${intro}` : '', niche.fact ? `What they make: ${niche.fact}` : '',
      `Say: ${asks.filter((a) => a !== 'links').map((a) => (a === 'retainer' ? retainerAsk(commit) : ASK_SAYS[a])).join('; ') || 'that they would love to see where they can help the brand'}.`,
      links.length ? `Include these links as they are: ${links.join(' ')}` : '', note ? `The creator adds: ${note}` : '',
    ].filter(Boolean).join('\n')
    // THREE AT ONCE (Seb, 2026-12-11: "taking too long to write message"): one short call per version, side by
    // side, each opening its own way, so the wait is one short message instead of three written in a row. A call
    // that fails or does not answer in WRITE_MS is made again on the quicker model; whatever came back is shown.
    // The AI ceiling before writing (overnight audit, 2026-12-20).
    const gate = await spendGate(ownerId, tier)
    if (gate) return gate
    const one = async (opening: string, model: string, ms: number): Promise<string> => {
      const msg = await createAnthropicClient().messages.create({ model, max_tokens: 400, system: sys, messages: [{ role: 'user', content: `${user}\n${opening} Write ONE version. Answer as JSON: {"message":"..."}` }] }, { signal: AbortSignal.timeout(ms), maxRetries: 0 })
      try { const u = usageFromAnthropic(msg); recordUsage({ userId: ownerId, tier, feature: 'cc_reconnect', model, input: u.input, output: u.output }) } catch { /* best effort */ }
      const text = (msg.content as Array<{ type: string; text?: string }>).filter((b) => b.type === 'text').map((b) => b.text || '').join('')
      const m = text.match(/\{[\s\S]*\}/)
      const v = m ? String((JSON.parse(m[0]) as { message?: unknown }).message || '') : ''
      const clean = v.replace(/[–—]/g, ', ').trim()
      if (!clean) throw new Error('an empty answer')
      return clean
    }
    const why: string[] = []
    const got = await Promise.all(OPENINGS.map((opening) => one(opening, WRITER_MODEL, WRITE_MS)
      .catch(() => one(opening, QUICK_MODEL, QUICK_MS))
      .catch((e) => { why.push(e instanceof Error ? e.message.slice(0, 80) : 'no answer'); return '' })))
    const written = [...new Set(got.filter(Boolean))]
    // A version that names an amount, or leaves out the retainer question that was ticked, is not shown, and the
    // page says how many were left out (2026-12-17), so a draft that skipped the ask never looks like one that made it.
    const versions = written.filter((v) => !amountIn(v) && (!retainer || mentionsRetainer(v)))
    const left = written.length - versions.length
    if (!versions.length) return NextResponse.json({ error: left ? `MVP left out ${left === 1 ? 'the version it wrote' : `all ${left} versions`}: ${retainer ? 'each named an amount or skipped the retainer question' : 'each named an amount'}. Try again, or write your own.` : `MVP could not write the message (${why[0] || 'no answer'}). Try again, or write your own.` }, { status: 502 })
    return NextResponse.json({ versions, ...(left ? { left, leftWhy: retainer ? 'named an amount or skipped the retainer question' : 'named an amount' } : {}) })
  }

  if (action === 'start') {
    const audience = (AUDIENCES as readonly string[]).includes(String(body.audience)) ? (body.audience as Audience) : 'accepted'
    const versions = (Array.isArray(body.versions) ? body.versions : []).map((v) => (Array.isArray(v) ? v : [v]).map((s) => String(s || '').trim()).filter(Boolean).slice(0, 4)).filter((v) => v.length).slice(0, 5)
    if (!versions.length) return NextResponse.json({ error: 'Write the message first.' }, { status: 400 })
    const bad = versions.flatMap((v, i) => messageProblems(v).map((p) => `Version ${i + 1}: ${p}`))
    if (bad.length) return NextResponse.json({ error: bad.join(' ') }, { status: 400 })
    const perDay = Math.max(1, Math.min(RECONNECT_MAX_PER_DAY, Math.round(Number(body.perDay) || RECONNECT_DEFAULT_PER_DAY)))
    const hours = (WINDOW_HOURS as readonly number[]).includes(Number(body.hours)) ? Number(body.hours) : 6
    const startHour = Math.max(0, Math.min(23, Math.round(Number(body.startHour))))
    const timeZone = typeof body.timeZone === 'string' && body.timeZone.length < 60 ? body.timeZone : 'America/New_York'
    const skipDays = Math.max(0, Math.min(365, Math.round(Number(body.skipDays ?? SKIP_DAYS_DEFAULT))))
    const { run: prior, error: pe } = await latestRun(db, ownerId)
    if (missingTable(pe)) return NextResponse.json({ needsSql: true, error: 'Reconnect needs its database tables first.' }, { status: 409 })
    if (prior && (prior.status === 'running' || prior.status === 'paused')) return NextResponse.json({ error: 'A reconnect is already going. Stop it first to start another.' }, { status: 409 })
    const inbox = Array.isArray(body.inbox) ? (body.inbox as Array<{ brand?: unknown; lastMsgTs?: unknown }>) : []
    const { rows } = await allRowsOf(db, ownerId)
    const talked = await talkedOf(db, ownerId, inbox), blocked = await blockedOf(db, ownerId)
    // Every brand in the creator's Messages, as SCOUT read it on the page (SCOUT 1.67.0).
    const brands = audience === 'chats' ? (Array.isArray(body.brands) ? body.brands : []).slice(0, 60_000).map((b) => ({ gcorId: String((b as { gcorId?: unknown })?.gcorId || ''), brand: String((b as { brand?: unknown })?.brand || '') })).filter((b) => /^[0-9]{1,12}$/.test(b.gcorId) && b.brand.trim()) : []
    if (audience === 'chats' && !brands.length) return NextResponse.json({ error: 'SCOUT read no brands from your Messages. Open Creator Connections once in Chrome, then try again.' }, { status: 400 })
    const list = audience === 'chats' ? chatAudience(brands, rows, { now, skipDays, talked, blocked }).list : buildAudiences(rows, { now, skipDays, talked, blocked })[audience]
    if (!list.length) return NextResponse.json({ error: 'No brands to message in that list right now.' }, { status: 400 })
    const { data: run, error: re } = await anyDb(db).from('reconnect_runs').insert({ user_id: ownerId, audience, versions, per_day: perDay, window_hours: hours, start_hour: startHour, time_zone: timeZone, skip_days: skipDays, status: 'running', total: list.length }).select('*').single()
    if (re && overDaySql(re)) return NextResponse.json({ needsSql: true, error: OVER_500_SQL }, { status: 409 })
    if (re || !run) return NextResponse.json({ error: re?.message || 'Could not start.' }, { status: 500 })
    for (let i = 0; i < list.length; i += 500) {
      const chunk = list.slice(i, i + 500).map((t, k) => ({ run_id: run.id, user_id: ownerId, brand_key: t.key, brand_name: t.brand.slice(0, 200), asin: t.asin, cc_campaign_id: t.campaignId, product: t.product, rank: i + k, ...(t.gcorId ? { gcor_id: t.gcorId } : {}) }))
      const { error } = await anyDb(db).from('reconnect_targets').insert(chunk)
      if (error) {
        // Brands known only by Amazon's id need migration 488; say so, and take the run back.
        if (/gcor_id|null value in column "asin"/i.test(error.message)) { await anyDb(db).from('reconnect_runs').delete().eq('id', run.id); return NextResponse.json({ needsSql: true, error: 'Every brand in your Messages needs one more database step first (migration 488).' }, { status: 409 }) }
        return NextResponse.json({ error: `Started, but only ${i} of ${list.length} brands were saved (${error.message}).` }, { status: 500 })
      }
    }
    return NextResponse.json({ ok: true, run, total: list.length })
  }

  if (action === 'brands_save') {
    // One part of the accepted campaigns SCOUT read, already one row per brand (lib/reconnect campaignBrands,
    // run again here). `fresh` starts the read over; otherwise it carries on.
    const list = (Array.isArray(body.brands) ? body.brands : []).slice(0, 30_000) as Array<Record<string, unknown>>
    const partCampaigns = Math.max(0, Math.min(100_000, Math.round(Number(body.campaignsCount) || 0)))
    const nextToken = typeof body.nextToken === 'string' && body.nextToken.length < 4000 ? body.nextToken : null
    const nextPage = body.nextPage != null && Number.isFinite(Number(body.nextPage)) ? Math.max(1, Math.round(Number(body.nextPage))) : null
    const firstId = String(body.firstCampaignId || '').slice(0, 80) || null
    const fresh = body.fresh === true
    const { data: prev, error: pe } = await anyDb(db).from('reconnect_brand_reads').select('*').eq('user_id', ownerId).maybeSingle()
    if (missingReadTable(pe)) return NextResponse.json({ needsSql: true, error: 'Update brand list needs one more database step first (migration 490).' }, { status: 409 })
    // AMAZON STARTED OVER: a carried-on read whose first campaign is the read's very first one did not carry on.
    if (!fresh && prev?.first_campaign_id && firstId && firstId === prev.first_campaign_id && Number(prev.campaigns_read) > 0) {
      await anyDb(db).from('reconnect_brand_reads').update({ status: 'stuck', updated_at: now.toISOString() }).eq('user_id', ownerId)
      return NextResponse.json({ stuck: true, error: 'Amazon started over from the first campaign instead of carrying on, so MVP stopped the read there.' })
    }
    const rows = campaignBrands(list.map((b) => ({ campaignId: b.cc_campaign_id, asin: b.asin, brand: b.brand_name, name: b.product }))).map((b) => ({ ...b, user_id: ownerId, seen_at: now.toISOString() }))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await anyDb(db).from('reconnect_brands').upsert(rows.slice(i, i + 500), { onConflict: 'user_id,brand_key' })
      if (missingReadTable(error)) return NextResponse.json({ needsSql: true, error: 'Update brand list needs one more database step first (migration 490).' }, { status: 409 })
      if (error) return NextResponse.json({ error: `Saved ${i} of ${rows.length} brands from this part (${error.message}).` }, { status: 500 })
    }
    const read = (fresh || !prev ? 0 : Number(prev.campaigns_read) || 0) + partCampaigns
    // Amazon's own count only (lib/reconnect amazonTotalOf): SCOUT's count of one part is never taken for it.
    const kept = fresh || !prev ? null : Number(prev.amazon_total) > read ? Math.round(Number(prev.amazon_total)) : null
    const amazonTotal = amazonTotalOf(body.total, { part: partCampaigns, readSoFar: read, more: !!(nextToken || nextPage) || body.hasMore === true }) ?? kept
    const more = !!(nextToken || nextPage) && partCampaigns > 0 && (amazonTotal == null || read < amazonTotal)
    const status = more || body.hasMore === true ? 'partial' : 'done'
    const row = { user_id: ownerId, status, campaigns_read: read, amazon_total: amazonTotal, next_token: more ? nextToken : null, next_page: more ? nextPage : null, updated_at: now.toISOString(), error: null, ...(fresh || !prev ? { first_campaign_id: firstId, started_at: now.toISOString() } : {}) }
    const { error: we } = await anyDb(db).from('reconnect_brand_reads').upsert(row, { onConflict: 'user_id' })
    if (we) return NextResponse.json({ error: `The brands were saved, but MVP could not note how far the read got (${we.message}).` }, { status: 500 })
    const { count } = await anyDb(db).from('reconnect_brands').select('brand_key', { count: 'exact', head: true }).eq('user_id', ownerId)
    return NextResponse.json({ ok: true, added: rows.length, read: { status, campaigns_read: read, amazon_total: amazonTotal, brands: count ?? 0, updated_at: row.updated_at, next_token: row.next_token, next_page: row.next_page } })
  }

  const { run, error } = await latestRun(db, ownerId)
  if (missingTable(error)) return NextResponse.json({ needsSql: true }, { status: 409 })
  if (!run) return NextResponse.json({ error: 'No reconnect yet.' }, { status: 404 })

  if (action === 'pause' || action === 'resume' || action === 'stop') {
    const status = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'stopped'
    await anyDb(db).from('reconnect_runs').update({ status, updated_at: now.toISOString() }).eq('id', run.id)
    // The pause reason goes once the member resumes or stops (a database without migration 489 skips this).
    if (action !== 'pause') await anyDb(db).from('reconnect_runs').update({ paused_reason: null }).eq('id', run.id)
    if (action === 'stop') await anyDb(db).from('reconnect_runs').update({ runner_key_hash: null }).eq('id', run.id)
    if (action === 'stop') await anyDb(db).from('reconnect_targets').update({ state: 'queued', leased_at: null }).eq('run_id', run.id).eq('state', 'sending')
    return NextResponse.json({ ok: true, status })
  }

  // New hours or a new day's amount for the reconnect going now; the next brand is decided with them (2026-12-11).
  if (action === 'schedule') {
    if (run.status !== 'running' && run.status !== 'paused') return NextResponse.json({ error: 'This reconnect has finished. Start a new one to pick new hours.' }, { status: 409 })
    const perDay = Math.max(1, Math.min(RECONNECT_MAX_PER_DAY, Math.round(Number(body.perDay) || run.per_day)))
    const hours = (WINDOW_HOURS as readonly number[]).includes(Number(body.hours)) ? Number(body.hours) : run.window_hours
    const sh = Number(body.startHour)
    const startHour = Number.isFinite(sh) ? Math.max(0, Math.min(23, Math.round(sh))) : run.start_hour
    let timeZone = run.time_zone
    if (typeof body.timeZone === 'string' && body.timeZone.length < 60) { try { new Intl.DateTimeFormat('en-US', { timeZone: body.timeZone }); timeZone = body.timeZone } catch { /* keep the run's own */ } }
    const { error: se } = await anyDb(db).from('reconnect_runs').update({ per_day: perDay, window_hours: hours, start_hour: startHour, time_zone: timeZone, updated_at: now.toISOString() }).eq('id', run.id).eq('user_id', ownerId)
    if (se && overDaySql(se)) return NextResponse.json({ needsSql: true, error: OVER_500_SQL }, { status: 409 })
    if (se) return NextResponse.json({ error: se.message }, { status: 500 })
    return NextResponse.json({ ok: true, perDay, hours, startHour, timeZone })
  }

  if (action === 'retry') {
    await anyDb(db).from('reconnect_targets').update({ state: 'queued', reason: null, leased_at: null, updated_at: now.toISOString() }).eq('run_id', run.id).eq('state', 'failed').lt('tries', 3)
    if (run.status === 'done') await anyDb(db).from('reconnect_runs').update({ status: 'running' }).eq('id', run.id)
    return NextResponse.json({ ok: true })
  }

  if (action === 'skip_brand') {
    const key = brandKey(String(body.brand || ''))
    if (!key) return NextResponse.json({ error: 'Which brand?' }, { status: 400 })
    await anyDb(db).from('reconnect_skip').upsert({ user_id: ownerId, brand_key: key, brand_name: String(body.brand).slice(0, 200) })
    await anyDb(db).from('reconnect_targets').update({ state: 'skipped', reason: 'You marked it don’t contact', updated_at: now.toISOString() }).eq('user_id', ownerId).eq('brand_key', key).eq('state', 'queued')
    return NextResponse.json({ ok: true })
  }

  if (action === 'next') return NextResponse.json(await nextBrand(db, run as unknown as RunRow, now))

  if (action === 'result') {
    const r = await recordResult(db, run as unknown as RunRow, { targetId: String(body.targetId || ''), ok: body.ok === true, reason: body.reason, segments: body.segments }, now)
    return r.error ? NextResponse.json({ error: r.error }, { status: 404 }) : NextResponse.json(r)
  }

  // SCOUT TAKES THE RUN OVER (SCOUT 1.68.0): a fresh key for this run only, its hash kept; the page hands the
  // key to SCOUT, which sends overnight with the page closed. Asked again on every start and resume, so an
  // old key stops working.
  if (action === 'runner_key') {
    const key = newRunnerKey()
    const { error: ke } = await anyDb(db).from('reconnect_runs').update({ runner: 'scout', runner_key_hash: hashKey(key), updated_at: now.toISOString() }).eq('id', run.id)
    if (ke) return NextResponse.json({ needsSql: true, error: 'Sending with the page closed needs one more database step first (migration 489).' }, { status: 409 })
    return NextResponse.json({ key, runId: run.id })
  }
  if (action === 'page_runner') {
    await anyDb(db).from('reconnect_runs').update({ runner: 'page', runner_key_hash: null, updated_at: now.toISOString() }).eq('id', run.id)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}

// A read of who was already messaged that failed stops with its reason on
// screen (pagedNewest), never with a bare 500 and never by sending.
const failed = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : 'MVP could not finish that.' }, { status: 500 })
export async function GET() { try { return await getReconnect() } catch (e) { return failed(e) } }
export async function POST(request: Request) { try { return await postReconnect(request) } catch (e) { return failed(e) } }
