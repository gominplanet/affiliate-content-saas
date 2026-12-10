// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS (lib/reconnect; Seb, 2026-12-10). One message to each
// Creator Connections brand the member picks, sent by SCOUT from the Reconnect
// page in the member's own Amazon session, spread across a window (11 PM for
// 6 hours by default, or any time they choose), at most 500 a day.
//
//   GET                       the three lists' counts, the run and its progress
//   POST { action: 'draft' }  MVP writes three versions of the message
//   POST { action: 'start' }  a run: who, the versions, the pace and window
//   POST { action: 'next' }   the next brand to send, if the window and the day allow
//   POST { action: 'result' } what happened to it (the message is logged for Brand Hub)
//   POST { action: 'pause' | 'resume' | 'stop' | 'retry' | 'skip_brand' }
//
// Behind Labs (lib/labs-preview cc_reconnect). WHAT FAILURE LOOKS LIKE: a
// brand that did not go is "failed" with SCOUT's reason, never "sent".

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview } from '@/lib/labs-preview'
import { createAnthropicClient } from '@/lib/anthropic'
import { recordUsage, usageFromAnthropic } from '@/lib/ai-usage'
import { outreachNiche } from '@/lib/outreach-niche'
import {
  buildAudiences, chatAudience, brandKey, allowance, inWindow, gapSeconds, nightsFor, messageFor, messageProblems,
  AUDIENCES, ASKS, ASK_WORDS, RECONNECT_MAX_PER_DAY, WINDOW_HOURS, SKIP_DAYS_DEFAULT, MESSAGE_MAX,
  type Audience, type Ask, type CampaignLite,
} from '@/lib/reconnect'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const WRITER_MODEL = 'claude-sonnet-4-6'
type Db = ReturnType<typeof createAdminClient>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const anyDb = (db: Db) => db as any

async function who() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth) return { error: auth.error }
  const db = createAdminClient()
  const { data } = await anyDb(db).from('integrations').select('tier').eq('user_id', auth.ownerId).maybeSingle()
  const tier = String(data?.tier || 'free')
  if (!canUsePreview('cc_reconnect', tier)) return { error: NextResponse.json({ error: 'Reconnect with brands is in Labs.' }, { status: 403 }) }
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
/** When each brand was last talked with outside the campaigns table: MVP's sent messages, earlier reconnects, and the Amazon inbox the page read. */
async function talkedOf(db: Db, userId: string, inbox: Array<{ brand?: unknown; lastMsgTs?: unknown }>): Promise<Map<string, string>> {
  const talked = new Map<string, string>()
  const note = (name: unknown, at: string | null | undefined) => { const k = brandKey(String(name || '')); if (!k || !at) return; const cur = talked.get(k); if (!cur || at > cur) talked.set(k, at) }
  const { data: msgs } = await anyDb(db).from('brand_messages').select('brand_name,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(20_000)
  for (const m of (msgs ?? []) as Array<{ brand_name: string | null; created_at: string }>) note(m.brand_name, m.created_at)
  const { data: sent } = await anyDb(db).from('reconnect_targets').select('brand_name,sent_at').eq('user_id', userId).not('sent_at', 'is', null).limit(20_000)
  for (const s of (sent ?? []) as Array<{ brand_name: string; sent_at: string }>) note(s.brand_name, s.sent_at)
  for (const c of inbox.slice(0, 2000)) { const ts = Number(c.lastMsgTs); if (ts > 0) note(c.brand, new Date(ts).toISOString()) }
  return talked
}
async function blockedOf(db: Db, userId: string): Promise<Set<string>> {
  const { data } = await anyDb(db).from('reconnect_skip').select('brand_key').eq('user_id', userId)
  return new Set(((data ?? []) as Array<{ brand_key: string }>).map((r) => r.brand_key))
}
async function sentTimes(db: Db, userId: string): Promise<string[]> {
  const since = new Date(Date.now() - 864e5).toISOString()
  const { data } = await anyDb(db).from('reconnect_targets').select('sent_at').eq('user_id', userId).gt('sent_at', since).limit(1000)
  return ((data ?? []) as Array<{ sent_at: string }>).map((r) => r.sent_at)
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

export async function GET() {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId } = w
  const { run, error } = await latestRun(db, ownerId)
  if (missingTable(error)) return NextResponse.json({ needsSql: true })
  const now = new Date()
  const aud = buildAudiences(await campaignsOf(db, ownerId), { now, skipDays: run?.skip_days ?? SKIP_DAYS_DEFAULT, talked: await talkedOf(db, ownerId, []), blocked: await blockedOf(db, ownerId) })
  const sent = await sentTimes(db, ownerId)
  const prog = run ? await progressOf(db, run) : null
  const left = run ? allowance(sent, run.per_day, now).left : 0
  return NextResponse.json({
    counts: { accepted: aud.accepted.length, messaged: aud.messaged.length, never: aud.never.length, recent: aud.recent, blocked: aud.blocked, noChat: aud.noChat, campaigns: aud.campaigns },
    run, progress: prog ? { ...prog, sentToday: sent.length, leftToday: left, nights: nightsFor(prog.counts.queued, run!.per_day) } : null,
    limits: { maxPerDay: RECONNECT_MAX_PER_DAY, windows: WINDOW_HOURS, messageMax: MESSAGE_MAX },
  })
}

export async function POST(request: Request) {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId, tier } = w
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action || '')
  const now = new Date()

  if (action === 'draft') {
    const asks = (Array.isArray(body.asks) ? body.asks : []).filter((a): a is Ask => (ASKS as readonly string[]).includes(String(a)))
    const note = String(body.note || '').slice(0, 600)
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
    const sys = `You write short, warm chat messages a UGC and affiliate creator sends to Amazon brands they already work with or have worked with, through Amazon Creator Connections' brand chat. The goal: reconnect and invite new work. Rules: under 600 characters; plain friendly sentences; address the brand as [[BRAND]] once; you may mention [[PRODUCT]] once as the product of theirs the creator promoted; never a price, a percent, a claim about sales or results, or a promise; no long dashes; no subject line; no emoji unless one at most at the end; sign off with the creator's first name if given. ${niche.rule || ''}`
    const user = [
      name ? `Sign off as: ${name}` : '', intro ? `Who the creator is (true, may be used): ${intro}` : '', niche.fact ? `What they make: ${niche.fact}` : '',
      `Say: ${asks.filter((a) => a !== 'links').map((a) => ASK_WORDS[a]).join('; ') || 'that they would love to work together again'}.`,
      links.length ? `Include these links as they are: ${links.join(' ')}` : '', note ? `The creator adds: ${note}` : '',
      'Write THREE different versions (different openings and wording, same meaning). Answer as JSON: {"versions":["...","...","..."]}',
    ].filter(Boolean).join('\n')
    try {
      const msg = await createAnthropicClient().messages.create({ model: WRITER_MODEL, max_tokens: 1200, system: sys, messages: [{ role: 'user', content: user }] }, { signal: AbortSignal.timeout(45_000) })
      try { const u = usageFromAnthropic(msg); recordUsage({ userId: ownerId, tier, feature: 'cc_reconnect', model: WRITER_MODEL, input: u.input, output: u.output }) } catch { /* best effort */ }
      const text = (msg.content as Array<{ type: string; text?: string }>).filter((b) => b.type === 'text').map((b) => b.text || '').join('')
      const m = text.match(/\{[\s\S]*\}/)
      const versions = m ? ((JSON.parse(m[0]) as { versions?: unknown }).versions as unknown[] | undefined) ?? [] : []
      const clean = versions.map((v) => String(v || '').replace(/[–—]/g, ', ').trim()).filter(Boolean).slice(0, 3)
      if (!clean.length) return NextResponse.json({ error: 'MVP could not write the message this time. Try again, or write your own.' }, { status: 502 })
      return NextResponse.json({ versions: clean })
    } catch (e) {
      return NextResponse.json({ error: `MVP could not write the message (${e instanceof Error ? e.message.slice(0, 80) : 'no answer'}). Try again, or write your own.` }, { status: 502 })
    }
  }

  if (action === 'start') {
    const audience = (AUDIENCES as readonly string[]).includes(String(body.audience)) ? (body.audience as Audience) : 'accepted'
    const versions = (Array.isArray(body.versions) ? body.versions : []).map((v) => (Array.isArray(v) ? v : [v]).map((s) => String(s || '').trim()).filter(Boolean).slice(0, 4)).filter((v) => v.length).slice(0, 5)
    if (!versions.length) return NextResponse.json({ error: 'Write the message first.' }, { status: 400 })
    const bad = versions.flatMap((v, i) => messageProblems(v).map((p) => `Version ${i + 1}: ${p}`))
    if (bad.length) return NextResponse.json({ error: bad.join(' ') }, { status: 400 })
    const perDay = Math.max(1, Math.min(RECONNECT_MAX_PER_DAY, Math.round(Number(body.perDay) || RECONNECT_MAX_PER_DAY)))
    const hours = (WINDOW_HOURS as readonly number[]).includes(Number(body.hours)) ? Number(body.hours) : 6
    const startHour = Math.max(0, Math.min(23, Math.round(Number(body.startHour))))
    const timeZone = typeof body.timeZone === 'string' && body.timeZone.length < 60 ? body.timeZone : 'America/New_York'
    const skipDays = Math.max(0, Math.min(365, Math.round(Number(body.skipDays ?? SKIP_DAYS_DEFAULT))))
    const { run: prior, error: pe } = await latestRun(db, ownerId)
    if (missingTable(pe)) return NextResponse.json({ needsSql: true, error: 'Reconnect needs its database tables first.' }, { status: 409 })
    if (prior && (prior.status === 'running' || prior.status === 'paused')) return NextResponse.json({ error: 'A reconnect is already going. Stop it first to start another.' }, { status: 409 })
    const inbox = Array.isArray(body.inbox) ? (body.inbox as Array<{ brand?: unknown; lastMsgTs?: unknown }>) : []
    const rows = await campaignsOf(db, ownerId)
    const talked = await talkedOf(db, ownerId, inbox), blocked = await blockedOf(db, ownerId)
    // Every brand in the creator's Messages, as SCOUT read it on the page (SCOUT 1.67.0).
    const brands = audience === 'chats' ? (Array.isArray(body.brands) ? body.brands : []).slice(0, 60_000).map((b) => ({ gcorId: String((b as { gcorId?: unknown })?.gcorId || ''), brand: String((b as { brand?: unknown })?.brand || '') })).filter((b) => /^[0-9]{1,12}$/.test(b.gcorId) && b.brand.trim()) : []
    if (audience === 'chats' && !brands.length) return NextResponse.json({ error: 'SCOUT read no brands from your Messages. Open Creator Connections once in Chrome, then try again.' }, { status: 400 })
    const list = audience === 'chats' ? chatAudience(brands, rows, { now, skipDays, talked, blocked }).list : buildAudiences(rows, { now, skipDays, talked, blocked })[audience]
    if (!list.length) return NextResponse.json({ error: 'No brands to message in that list right now.' }, { status: 400 })
    const { data: run, error: re } = await anyDb(db).from('reconnect_runs').insert({ user_id: ownerId, audience, versions, per_day: perDay, window_hours: hours, start_hour: startHour, time_zone: timeZone, skip_days: skipDays, status: 'running', total: list.length }).select('*').single()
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

  const { run, error } = await latestRun(db, ownerId)
  if (missingTable(error)) return NextResponse.json({ needsSql: true }, { status: 409 })
  if (!run) return NextResponse.json({ error: 'No reconnect yet.' }, { status: 404 })

  if (action === 'pause' || action === 'resume' || action === 'stop') {
    const status = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'stopped'
    await anyDb(db).from('reconnect_runs').update({ status, updated_at: now.toISOString() }).eq('id', run.id)
    if (action === 'stop') await anyDb(db).from('reconnect_targets').update({ state: 'queued', leased_at: null }).eq('run_id', run.id).eq('state', 'sending')
    return NextResponse.json({ ok: true, status })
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

  if (action === 'next') {
    if (run.status !== 'running') return NextResponse.json({ wait: 'paused', status: run.status })
    const win = inWindow(now, { timeZone: run.time_zone, startHour: run.start_hour, hours: run.window_hours })
    if (!win.open) return NextResponse.json({ wait: 'window', opensInMinutes: win.opensIn })
    const sent = await sentTimes(db, ownerId)
    const { left } = allowance(sent, run.per_day, now)
    if (left <= 0) return NextResponse.json({ wait: 'day', sentToday: sent.length })
    // Hand back one brand that went missing mid send (a closed tab), then the next in line.
    await anyDb(db).from('reconnect_targets').update({ state: 'queued', leased_at: null }).eq('run_id', run.id).eq('state', 'sending').lt('leased_at', new Date(now.getTime() - 10 * 60_000).toISOString())
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: cand } = await anyDb(db).from('reconnect_targets').select('*').eq('run_id', run.id).eq('state', 'queued').order('rank', { ascending: true }).limit(1).maybeSingle()
      if (!cand) {
        const { count } = await anyDb(db).from('reconnect_targets').select('id', { count: 'exact', head: true }).eq('run_id', run.id).eq('state', 'sending')
        if (!count) await anyDb(db).from('reconnect_runs').update({ status: 'done', updated_at: now.toISOString() }).eq('id', run.id)
        return NextResponse.json({ done: !count })
      }
      const { data: got } = await anyDb(db).from('reconnect_targets').update({ state: 'sending', leased_at: now.toISOString(), tries: (cand.tries || 0) + 1, updated_at: now.toISOString() }).eq('id', cand.id).eq('state', 'queued').select('id')
      if (!got?.length) continue
      const segments = messageFor(run.versions, cand.rank, { brand: cand.brand_name, product: cand.product || '', asin: cand.asin })
      return NextResponse.json({ target: { id: cand.id, brand: cand.brand_name, asin: cand.asin, gcorId: cand.gcor_id ?? null, campaignId: cand.cc_campaign_id, product: cand.product }, segments, gapSeconds: gapSeconds({ left, minutesLeft: win.minutesLeft, r: Math.random() }), leftToday: left - 1 })
    }
    return NextResponse.json({ wait: 'busy' })
  }

  if (action === 'result') {
    const id = String(body.targetId || '')
    const ok = body.ok === true
    const { data: t } = await anyDb(db).from('reconnect_targets').select('*').eq('id', id).eq('user_id', ownerId).maybeSingle()
    if (!t) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    const reason = ok ? null : String(body.reason || 'SCOUT did not say').slice(0, 200)
    await anyDb(db).from('reconnect_targets').update({ state: ok ? 'sent' : 'failed', reason, sent_at: ok ? now.toISOString() : null, leased_at: null, updated_at: now.toISOString() }).eq('id', id)
    if (ok) {
      const text = (Array.isArray(body.segments) ? body.segments : []).map(String).join('\n\n').slice(0, 6000)
      if (t.asin) { try { await anyDb(db).from('campaigns').update({ messaged_at: now.toISOString(), ...(text ? { last_message: text.slice(0, 4000) } : {}) }).eq('user_id', ownerId).eq('asin', t.asin) } catch { /* best effort */ } }
      try { await anyDb(db).from('brand_messages').insert({ user_id: ownerId, brand_name: t.brand_name, direction: 'outbound', channel: 'cc', body: text || '(reconnect message)' }) } catch { /* best effort */ }
    }
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
