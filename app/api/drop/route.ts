// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET  /api/drop — the creator's recent drops, each video's wishes and
//                  results, and the last Liftoff batch whose choices a new
//                  drop copies.
// POST /api/drop — { action } — make a drop, link it to the Liftoff batch it
//                  built, move its state, and record each blog and TRYBE result.
//
// Drop (open to Pro; the switch is lib/labs-preview, the plan lib/drop-plan).
// This route only keeps
// the record. The work goes through the routes that already do it: Liftoff's
// batch routes, /api/blog/schedule-publish, and SCOUT for TRYBE. Each result
// is written after that route or SCOUT answered, never before.
//
// CLAIMED, NOT RACED. The Drop page and SCOUT's background tab can both look
// at the same drop. A blog post or a TRYBE send starts only for the caller
// whose claim moved the row out of its waiting state, so neither is done twice.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { canUsePreview, trybeAccess } from '@/lib/labs-preview'
import { DROP_MAX, TRYBE_DROP_MAX, trybeAlone, EXTRA_PLACES, placeFits, readSettings, type LastBatch } from '@/lib/drop-plan'

export const runtime = 'nodejs'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any

const DROP_STATES = ['draft', 'building', 'preparing', 'needs_you', 'launched', 'done', 'failed'] as const
const DRAFT_SQL = 'Keeping the drop you are setting up needs migration 438 in the database first.'
const TRYBE_DONE = ['in_review', 'sent_unconfirmed', 'failed'] as const
const missing = (m?: string) => /drops|drop_items/.test(m || '') && /does not exist|could not find|schema cache/i.test(m || '')
const NEEDS_SQL = 'Drop needs migration 436 in the database first.'
const PLACES_SQL = 'TikTok, Instagram, Shorts, pins, Group posts, clips and saved plans need migration 437 in the database first.'
const missingPlaces = (m?: string) => /drop_sends|drop_plans/.test(m || '') && /does not exist|could not find|schema cache/i.test(m || '')
const SEND_COLS = 'id,drop_item_id,drop_id,place,state,detail,url,ref_id,payload,at,updated_at'
/** The places a drop_sends row may name (lib/drop-plan PLACES). */
const SEND_PLACES = new Set<string>(EXTRA_PLACES)
const SEND_DONE = ['done', 'failed', 'needs_you'] as const
/** A blog post or TRYBE send quiet this long stopped with the page that ran
 *  it (lib/drop-plan STALE_MS). */
const STALE_MS = 20 * 60_000

const DROP_COLS = 'id,name,state,note,batch_id,settings_from,launched_at,created_at,updated_at'
const ITEM_COLS = 'id,drop_id,position,file_name,source_url,mime_type,size_bytes,duration_seconds,width,height,kind,asin,title,to_liftoff,to_blog,to_trybe,launch_item_id,'
  + 'blog_state,blog_detail,blog_post_id,blog_url,blog_at,trybe_state,trybe_brand_id,trybe_brand_name,trybe_program_id,trybe_angle_id,trybe_product_ids,trybe_exclusive,trybe_notes,'
  + 'trybe_submission_id,trybe_detail,trybe_steps,trybe_at,updated_at'

async function gate() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const { data: intg } = await (supabase as Sb).from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (canUsePreview('drop', intg?.tier)) return { userId: user.id as string, sb: supabase as Sb, trybeOnly: false }
  // TRYBE MVP FREE AND TRYBE MVP PLUS (lib/trybe-free, lib/trybe-plan): their
  // Upload videos and the Video Builder's Send to TRYBE keep the same record
  // here (components/labs/TrybeUpload, TrybeStudioVideos), so a TRYBE account
  // may make a drop of TRYBE sends only, and record each send. Liftoff, the
  // blog and every other place stay Pro (trybeOnlyRefusal).
  if (trybeAccess(intg?.tier) === 'free') return { userId: user.id as string, sb: supabase as Sb, trybeOnly: true }
  return { error: NextResponse.json({ error: 'Drop is part of Pro.' }, { status: 403 }) }
}

/** The actions a TRYBE account may call: a drop of TRYBE sends, and each send's record. */
const TRYBE_ONLY_ACTIONS = new Set(['create', 'trybe_set', 'trybe_claim', 'trybe_step', 'trybe_done'])
const TRYBE_ONLY_WORDS = 'On your plan this sends to TRYBE only. Liftoff, the blog and the other places are part of Pro.'

/** Why a TRYBE account may not make this call, or null when it may: only the
 *  TRYBE actions, and a new drop only when every video goes to a TRYBE brand
 *  and to nothing else. */
function trybeOnlyRefusal(action: string, body: Record<string, unknown>): string | null {
  if (!TRYBE_ONLY_ACTIONS.has(action)) return TRYBE_ONLY_WORDS
  if (action !== 'create') return null
  const list = Array.isArray(body.items) ? (body.items as NewItem[]) : []
  const elsewhere = list.some((i) => !i || i.toTrybe !== true || !s(i.trybe?.brandId, 80) || i.toLiftoff === true || i.toBlog === true || (Array.isArray(i.places) && i.places.length > 0))
  return elsewhere ? TRYBE_ONLY_WORDS : null
}

/** The last Liftoff batch the creator actually launched: its choices are the
 *  ones they stood behind. Read with the creator's own session. */
async function lastLaunched(sb: Sb, userId: string): Promise<(LastBatch & { created_at: string }) | null> {
  const base = 'id,name,created_at,cta,cta_chosen,thumbnail,thumbnail_chosen,markets,daily_slots,timezone'
  const { data } = await sb.from('launch_batches').select(base).eq('user_id', userId)
    .in('state', ['launching', 'launched']).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!data) return null
  // The later columns one at a time: a database without one still copies the rest.
  const extra: Record<string, unknown> = {}
  for (const col of ['notify_subscribers', 'playlist_id', 'studio_options', 'send_to_youtube', 'youtube_channel_id']) {
    const { data: r, error } = await sb.from('launch_batches').select(col).eq('id', data.id).maybeSingle()
    if (!error && r) extra[col] = r[col]
  }
  return { ...data, ...extra }
}

export async function GET() {
  const g = await gate()
  if ('error' in g) return g.error
  // The Drop page itself is Pro: a TRYBE account only records its TRYBE sends.
  if (g.trybeOnly) return NextResponse.json({ error: 'Drop is part of Pro.' }, { status: 403 })
  const admin = createAdminClient() as Sb
  const { data: drops, error } = await admin.from('drops').select(DROP_COLS).eq('user_id', g.userId).neq('state', 'draft')
    .order('created_at', { ascending: false }).limit(8)
  const available = !error
  if (error && !missing(error.message)) return NextResponse.json({ error: error.message }, { status: 500 })
  let items: Array<Record<string, unknown>> = []
  const ids = (drops ?? []).map((d: { id: string }) => d.id)
  if (ids.length) {
    // When a video's file was removed to save space (migration 482), so its card says so.
    let { data: rows, error: iErr } = await admin.from('drop_items').select(`${ITEM_COLS},file_removed_at`).in('drop_id', ids).order('position', { ascending: true })
    if (iErr && /file_removed_at/.test(iErr.message)) ({ data: rows, error: iErr } = await admin.from('drop_items').select(ITEM_COLS).in('drop_id', ids).order('position', { ascending: true }))
    if (iErr) return NextResponse.json({ error: iErr.message }, { status: 500 })
    items = rows ?? []
  }
  // Every other place each video goes (migration 437), on its own read: a
  // database without it still shows the drops, and says the places need it.
  let sends: Array<Record<string, unknown>> = []
  let placesAvailable = true
  if (ids.length) {
    const { data: srows, error: sErr } = await admin.from('drop_sends').select(SEND_COLS).in('drop_id', ids)
    if (sErr) placesAvailable = false
    else sends = srows ?? []
  } else {
    const { error: sErr } = await admin.from('drop_sends').select('id').limit(1)
    if (sErr) placesAvailable = false
  }
  const { data: planRow, error: pErr } = await admin.from('drop_plans').select('plans').eq('user_id', g.userId).maybeSingle()
  if (pErr) placesAvailable = false
  // THE DROP ON THE PAGE, being set up (migration 438 keeps its choices).
  let draft: Record<string, unknown> | null = null
  let draftAvailable = available
  if (available) {
    const { data: d } = await admin.from('drops').select(DROP_COLS).eq('user_id', g.userId).eq('state', 'draft')
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (d) {
      const { data: rows } = await admin.from('drop_items').select(ITEM_COLS).eq('drop_id', d.id).order('position', { ascending: true })
      const { data: wishes, error: wErr } = await admin.from('drop_items').select('id,wish').eq('drop_id', d.id)
      if (wErr) draftAvailable = false
      const wishOf = new Map(((wishes ?? []) as Array<{ id: string; wish: unknown }>).map((w) => [w.id, w.wish]))
      draft = { ...d, items: ((rows ?? []) as Array<{ id: string }>).map((i) => ({ ...i, wish: wishOf.get(i.id) ?? {} })) }
    } else {
      const { error: wErr } = await admin.from('drop_items').select('wish').limit(1)
      if (wErr) draftAvailable = false
    }
  }
  // THE TIMES ALREADY TAKEN: every video of this creator's going public on
  // YouTube from now on, so a new drop follows on instead of doubling up.
  const busy: string[] = []
  {
    const nowIso = new Date().toISOString()
    for (const col of ['planned_publish_at', 'publish_at']) {
      const { data: rows } = await admin.from('launch_items').select(col).eq('user_id', g.userId).gt(col, nowIso).limit(500)
      for (const r of (rows ?? []) as Array<Record<string, string | null>>) if (r[col]) busy.push(r[col] as string)
    }
  }
  const last = await lastLaunched(g.sb, g.userId)
  // A blog post needs a site to go to; said before Launch, not after.
  const { data: site } = await admin.from('wordpress_sites').select('id').eq('user_id', g.userId).limit(1).maybeSingle()
  return NextResponse.json({
    ok: true,
    available,
    needs: available ? null : NEEDS_SQL,
    last,
    hasBlogSite: !!site,
    max: DROP_MAX,
    placesAvailable,
    placesNeed: placesAvailable ? null : PLACES_SQL,
    draft,
    draftNeed: draftAvailable ? null : DRAFT_SQL,
    busy,
    plans: (planRow?.plans as Record<string, unknown> | undefined) ?? null,
    drops: (drops ?? []).map((d: { id: string }) => ({
      ...d,
      items: items.filter((i) => i.drop_id === d.id).map((i) => ({ ...i, sends: sends.filter((x) => x.drop_item_id === i.id) })),
    })),
  })
}

interface NewItem {
  fileName?: string; sourceUrl?: string; mimeType?: string; sizeBytes?: number; durationSeconds?: number; width?: number; height?: number
  kind?: string; asin?: string; title?: string; toLiftoff?: boolean; toBlog?: boolean; toTrybe?: boolean
  /** Every other place this video goes (lib/drop-plan EXTRA_PLACES). */
  places?: string[]
  /** The words for a vertical video's posts; empty lets MVP write them. */
  caption?: string
  /** Per place, what only the creator can choose (TikTok's who can see it). */
  options?: Record<string, Record<string, unknown>>
  trybe?: { brandId?: string; brandName?: string; programId?: string | null; angleId?: string | null; productIds?: string[]; exclusive?: boolean; notes?: string }
}

const s = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null
const n = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null)

/** What a place starts with: the creator's own words and choices, kept
 *  small. Only plain values; nothing here is ever run. */
function sendPayload(it: NewItem, place: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const caption = s(it.caption, 2000)
  if (caption) out.caption = caption
  const title = s(it.title, 100)
  if (title) out.title = title
  const opt = it.options && typeof it.options[place] === 'object' ? it.options[place] : null
  for (const [k, v] of Object.entries(opt ?? {}).slice(0, 12)) {
    if (!/^[a-zA-Z]{1,30}$/.test(k)) continue
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v
    else if (typeof v === 'string') out[k] = v.slice(0, 200)
  }
  return out
}

/** The TRYBE choice for one video, as columns. */
function trybeCols(t: NewItem['trybe'] | undefined) {
  return {
    trybe_brand_id: s(t?.brandId, 80), trybe_brand_name: s(t?.brandName, 120),
    trybe_program_id: s(t?.programId, 120), trybe_angle_id: s(t?.angleId, 80),
    trybe_product_ids: Array.isArray(t?.productIds) ? t!.productIds.map((x) => String(x).slice(0, 80)).slice(0, 10) : [],
    trybe_exclusive: t?.exclusive === true, trybe_notes: s(t?.notes, 2000),
  }
}

export async function POST(req: Request) {
  const g = await gate()
  if ('error' in g) return g.error
  const admin = createAdminClient() as Sb
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const action = String(body.action || '')
  // A TRYBE account: TRYBE sends only, nothing to Liftoff, the blog or another place.
  if (g.trybeOnly) {
    const refused = trybeOnlyRefusal(action, body)
    if (refused) return NextResponse.json({ error: refused }, { status: 403 })
  }
  const now = new Date().toISOString()
  const fail = (e: { message?: string } | null, status = 500) =>
    NextResponse.json({ error: missing(e?.message) ? NEEDS_SQL : (e?.message || 'Not saved.') }, { status: missing(e?.message) ? 503 : status })

  // ── a new drop ────────────────────────────────────────────────────────────
  if (action === 'create') {
    const list = (Array.isArray(body.items) ? body.items : []) as NewItem[]
    if (list.length === 0) return NextResponse.json({ error: 'Add a video first.' }, { status: 400 })
    // A DROP FOR TRYBE ALONE IS NOT A LIFTOFF BATCH (Seb, 2026-12-09, with 45
    // videos on TRYBE's Upload page): it is held to 100, not a batch's 20, so
    // a page already open sends them all on its next press, no reload.
    const cap = trybeAlone(list) ? TRYBE_DROP_MAX : DROP_MAX
    if (list.length > cap) return NextResponse.json({ error: cap === DROP_MAX ? `A drop holds ${DROP_MAX} videos. Launch these, then drop the rest in the next one.` : `One send to TRYBE holds ${cap} videos. Send these, then the rest.` }, { status: 400 })
    // THIS CREATOR'S OWN FILES in this project's storage, the same rule
    // Liftoff holds a video to: the drop hands these to YouTube, Amazon and
    // TRYBE with nobody watching.
    const own = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/instagram-videos/${g.userId}/`
    const bad = list.find((i) => !String(i.sourceUrl || '').startsWith(own))
    if (bad) return NextResponse.json({ error: `${bad.fileName || 'A video'} is not one of your uploads in MVP. Add it again.` }, { status: 400 })
    const { data: drop, error } = await admin.from('drops').insert({
      user_id: g.userId, name: s(body.name, 120) || 'Drop', state: 'building',
    }).select('id').single()
    if (error || !drop) return fail(error)
    const rows = list.map((i, position) => {
      const kind = i.kind === 'vertical' ? 'vertical' : 'long'
      const toLiftoff = kind === 'long' && i.toLiftoff === true
      // The blog writes from the YouTube video, so it only follows Liftoff.
      const toBlog = toLiftoff && i.toBlog === true
      const toTrybe = i.toTrybe === true && !!s(i.trybe?.brandId, 80)
      return {
        drop_id: drop.id, user_id: g.userId, position,
        file_name: s(i.fileName, 240), source_url: s(i.sourceUrl, 1000), mime_type: s(i.mimeType, 80),
        size_bytes: n(i.sizeBytes), duration_seconds: n(i.durationSeconds), width: n(i.width), height: n(i.height), kind,
        asin: s(i.asin, 300), title: s(i.title, 200),
        to_liftoff: toLiftoff, to_blog: toBlog, to_trybe: toTrybe,
        blog_state: toBlog ? 'wanted' : 'off', trybe_state: toTrybe ? 'wanted' : 'off',
        ...trybeCols(toTrybe ? i.trybe : undefined),
      }
    })
    const { data: made, error: iErr } = await admin.from('drop_items').insert(rows).select('id,position')
    if (iErr) {
      await admin.from('drops').delete().eq('id', drop.id)
      return fail(iErr)
    }
    // THE OTHER PLACES, one row each, only where the place fits the video
    // (a clip is cut from a long video, a TikTok is a vertical one).
    const sendRows: Array<Record<string, unknown>> = []
    for (const m of (made ?? []) as Array<{ id: string; position: number }>) {
      const it = list[m.position]
      const kind = rows[m.position].kind as 'long' | 'vertical'
      const toLiftoff = rows[m.position].to_liftoff
      for (const place of new Set((Array.isArray(it?.places) ? it.places : []).map(String))) {
        if (!SEND_PLACES.has(place) || !placeFits(place, kind, toLiftoff, rows[m.position].to_blog)) continue
        sendRows.push({ drop_item_id: m.id, drop_id: drop.id, user_id: g.userId, place, state: 'wanted', payload: sendPayload(it, place) })
      }
    }
    let placesSaved = true
    if (sendRows.length) {
      const { error: sErr } = await admin.from('drop_sends').insert(sendRows)
      if (sErr) placesSaved = false
    }
    // Nothing for Liftoff: the drop has no batch to build.
    if (!rows.some((r) => r.to_liftoff)) await admin.from('drops').update({ state: 'launched', launched_at: now, updated_at: now }).eq('id', drop.id)
    // SAID, NOT DROPPED: places asked for that could not be kept.
    return NextResponse.json({ ok: true, id: drop.id, items: made ?? [], places: sendRows.length, placesSaved,
      ...(placesSaved ? {} : { placesError: PLACES_SQL }) })
  }

  // Everything below acts on one of this creator's drops or videos.
  const dropId = s(body.dropId, 60)
  const itemId = s(body.itemId, 60)

  // ── the drop being set up on the page ────────────────────────────────────
  if (action === 'draft_start') {
    const { data: have } = await admin.from('drops').select('id').eq('user_id', g.userId).eq('state', 'draft')
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (have) return NextResponse.json({ ok: true, id: have.id })
    const { data: made, error } = await admin.from('drops').insert({ user_id: g.userId, name: s(body.name, 120) || 'Drop', state: 'draft' }).select('id').single()
    if (error || !made) return fail(error)
    return NextResponse.json({ ok: true, id: made.id })
  }
  /** A draft video of this creator's, with its drop. */
  const draftItem = async (id: string | null) => {
    if (!id) return null
    const { data } = await admin.from('drop_items').select('id,drop_id,launch_item_id').eq('id', id).eq('user_id', g.userId).maybeSingle()
    if (!data) return null
    const { data: d } = await admin.from('drops').select('id,state,batch_id').eq('id', data.drop_id).maybeSingle()
    return d?.state === 'draft' ? { ...data, drop: d } : null
  }
  if (action === 'draft_add') {
    if (!dropId) return NextResponse.json({ error: 'No drop.' }, { status: 400 })
    const { data: d } = await admin.from('drops').select('id,state').eq('id', dropId).eq('user_id', g.userId).maybeSingle()
    if (d?.state !== 'draft') return NextResponse.json({ error: 'That drop has launched. Drop the video again.' }, { status: 409 })
    const it = (body.item ?? {}) as NewItem
    const own = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/instagram-videos/${g.userId}/`
    if (!String(it.sourceUrl || '').startsWith(own)) return NextResponse.json({ error: `${it.fileName || 'The video'} is not one of your uploads in MVP. Add it again.` }, { status: 400 })
    const { count } = await admin.from('drop_items').select('id', { count: 'exact', head: true }).eq('drop_id', dropId)
    if ((count ?? 0) >= DROP_MAX) return NextResponse.json({ error: `A drop holds ${DROP_MAX} videos.` }, { status: 400 })
    const { data: made, error } = await admin.from('drop_items').insert({
      drop_id: dropId, user_id: g.userId, position: count ?? 0,
      file_name: s(it.fileName, 240), source_url: s(it.sourceUrl, 1000), mime_type: s(it.mimeType, 80),
      size_bytes: n(it.sizeBytes), duration_seconds: n(it.durationSeconds), width: n(it.width), height: n(it.height),
      kind: it.kind === 'vertical' ? 'vertical' : 'long', asin: s(it.asin, 300), title: s(it.title, 200),
    }).select('id').single()
    if (error || !made) return fail(error)
    return NextResponse.json({ ok: true, id: made.id })
  }
  if (action === 'draft_item') {
    const di = await draftItem(itemId)
    if (!di) return NextResponse.json({ error: 'That video is not in the drop you are setting up.' }, { status: 404 })
    const patch: Record<string, unknown> = { updated_at: now }
    if (typeof body.asin === 'string') patch.asin = s(body.asin, 300)
    if (typeof body.title === 'string') patch.title = s(body.title, 200)
    if (body.launchItemId === null || typeof body.launchItemId === 'string') patch.launch_item_id = body.launchItemId ? s(body.launchItemId, 60) : null
    const { error } = await admin.from('drop_items').update(patch).eq('id', di.id)
    if (error) return fail(error)
    // The choices, on their own: before migration 438 the rest still saves.
    if (body.wish && typeof body.wish === 'object') {
      const raw = JSON.stringify(body.wish)
      if (raw.length > 8000) return NextResponse.json({ error: 'Too much to keep for one video.' }, { status: 400 })
      const { error: wErr } = await admin.from('drop_items').update({ wish: body.wish }).eq('id', di.id)
      if (wErr) return NextResponse.json({ ok: true, wishSaved: false, wishError: DRAFT_SQL })
    }
    return NextResponse.json({ ok: true, wishSaved: true })
  }
  if (action === 'draft_remove') {
    const di = await draftItem(itemId)
    if (!di) return NextResponse.json({ error: 'That video is not in the drop you are setting up.' }, { status: 404 })
    const { error } = await admin.from('drop_items').delete().eq('id', di.id)
    return error ? fail(error) : NextResponse.json({ ok: true, launchItemId: di.launch_item_id ?? null })
  }
  if (action === 'draft_launch') {
    // THE CHOICES BECOME THE DROP: each video's places as rows, and the drop
    // starts. Liftoff's own Launch is pressed by the steps (lib/drop-run).
    if (!dropId) return NextResponse.json({ error: 'No drop.' }, { status: 400 })
    const { data: d } = await admin.from('drops').select('id,state,batch_id').eq('id', dropId).eq('user_id', g.userId).maybeSingle()
    if (d?.state !== 'draft') return NextResponse.json({ error: 'This drop has already launched.' }, { status: 409 })
    const list = (Array.isArray(body.items) ? body.items : []) as Array<NewItem & { id?: string }>
    const { data: rowsNow } = await admin.from('drop_items').select('id,kind,launch_item_id').eq('drop_id', dropId)
    const byId = new Map(((rowsNow ?? []) as Array<{ id: string; kind: string; launch_item_id: string | null }>).map((r) => [r.id, r]))
    const sendRows: Array<Record<string, unknown>> = []
    let anyLiftoff = false
    for (const it of list) {
      const row = it.id ? byId.get(it.id) : null
      if (!row) continue
      const kind = row.kind === 'vertical' ? 'vertical' : 'long'
      const toLiftoff = kind === 'long' && it.toLiftoff === true && !!row.launch_item_id
      const toBlog = toLiftoff && it.toBlog === true
      const toTrybe = it.toTrybe === true && !!s(it.trybe?.brandId, 80)
      if (toLiftoff) anyLiftoff = true
      const { error: uErr } = await admin.from('drop_items').update({
        asin: s(it.asin, 300), title: s(it.title, 200), to_liftoff: toLiftoff, to_blog: toBlog, to_trybe: toTrybe,
        blog_state: toBlog ? 'wanted' : 'off', trybe_state: toTrybe ? 'wanted' : 'off', ...trybeCols(toTrybe ? it.trybe : undefined), updated_at: now,
      }).eq('id', row.id)
      if (uErr) return fail(uErr)
      for (const place of new Set((Array.isArray(it.places) ? it.places : []).map(String))) {
        if (!SEND_PLACES.has(place) || !placeFits(place, kind, toLiftoff, toBlog)) continue
        sendRows.push({ drop_item_id: row.id, drop_id: dropId, user_id: g.userId, place, state: 'wanted', payload: sendPayload(it, place) })
      }
    }
    // Videos the page no longer shows are not sent anywhere.
    const keep = new Set(list.map((x) => x.id).filter(Boolean) as string[])
    const gone = [...byId.keys()].filter((id) => !keep.has(id))
    if (gone.length) await admin.from('drop_items').delete().in('id', gone)
    let placesSaved = true
    if (sendRows.length) {
      const { error: sErr } = await admin.from('drop_sends').upsert(sendRows, { onConflict: 'drop_item_id,place', ignoreDuplicates: true })
      if (sErr) placesSaved = false
    }
    const state = anyLiftoff && d.batch_id ? 'preparing' : 'launched'
    const { error: dErr } = await admin.from('drops').update({ state, name: s(body.name, 120) || 'Drop', updated_at: now, ...(state === 'launched' ? { launched_at: now } : {}) })
      .eq('id', dropId).eq('user_id', g.userId).eq('state', 'draft')
    if (dErr) return fail(dErr)
    return NextResponse.json({ ok: true, state, places: sendRows.length, placesSaved, ...(placesSaved ? {} : { placesError: PLACES_SQL }) })
  }

  if (action === 'link') {
    if (!dropId) return NextResponse.json({ error: 'No drop.' }, { status: 400 })
    const state = DROP_STATES.includes(body.state as typeof DROP_STATES[number]) ? body.state : 'preparing'
    // A draft's batch is linked without starting it.
    if (body.keepDraft === true) {
      const { error } = await admin.from('drops').update({ batch_id: s(body.batchId, 60), settings_from: s(body.settingsFrom, 60), updated_at: now })
        .eq('id', dropId).eq('user_id', g.userId).eq('state', 'draft')
      return error ? fail(error) : NextResponse.json({ ok: true })
    }
    const { error } = await admin.from('drops').update({
      batch_id: s(body.batchId, 60), settings_from: s(body.settingsFrom, 60), state, note: s(body.note, 1000), updated_at: now,
    }).eq('id', dropId).eq('user_id', g.userId)
    if (error) return fail(error)
    for (const l of (Array.isArray(body.links) ? body.links : []) as Array<{ id?: string; launchItemId?: string }>) {
      if (!l?.id || !l.launchItemId) continue
      await admin.from('drop_items').update({ launch_item_id: l.launchItemId, updated_at: now }).eq('id', l.id).eq('user_id', g.userId)
    }
    return NextResponse.json({ ok: true })
  }

  if (action === 'state') {
    if (!dropId || !DROP_STATES.includes(body.state as typeof DROP_STATES[number])) return NextResponse.json({ error: 'No drop or state.' }, { status: 400 })
    const patch: Record<string, unknown> = { state: body.state, note: s(body.note, 1000), updated_at: now }
    if (body.state === 'launched') patch.launched_at = now
    const { error } = await admin.from('drops').update(patch).eq('id', dropId).eq('user_id', g.userId)
    return error ? fail(error) : NextResponse.json({ ok: true })
  }

  if (action === 'plans_save') {
    const plans = (body.plans && typeof body.plans === 'object') ? body.plans as Record<string, unknown> : null
    if (!plans) return NextResponse.json({ error: 'No plan.' }, { status: 400 })
    const clean: Record<string, unknown> = {}
    for (const kind of ['long', 'vertical']) {
      const list = Array.isArray(plans[kind]) ? (plans[kind] as unknown[]).map(String) : []
      clean[kind] = [...new Set(list)].filter((x) => x === 'liftoff' || x === 'blog' || x === 'trybe' || SEND_PLACES.has(x)).slice(0, 20)
    }
    // THE SETUP, cleaned to plain values (lib/drop-plan readSettings). The
    // CTA and thumbnail look are checked again by Liftoff when a drop's batch
    // takes them, exactly as if they were picked in Liftoff.
    const st = readSettings(plans.settings)
    if (st) {
      if (JSON.stringify(st).length > 20_000) return NextResponse.json({ error: 'That setup is too large to keep.' }, { status: 400 })
      clean.settings = st
    }
    const { error } = await admin.from('drop_plans').upsert({ user_id: g.userId, plans: clean, updated_at: now }, { onConflict: 'user_id' })
    if (error) return NextResponse.json({ error: missingPlaces(error.message) ? PLACES_SQL : error.message }, { status: missingPlaces(error.message) ? 503 : 500 })
    return NextResponse.json({ ok: true, plans: clean })
  }

  // ── one other place for one video: claimed, progress, result ─────────────
  const sendId = s(body.sendId, 60)
  if (action === 'send_claim' || action === 'send_step' || action === 'send_done' || action === 'send_again') {
    if (!sendId) return NextResponse.json({ error: 'No place.' }, { status: 400 })
    const sendFail = (e: { message?: string }) => NextResponse.json({ error: missingPlaces(e.message) ? PLACES_SQL : e.message }, { status: missingPlaces(e.message) ? 503 : 500 })
    const row = () => admin.from('drop_sends').update({ updated_at: now }).eq('id', sendId).eq('user_id', g.userId)
    if (action === 'send_claim') {
      // `again`: one that stopped with its page, quiet past STALE_MS.
      let { data, error } = await admin.from('drop_sends').update({ state: 'sending', detail: null, updated_at: now })
        .eq('id', sendId).eq('user_id', g.userId).eq('state', 'wanted').select(SEND_COLS)
      if (!error && (data ?? []).length === 0 && body.again === true) {
        ({ data, error } = await admin.from('drop_sends').update({ state: 'sending', detail: null, updated_at: now })
          .eq('id', sendId).eq('user_id', g.userId).eq('state', 'sending').lt('updated_at', new Date(Date.now() - STALE_MS).toISOString()).select(SEND_COLS))
      }
      if (error) return sendFail(error)
      return NextResponse.json({ ok: true, claimed: (data ?? []).length === 1, send: (data ?? [])[0] ?? null })
    }
    if (action === 'send_step') {
      await row().update({ detail: s(body.detail, 300), updated_at: now }).eq('state', 'sending')
      return NextResponse.json({ ok: true })
    }
    if (action === 'send_done') {
      const state = SEND_DONE.includes(body.state as typeof SEND_DONE[number]) ? body.state : 'failed'
      const patch: Record<string, unknown> = { state, detail: s(body.detail, 600), url: s(body.url, 1000), ref_id: s(body.refId, 200), at: now, updated_at: now }
      if (body.payload && typeof body.payload === 'object') patch.payload = body.payload
      // Back to waiting: a step that needs YouTube first, or a later pass.
      if (body.state === 'wanted') patch.state = 'wanted'
      const { error } = await admin.from('drop_sends').update(patch).eq('id', sendId).eq('user_id', g.userId).eq('state', 'sending')
      return error ? sendFail(error) : NextResponse.json({ ok: true })
    }
    // send_again: a place that failed or needs the creator goes back in line,
    // and a finished drop opens again so a pass looks at it.
    const { data, error } = await admin.from('drop_sends').update({ state: 'wanted', detail: null, updated_at: now })
      .eq('id', sendId).eq('user_id', g.userId).in('state', ['failed', 'needs_you']).select('id,drop_id')
    if (error) return sendFail(error)
    const r = (data ?? [])[0] as { drop_id?: string } | undefined
    if (r?.drop_id) await admin.from('drops').update({ state: 'launched', updated_at: now }).eq('id', r.drop_id).eq('user_id', g.userId).eq('state', 'done')
    return NextResponse.json({ ok: true, queued: !!r })
  }

  if (action === 'delete') {
    if (!dropId) return NextResponse.json({ error: 'No drop.' }, { status: 400 })
    // The record only. The Liftoff batch, the blog posts and anything sent to
    // TRYBE stay where they went.
    const { error } = await admin.from('drops').delete().eq('id', dropId).eq('user_id', g.userId)
    return error ? fail(error) : NextResponse.json({ ok: true })
  }

  if (!itemId) return NextResponse.json({ error: 'No video.' }, { status: 400 })

  // ── the blog post: claimed, then its result ───────────────────────────────
  if (action === 'blog_claim') {
    const { data, error } = await admin.from('drop_items').update({ blog_state: 'writing', blog_detail: null, updated_at: now })
      .eq('id', itemId).eq('user_id', g.userId).eq('to_blog', true).eq('blog_state', 'wanted').select('id')
    if (error) return fail(error)
    return NextResponse.json({ ok: true, claimed: (data ?? []).length === 1 })
  }
  if (action === 'blog_again') {
    // Back in line for the next pass: a post that failed, or one whose page
    // closed before the answer came and has been quiet long enough that
    // nobody is still writing it.
    const back = () => admin.from('drop_items').update({ blog_state: 'wanted', blog_detail: null, updated_at: now })
      .eq('id', itemId).eq('user_id', g.userId).eq('to_blog', true)
    let { data, error } = await back().eq('blog_state', 'failed').select('id,drop_id')
    if (!error && (data ?? []).length === 0) ({ data, error } = await back().eq('blog_state', 'writing').lt('updated_at', new Date(Date.now() - STALE_MS).toISOString()).select('id,drop_id'))
    if (error) return fail(error)
    const row = (data ?? [])[0] as { drop_id?: string } | undefined
    // A finished drop opens again, or no pass would look at it.
    if (row?.drop_id) await admin.from('drops').update({ state: 'launched', updated_at: now }).eq('id', row.drop_id).eq('user_id', g.userId).eq('state', 'done')
    return NextResponse.json({ ok: true, queued: !!row })
  }
  if (action === 'blog_done') {
    const ok = body.ok === true
    const { error } = await admin.from('drop_items').update({
      blog_state: ok ? 'scheduled' : 'failed', blog_detail: s(body.detail, 600),
      blog_post_id: ok ? s(body.postId, 60) : null, blog_url: ok ? s(body.url, 600) : null, blog_at: ok ? s(body.at, 40) : null, updated_at: now,
    }).eq('id', itemId).eq('user_id', g.userId).eq('blog_state', 'writing')
    return error ? fail(error) : NextResponse.json({ ok: true })
  }

  // ── TRYBE: chosen, claimed, progress, result ──────────────────────────────
  if (action === 'trybe_set') {
    // The brand and choices for a vertical video, before or after the drop.
    const t = body.trybe as NewItem['trybe']
    if (!s(t?.brandId, 80)) return NextResponse.json({ error: 'Pick a brand.' }, { status: 400 })
    const { error } = await admin.from('drop_items').update({ to_trybe: true, ...trybeCols(t), updated_at: now })
      .eq('id', itemId).eq('user_id', g.userId).in('trybe_state', ['off', 'wanted', 'failed'])
    if (error) return fail(error)
    await admin.from('drop_items').update({ trybe_state: 'wanted' }).eq('id', itemId).eq('user_id', g.userId).eq('trybe_state', 'off')
    return NextResponse.json({ ok: true })
  }
  if (action === 'trybe_claim') {
    // A send that stopped with the page, or one TRYBE took without listing
    // it yet, goes again only when the creator says so.
    const from = body.again === true ? ['wanted', 'failed', 'sent_unconfirmed'] : ['wanted', 'failed']
    const claim = () => admin.from('drop_items').update({ trybe_state: 'sending', trybe_detail: 'Starting', trybe_steps: [], trybe_at: now, updated_at: now })
      .eq('id', itemId).eq('user_id', g.userId).eq('to_trybe', true)
    let { data, error } = await claim().in('trybe_state', from).select(ITEM_COLS)
    if (!error && (data ?? []).length === 0 && body.again === true) {
      ({ data, error } = await claim().eq('trybe_state', 'sending').lt('updated_at', new Date(Date.now() - STALE_MS).toISOString()).select(ITEM_COLS))
    }
    if (error) return fail(error)
    return NextResponse.json({ ok: true, claimed: (data ?? []).length === 1, item: (data ?? [])[0] ?? null })
  }
  if (action === 'trybe_step') {
    await admin.from('drop_items').update({ trybe_detail: s(body.detail, 300), updated_at: now })
      .eq('id', itemId).eq('user_id', g.userId).eq('trybe_state', 'sending')
    return NextResponse.json({ ok: true })
  }
  if (action === 'trybe_done') {
    const state = TRYBE_DONE.includes(body.state as typeof TRYBE_DONE[number]) ? body.state : 'failed'
    const steps = (Array.isArray(body.steps) ? body.steps : []).map((x) => String(x).slice(0, 300)).slice(-60)
    const { error } = await admin.from('drop_items').update({
      trybe_state: state, trybe_submission_id: s(body.submissionId, 80), trybe_detail: s(body.detail, 600), trybe_steps: steps, trybe_at: now, updated_at: now,
    }).eq('id', itemId).eq('user_id', g.userId).eq('trybe_state', 'sending')
    return error ? fail(error) : NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
