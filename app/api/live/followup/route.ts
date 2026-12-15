// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// /api/live/followup — Amazon Live follow-up (lib/live-followup.ts). Pro
// (lib/labs-preview.ts live_followup).
//
// GET                         the creator's follow-ups, newest first
// GET  ?id=                   one follow-up (without the transcript)
// POST { action: 'create', replayUrl, planId?, read }      read = what SCOUT found
// POST { action: 'transcribe', id }    pull the audio and transcribe it
// POST { action: 'match', id }         find each product's moment
// POST { action: 'frame', id, asin }   a still from the moment, and where the speaker is
// POST { action: 'clip', id, asin, cropX?, layout? }   cut that product's clip,
//                                      framed on the speaker (or where the creator set)
// POST { action: 'roundup', id }       the "everything I showed" post, as text
// POST { action: 'delete', id }
//
// Nothing here posts anywhere. Each step is its own request so none runs past
// the time limit, and each stores what happened, failure included.
// Needs migration 394.

import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { canUsePreview } from '@/lib/labs-preview'
import { videoEditingOpen, videoEditingOffBody } from '@/lib/video-editing'
import { spendGate } from '@/lib/ai-spend'
import { pickStream, wordsInWindow, composeRoundup, cropXForFace, type LiveMoment, type LiveProduct } from '@/lib/live-followup'
import { streamAudio, transcribeLive, matchMoments, renderLiveClip, liveFrame, findSpeaker } from '@/lib/live-followup-server'
import { resolveClipLinks } from '@/lib/reel-caption'
import { broadcastIdOf } from '@/lib/amazon-live-page'
import { fetchProductFactsMany } from '@/services/amazon'
import type { TranscriptCue } from '@/lib/shorts-types'
import { amazonLiveLimit } from '@/lib/amazon-live-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const COLS = 'id,plan_id,replay_url,title,stream_url,page_asins,duration_sec,audio_url,moments,missing,state,error,created_at,updated_at'
const missingTable = (m?: string) => /live_followups/.test(m || '') && /does not exist|could not find/i.test(m || '')

async function gate(mode: 'read' | 'paid' = 'paid') {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Sign in first.' }, { status: 401 }) }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: intg } = await (supabase as any).from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  // Its clips are video editing, switched off for members (lib/video-editing): said as that, never as a plan to buy.
  if (!videoEditingOpen(intg?.tier)) return { error: NextResponse.json(videoEditingOffBody(), { status: 403 }) }
  if (!canUsePreview('live_followup', intg?.tier)) return { error: NextResponse.json({ error: 'Live follow-up is part of the Pro plan.', upgrade: true }, { status: 403 }) }
  // The monthly spend ceiling, like every other paid route. Follow-up runs
  // Whisper on the replay and Claude on the moments, and was the one paid
  // feature with no backstop at all. Reads (GET) pass through: they cost nothing.
  if (mode === 'paid') {
    const blocked = await spendGate(user.id, intg?.tier)
    if (blocked) return { error: blocked }
  }
  return { userId: user.id as string, tier: (intg?.tier as string | null) ?? null }
}

export async function GET(req: NextRequest) {
  const g = await gate('read')
  if ('error' in g) return g.error
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const id = req.nextUrl.searchParams.get('id')
  if (id) {
    const { data, error } = await admin.from('live_followups').select(COLS).eq('id', id).eq('user_id', g.userId).maybeSingle()
    if (error) return NextResponse.json({ error: missingTable(error.message) ? 'Migration 394 has not been run.' : error.message, needsMigration: missingTable(error.message) ? 394 : undefined }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    return NextResponse.json({ followup: data })
  }
  const { data, error } = await admin.from('live_followups').select('id,title,state,error,moments,created_at').eq('user_id', g.userId).order('created_at', { ascending: false }).limit(20)
  if (error) return NextResponse.json({ error: missingTable(error.message) ? 'Migration 394 has not been run.' : error.message, needsMigration: missingTable(error.message) ? 394 : undefined, followups: [] })
  return NextResponse.json({ followups: data ?? [] })
}

export async function POST(req: NextRequest) {
  const g = await gate()
  if ('error' in g) return g.error
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const action = String(body.action || '')

  if (action === 'create') {
    const replayUrl = String(body.replayUrl || '').trim()
    if (!/^https:\/\/(www\.)?amazon\.com\/live\//i.test(replayUrl)) return NextResponse.json({ error: 'Paste the replay link from amazon.com/live.' }, { status: 400 })
    // THE BROADCAST, NAMED. Without its id the page cannot be read here, and
    // the stream would be whatever the request said it was: any https address,
    // fetched and transcribed by MVP's video service on MVP's account.
    const broadcastId = broadcastIdOf(replayUrl)
    if (!broadcastId) return NextResponse.json({ error: 'That link does not name a broadcast. Open the Live on amazon.com and copy the link from the address bar (it contains /live/broadcast/).' }, { status: 400 })
    const planId = typeof body.planId === 'string' && body.planId ? body.planId : null
    // THE REPLAY IS READ BY SCOUT, IN THE CREATOR'S BROWSER, NEVER BY MVP'S
    // SERVER (owner's decision 2026-12-07; lib/amazon-page-guard). This used
    // to fetch the amazon.com/live/broadcast page here first, for the
    // stream, the products shown and Amazon's own captions. Now the stream
    // and the products come from SCOUT's read, and the words always come
    // from the transcription step: Amazon's captions are no longer read.
    const read = (body.read || {}) as { streams?: unknown; asins?: unknown; title?: unknown; durationSec?: unknown }
    if (!body.read) {
      return NextResponse.json({
        error: 'MVP does not read Amazon Live pages from its server, so SCOUT reads this replay in your browser.',
        tryScout: true,
      }, { status: 422 })
    }
    // Only Amazon's own video file hosts (never an amazon.com page), and only
    // this broadcast's video.
    const amazonVideo = (x: string) => {
      try {
        const u = new URL(x)
        return u.protocol === 'https:' && /(?:^|\.)(?:cloudfront\.net|media-amazon\.com|live-video\.net|amazonvideo\.com)$/i.test(u.hostname)
          && u.pathname.toLowerCase().includes(broadcastId)
      } catch { return false }
    }
    const scoutStreams = (Array.isArray(read.streams) ? read.streams : []).map(String).filter(amazonVideo).slice(0, 20)
    const stream = pickStream(scoutStreams)
    if (!stream) {
      return NextResponse.json({
        error: 'SCOUT found no video for this Live on the replay page. Is the replay finished processing on Amazon?',
      }, { status: 422 })
    }
    const asins = (Array.isArray(read.asins) ? read.asins : []).map(String).filter((a) => /^[A-Z0-9]{10}$/.test(a)).slice(0, 60)
    // The Amazon plan: 4 follow-ups a month (lib/amazon-live-limit).
    const showCap = await amazonLiveLimit(g.userId, g.tier, 'followup')
    if (showCap) return showCap
    const { data, error } = await admin.from('live_followups').insert({
      user_id: g.userId, plan_id: planId, replay_url: replayUrl,
      title: String(read.title || '').slice(0, 200) || null,
      stream_url: stream, streams: scoutStreams, page_asins: asins,
      duration_sec: Number.isFinite(Number(read.durationSec)) ? Math.round(Number(read.durationSec)) : null,
      state: 'read',
    }).select(COLS).single()
    if (error) return NextResponse.json({ error: missingTable(error.message) ? 'Migration 394 has not been run.' : error.message }, { status: 500 })
    return NextResponse.json({ followup: data, source: 'scout', captions: null, words: 0 })
  }

  const id = String(body.id || '')
  const { data: row, error: rowErr } = await admin.from('live_followups').select('*').eq('id', id).eq('user_id', g.userId).maybeSingle()
  if (rowErr) return NextResponse.json({ error: rowErr.message }, { status: 500 })
  if (!row) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  const save = async (patch: Record<string, unknown>) => {
    const { data } = await admin.from('live_followups').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).select(COLS).single()
    return data
  }
  // A failure is stored on the row and returned, so the page shows the same
  // reason after a reload.
  const fail = async (error: string, status = 502) => NextResponse.json({ error, followup: await save({ error }) }, { status })

  if (action === 'delete') {
    await admin.from('live_followups').delete().eq('id', id).eq('user_id', g.userId)
    return NextResponse.json({ ok: true })
  }

  if (action === 'transcribe') {
    const audio = await streamAudio(row.stream_url, g.userId)
    if (!audio.ok) return fail(audio.error)
    const t = await transcribeLive(audio.url, g.userId, g.tier)
    if (!t.ok) return fail(t.error)
    const last = t.cues[t.cues.length - 1]?.end ?? null
    const followup = await save({ audio_url: audio.url, cues: t.cues, duration_sec: audio.durationSec ?? row.duration_sec ?? (last ? Math.ceil(last) : null), state: 'transcribed', error: null })
    return NextResponse.json({ followup, words: t.cues.length })
  }

  if (action === 'match') {
    const cues = (Array.isArray(row.cues) ? row.cues : []) as TranscriptCue[]
    if (!cues.length) return NextResponse.json({ error: 'Transcribe the replay first.' }, { status: 409 })
    const { products, unnamed } = await productsFor(admin, g.userId, row.plan_id, row.page_asins ?? [])
    const m = await matchMoments(products, cues, row.duration_sec ?? null, g.userId, g.tier)
    if (!m.ok) return fail(m.error)
    // A product shown that MVP could not name cannot be looked for in speech:
    // it is listed with the ones not found, never dropped without a word.
    const missing = [...m.missing, ...unnamed.map((asin) => ({ asin, title: `${asin} (no product name found)` }))]
    // CLIPS AND FRAMING ALREADY MADE ARE KEPT. Finding the products again
    // replaced every moment, so each clip and every hand-set framing vanished
    // without a word. A product found at the same time keeps all of it; one
    // found at a new time keeps the framing (same Live, same set) but not the
    // clip, which was cut from the old window.
    const before = new Map(((Array.isArray(row.moments) ? row.moments : []) as LiveMoment[]).map((x) => [x.asin, x]))
    const merged = m.moments.map((mo) => {
      const old = before.get(mo.asin)
      if (!old) return mo
      const keepFrame = { cropX: old.cropX, framing: old.framing, layout: old.layout, frameUrl: old.frameUrl, frameAspect: old.frameAspect, frameNote: old.frameNote }
      return old.startSec === mo.startSec && old.endSec === mo.endSec
        ? { ...mo, ...keepFrame, clipUrl: old.clipUrl, clipError: old.clipError }
        : { ...mo, ...keepFrame }
    })
    const followup = await save({ moments: merged, missing, state: 'matched', error: null })
    return NextResponse.json({ followup })
  }

  // FRAMING. One still from the moment, and where the speaker is in it, so
  // the 9:16 window sits on them instead of the middle of the frame.
  const uid = g.userId as string
  const tier = g.tier
  async function autoFrame(mo: LiveMoment): Promise<LiveMoment> {
    const at = mo.startSec + Math.min(20, (mo.endSec - mo.startSec) * 0.3)
    const f = await liveFrame(row.stream_url, at, uid)
    if (!f.ok) return { ...mo, cropX: mo.cropX ?? 0.5, framing: 'centre', frameNote: f.error }
    const sp = await findSpeaker(f.url, uid, tier)
    const faceX = sp.ok ? sp.faceX : null
    return {
      ...mo, frameUrl: f.url, frameAspect: f.aspect,
      cropX: faceX == null ? 0.5 : cropXForFace(faceX, f.aspect),
      framing: faceX == null ? 'centre' : 'auto',
      layout: mo.layout ?? 'center',
      frameNote: sp.ok ? (faceX == null ? 'No face was clear in this frame, so the middle is used.' : null) : sp.error,
    }
  }

  if (action === 'frame' || action === 'clip') {
    const asin = String(body.asin || '').toUpperCase()
    const moments = (Array.isArray(row.moments) ? row.moments : []) as LiveMoment[]
    const i = moments.findIndex((x) => x.asin === asin)
    if (i < 0) return NextResponse.json({ error: 'That product has no moment in this replay.' }, { status: 404 })
    let mo = moments[i]
    // The creator's own framing wins; otherwise MVP finds the speaker once.
    const x = Number(body.cropX)
    if (Number.isFinite(x) && x >= 0 && x <= 1) mo = { ...mo, cropX: Math.round(x * 1000) / 1000, framing: 'manual' }
    if (body.layout === 'split' || body.layout === 'center') mo = { ...mo, layout: body.layout }
    if (action === 'frame' || mo.cropX == null || body.refind === true) {
      const keepManual = mo.framing === 'manual' && action === 'clip' && body.refind !== true
      const framed = await autoFrame(mo)
      mo = keepManual ? { ...framed, cropX: mo.cropX, framing: 'manual' } : framed
    }
    if (action === 'frame') {
      moments[i] = mo
      return NextResponse.json({ followup: await save({ moments }) })
    }
    const words = wordsInWindow((Array.isArray(row.cues) ? row.cues : []) as TranscriptCue[], mo.startSec, mo.endSec)
    const r = await renderLiveClip(row.stream_url, mo.startSec, mo.endSec, words, g.userId, { cropX: mo.cropX, layout: mo.layout })
    moments[i] = { ...mo, clipUrl: r.ok ? r.url : (mo.clipUrl ?? null), clipError: r.ok ? null : r.error }
    const followup = await save({ moments })
    return r.ok ? NextResponse.json({ followup, clipUrl: r.url }) : NextResponse.json({ error: r.error, followup }, { status: 502 })
  }

  if (action === 'roundup') {
    const moments = (Array.isArray(row.moments) ? row.moments : []) as LiveMoment[]
    const products: Array<{ asin: string; title: string }> = moments.length
      ? moments.map((m) => ({ asin: m.asin, title: m.title }))
      : (await productsFor(admin, g.userId, row.plan_id, row.page_asins ?? [])).products.map((p) => ({ asin: p.asin, title: p.title }))
    if (!products.length) return NextResponse.json({ error: 'No products to list yet.' }, { status: 409 })
    let disclosure = ''
    const items: Array<{ title: string; link: string | null }> = []
    for (const p of products) {
      const links = await resolveClipLinks(admin, g.userId, { product: p.asin, productName: p.title, channel: 'facebook' })
      disclosure = disclosure || links.disclosure
      items.push({ title: p.title, link: links.productLink })
    }
    const noLink = items.filter((x) => !x.link).map((x) => x.title)
    return NextResponse.json({ text: composeRoundup({ title: row.title, items, disclosure }), noLink })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}

/** What to look for: the products SCOUT read off the replay page, in the
 *  order shown, then any in the show plan the page did not list. Each is named
 *  from the plan, the creator's storefront, videos and campaigns, then Amazon's
 *  Creators API and Keepa.
 *  Products no source could name come back as `unnamed`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function productsFor(admin: any, userId: string, planId: string | null, pageAsins: string[]): Promise<{ products: LiveProduct[]; unnamed: string[] }> {
  const plan = new Map<string, { title: string; plannedMin: number | null }>()
  if (planId) {
    const { data } = await admin.from('live_plans').select('plan').eq('id', planId).eq('user_id', userId).maybeSingle()
    for (const s of (Array.isArray(data?.plan?.segments) ? data.plan.segments : []) as Array<{ asin?: string; title?: string; startMin?: number }>) {
      const asin = String(s.asin || '').toUpperCase()
      if (/^[A-Z0-9]{10}$/.test(asin) && !plan.has(asin)) plan.set(asin, { title: String(s.title || ''), plannedMin: Number.isFinite(Number(s.startMin)) ? Number(s.startMin) : null })
    }
  }
  const order = [...new Set([...pageAsins.map((a) => a.toUpperCase()), ...plan.keys()])]
  const names = new Map<string, string>()
  for (const [a, p] of plan) if (p.title) names.set(a, p.title)
  const need = () => order.filter((a) => !names.get(a))
  const fill = (rows: Array<{ asin: string | null; title: string | null }> | null | undefined) => {
    for (const r of rows ?? []) { const a = String(r.asin || '').toUpperCase(); if (a && r.title && !names.get(a)) names.set(a, String(r.title)) }
  }
  if (need().length) fill((await admin.from('storefront_catalog').select('asin,title').eq('user_id', userId).in('asin', need())).data)
  if (need().length) fill((await admin.from('youtube_videos').select('asin,title').eq('user_id', userId).in('asin', need())).data)
  if (need().length) fill(((await admin.from('campaigns').select('asin,product_title').eq('user_id', userId).in('asin', need())).data ?? []).map((r: { asin: string; product_title: string | null }) => ({ asin: r.asin, title: r.product_title })))
  // Amazon's Creators API and Keepa for what is still unnamed, as one paced
  // batch (never Amazon's page; lib/amazon-page-guard).
  const rest = need().slice(0, 30)
  if (rest.length) {
    type Facts = Awaited<ReturnType<typeof fetchProductFactsMany>>
    const facts = await Promise.race<Facts>([
      fetchProductFactsMany(rest).catch((): Facts => new Map()),
      new Promise<Facts>((r) => setTimeout(() => r(new Map()), 25_000)),
    ])
    for (const [a, p] of facts) if (p?.title && !names.get(a)) names.set(a, p.title)
  }
  const products: LiveProduct[] = []
  const unnamed: string[] = []
  for (const a of order) {
    const t = names.get(a)
    if (t) products.push({ asin: a, title: t, plannedMin: plan.get(a)?.plannedMin ?? null })
    else unnamed.push(a)
  }
  return { products, unnamed }
}
