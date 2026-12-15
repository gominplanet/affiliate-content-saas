/**
 * /api/review-edit — the review editor (Labs, open to Pro since 2026-11-03).
 *
 * GET   the creator's videos, newest first, each with where it is, what MVP
 *       cut and why, where the B-roll went, and the finished files.
 * POST  { action }:
 *   add      { name, review: { url, name, bytes, more?: [{ url, name, bytes }] } | { driveId, name, more?: [{ driveId, name }] },
 *            broll?, product?, settings? }
 *            queue a video; it starts reading at once and carries on in the
 *            background (lib/review-edit-server). `more`: the files after the
 *            first, joined into one video in that order.
 *   product_titles { product }  ten titles for the product, to put on the
 *            video (lib/review-edit-callouts): from its ASIN, a link, or a name.
 *   uploaded_before { files: [{ name, bytes }] }  which files from the
 *            computer are already in a video (same name, same size), so a
 *            batch from the computer leaves them out (ComputerBatch).
 *   change   { id, settings?, restore?: number[], cut?: number[], placementOff?: number[], prompt? }
 *            the creator's changes, saved; prompt is a typed change.
 *   make     { id }  make it again with the changes.
 *   retry    { id }  start a failed video over.
 *   finish   { id }  done with it: the raw takes are deleted now.
 *   remove   { id }  the video, its takes and its files, gone.
 *   product  { id, product }  its product or ASIN, for the downloaded file's name.
 *   forget_picture { url }  a PNG out of the creator's picture library.
 *   save_look { settings }  the look every new video starts from (migration 462).
 */
import { NextResponse, after } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { canUsePreview, hadPreview } from '@/lib/labs-preview'
import { videoEditingOpen, videoEditingOffBody } from '@/lib/video-editing'
import { trybePlanFor } from '@/lib/trybe-plan-server'
import { builderFeatureOpen } from '@/lib/trybe-plan'
import { cleanSettings, clock, keepName, linesOf, DEFAULT_SETTINGS, MAX_CALLOUTS, type Plan, type Word } from '@/lib/review-edit'
import { cleanKit } from '@/lib/look-kit'
import { cleanEdits, isIntensity, logEntries, previewRead, unpackWords, editLogKey, LOG_MAX, type EditLogEntry } from '@/lib/intent-review'
import { DEFAULT_INTENSITY } from '@/lib/intent-director'
import { uploadKey } from '@/lib/review-edit-batch'
import { suggestCallouts } from '@/lib/review-edit-callouts'
import { promptChange } from '@/lib/review-edit-plan'
import { moreBrollSrc, brollFilesLine, videoServer, moveQueue, deleteRaw, removeEdit, ownPath, hasUpload, serverJobs, finishMaking, takeFiles, editAllowance, allowanceFullWords, lineOrder, sweepCombos, MAX_TAKE_FILES, EDIT_BUCKET, type EditRow, type Src, type TakeFile, type ServerView, editDb } from '@/lib/review-edit-server'
import { driveAccessToken, driveFile, isDriveId } from '@/lib/google-drive'
import { placesInLine } from '@/lib/review-edit-queue'
import { clipSettings, cleanRanges, CLIP_SQL, type ClipPart, longTakeCombos, longTakeLabel, longTakeOf, brollUnion } from '@/lib/studio-clips'
import { captionCheckWords } from '@/lib/caption-check'
import { pictureCheckWords } from '@/lib/picture-rules'
import { recordUsage } from '@/lib/ai-usage'
import { PRIMARY_FEATURE } from '@/lib/usage-cap'
import { readScripts } from '@/lib/studio-scripts'
import { readPlan, readFacts, readKeptCheck, sheetLines } from '@/lib/shoot-sheet'
import { lookFor } from '@/lib/variation'
import { readTable, mixPieces, mixWords, captionGate } from '@/lib/voice-lines'
import { readCatalog, applyClaims, type CatalogClip } from '@/lib/shot-catalog'
import { brollFor } from '@/lib/studio-mix'
import { readHeard } from '@/lib/heard-words'
import { videoBuilderOpen, videoBuilderHad, lookKitOpen } from '@/lib/trybe-plan'
import { packsOpen } from '@/lib/event-packs'
import { spendGate } from '@/lib/ai-spend'
import { takesWindow, videoDeleteAt, type TakeSource, type SendLike } from '@/lib/edited-videos'
import { outputsRemovedAt } from '@/lib/review-edit-retention'
import { cleanIdea, ideaOf } from '@/lib/video-idea'

/** How big a file in storage is, from its public address: its size, 0 when
 *  it is not there, or null when that could not be found out. Asked twice
 *  before saying it is missing. */
async function storedBytes(url: string): Promise<number | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000), cache: 'no-store' })
      if (r.status === 404 || r.status === 400) { if (attempt === 0) { await new Promise((ok) => setTimeout(ok, 2000)); continue } return 0 }
      if (!r.ok) return null
      const n = Number(r.headers.get('content-length'))
      return Number.isFinite(n) && n > 0 ? n : null
    } catch { return null }
  }
  return null
}
const mbOf = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : `${Math.round(n / 1024 ** 2)} MB`)

export const runtime = 'nodejs'
export const maxDuration = 300

const NEEDS_SQL = 'The review editor needs migration 459 in Supabase first.'
/** A step still going after this long is stuck, and can be started again. */
const STUCK_AFTER_MS = 20 * 60_000
const missing = (m?: string) => !!m && /review_edits/.test(m) && /does not exist|schema cache/i.test(m)
/** A video being made that MVP's video server still has, in its line or at
 *  work: never sent again, however long it has taken (a second copy would be
 *  made and replace the first). Unknown when the server cannot say. */
async function stillOnServer(row: Pick<EditRow, 'id' | 'status'>): Promise<boolean> {
  if (row.status !== 'making') return false
  const sj = await serverJobs()
  return !!sj?.edits.has(`edit-${row.id}`)
}
const ON_SERVER_WORDS = 'MVP\u2019s video server still has this one in its line and is working through it, so it was not started again. It finishes by itself.'
/** TRYBE ads edited from a batch need their columns (migration 468). */
const TRYBE_SQL = 'Editing from a TRYBE batch needs migration 468 in Supabase first.'
const trybeMissing = (m?: string) => !!m && /trybe_campaign_id|trybe_script_idx|trybe_check/.test(m)
/** Video Builder videos need their columns (migration 476). */
const STUDIO_SQL = 'The Video Builder needs migration 476 in Supabase first.'
const studioMissing = (m?: string) => !!m && /studio_brand_id|studio_send|studio_project_id/.test(m)
/** Video Builder sets need migration 477. */
const PROJECT_SQL = 'The Video Builder needs migration 477 in Supabase first.'
/** How far back a set takes back its brand's videos added without a set (see the list below). */
const ADOPT_DAYS = 7

async function gate() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Sign in again.' }, { status: 401 }) }
  const { data: intg } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  // TRYBE MVP Plus (lib/trybe-plan) comes in for the Video Builder only: the
  // review editor and Dead Space stay Pro (checked where a video is added).
  // VIDEO EDITING SWITCHED OFF (lib/video-editing): whoever had the review
  // editor or the Video Builder still comes in, to watch, download, send and
  // remove the videos already made; starting an edit is refused in POST.
  const trybePlan = hadPreview('review_edit', intg?.tier) ? null : await trybePlanFor(supabase, user.id)
  if (!hadPreview('review_edit', intg?.tier) && !videoBuilderHad(intg?.tier, trybePlan)) return { error: NextResponse.json({ error: 'The review editor comes with MVP Pro.' }, { status: 403 }) }
  return { userId: user.id, tier: String(intg?.tier || ''), trybePlan }
}

/** What may still be done while video editing is switched off: nothing that
 *  makes or changes a video. Sending, finishing with and removing a video
 *  already made, and tidying the picture library, stay. */
const WHILE_EDITING_OFF: ReadonlySet<string> = new Set(['studio_sent', 'finish', 'remove', 'forget_picture', 'uploaded_before'])

/** What the page shows for one video: never the whole transcript. server:
 *  what the video server says about it while it is being made. */
function view(r: EditRow, server?: ServerView | null, dropAsin?: string | null, turn?: number | null, o: { pictures?: boolean } = {}) {
  const onServer = r.status === 'making' && server
    ? (server.progress[`edit-${r.id}`] ? { ...server.progress[`edit-${r.id}`], others: server.others } : { missing: true as const })
    : null
  const words: Word[] = Array.isArray(r.words) ? r.words : []
  const lines = words.length ? linesOf(words) : []
  const removedAt = outputsRemovedAt(r.info, r.made_at)
  const plan = r.plan
  const textOf = (from: number, to: number, w?: [number, number]) => (w
    ? words.slice(w[0], w[1] + 1).map((x) => x.text).join(' ')
    : lines.slice(from, to + 1).map((l) => l.text).join(' '))
  return {
    id: r.id, name: r.name, status: r.status, note: r.note, product: r.product,
    createdAt: r.created_at, madeAt: r.made_at, hasBroll: !!r.broll_src,
    /** When the step it is on began: how long it has been going. */
    since: r.updated_at,
    // Uploads are deleted when done; a Drive take is the creator's and stays.
    rawDeleted: !!r.raw_deleted_at && hasUpload(r), rawInMvp: hasUpload(r) && !r.raw_deleted_at,
    fromDrive: r.review_src?.kind === 'drive',
    /** The files each take is joined from, in order, when more than one. */
    files: { talk: takeFiles(r.review_src).map((f) => f.name || 'A file'), broll: takeFiles(r.broll_src).map((f) => f.name || 'A file') },
    /** Waiting: how many videos go before it (turns between members), or null. */
    turn: turn ?? null,
    /** What its file is called when downloaded: the product, and the ASIN when known. */
    keep: keepName({ product: r.product, heard: r.plan?.product ?? (r.info?.brollCheck?.talk || (cleanSettings(r.settings).kind === 'review' ? r.plan?.title : null) || null), name: r.name, files: takeFiles(r.review_src).map((f) => f.name || ''), dropAsin }),
    settings: cleanSettings(r.settings),
    /** The creator's idea for it, and what MVP said it did with it (lib/video-idea). */
    idea: ideaOf(r.info), followed: r.plan?.followed ?? null, planned: !!r.plan,
    review: r.info?.review ?? null,
    // MVP's copy removed 30 days after it was made (lib/review-edit-retention): said, never a player that cannot play.
    outputs: removedAt ? null : r.outputs ?? null,
    outputsRemovedAt: removedAt,
    cuts: (plan?.cuts ?? []).map((c, k) => ({
      k, kind: c.kind, why: c.why, restored: !!c.restored,
      at: clock(c.words ? words[c.words[0]]?.start ?? 0 : lines[c.from]?.start ?? 0),
      text: textOf(c.from, c.to, c.words).slice(0, 300),
    })),
    broll: (plan?.placements ?? []).map((p, k) => {
      const shot = (r.shots ?? []).find((s) => s.n === p.shot)
      const names = takeFiles(r.broll_src).map((f) => f.name || '')
      return {
        k, off: !!p.off, why: p.why,
        shot: shot?.what ?? 'B-roll',
        // Which B-roll file it is from, when there were several.
        file: names.length > 1 && shot?.clip !== undefined ? (names[shot.clip] || `file ${shot.clip + 1}`) : null,
        line: lines[p.line]?.text?.slice(0, 160) ?? '',
        at: clock(lines[p.line]?.start ?? 0),
      }
    }),
    /** Which B-roll files went in, and why any did not (several files only). */
    brollFiles: plan && r.shots ? brollFilesLine(takeFiles(r.broll_src).map((f) => f.name || ''), r.shots, plan, r.info?.broll?.unseen ?? []).trim() : '',
    zooms: (plan?.keys ?? []).length,
    /** What went on the video when it was last sent to be made, and what was left out. */
    placed: r.info?.placed ?? null,
    /** The B-roll checked against the talk: a different product is said. */
    brollCheck: r.info?.brollCheck ?? null,
    /** A TRYBE ad from a batch (migration 468): its batch, its script once
     *  known, and the finished video checked against the brief. */
    trybe: r.trybe_campaign_id ? { campaignId: r.trybe_campaign_id, idx: r.trybe_script_idx ?? null, check: r.trybe_check ?? null } : null,
    /** An Video Builder video (migration 476): checked against its brand's
     *  rules, and what happened when it was sent to the brand. */
    studio: r.studio_brand_id ? {
      brandId: r.studio_brand_id, check: r.trybe_check ?? null, send: r.studio_send ?? null, voiceover: r.info?.voiceover === true,
      // Clip first (lib/studio-clips): a clip and its label, or a video and its clips.
      role: r.studio_role ?? null, part: r.studio_part ?? null, parts: r.studio_parts ?? null,
      // Editing with intent (lib/intent-run): the story with the sound off, what the checks said, or why there is none.
      ...(r.info?.intent ? { intent: {
        read: r.info.intent.read, warnings: r.info.intent.warnings, dropped: r.info.intent.dropped, missed: r.info.intent.missed ?? null,
        placedBy: r.info.intent.placedBy ?? null, intensity: r.info.intent.intensity ?? null,
        // For the member's review on the card (lib/intent-review): the director's plan, the words and their own changes.
        plan: r.info.intent.plan ?? null, words: r.info.intent.words ?? null, edits: r.info.intent.member?.edits ?? null,
      } } : {}),
      // Its stills sheet, one frame 0.7 s into each title the editor placed (the video server's, after the render).
      ...(r.studio_role === 'combo' && r.info?.qa?.sheet ? { qaSheet: r.info.qa.sheet } : {}),
      // Its captions against the finished file's own sound (lib/caption-check): matched, what to look at, could not run, or being checked.
      captions: r.status === 'done' ? captionCheckWords(r.info?.captionCheck, { captioned: !!r.info?.captionWords, madeAt: r.made_at }) : null,
      // Its pictures against the brief's picture rules (lib/picture-rules, Labs): kept, not kept, could not tell, or being looked at.
      pictures: r.status === 'done' && r.studio_role !== 'clip' ? pictureCheckWords(r.info?.pictureCheck, { expected: !!o.pictures, madeAt: r.made_at }) : null,
      // A shoot sheet variation (lib/variation): its QA sheet and the viewer check.
      ...(r.info?.joined ? { variation: true, qaSheet: r.info?.qa?.sheet ?? null, viewer: r.info?.qa?.viewer ?? null, stills: (r.info.joined.stills ?? []).map((x) => ({ round: x.round, sheet: x.sheet ?? null, pass: x.made ? x.pass ?? null : null, made: x.made, fixed: x.fixed ?? [] })) } : {}),
    } : null,
    onServer,
  }
}

/** A picture in the library is a PNG the creator added here, kept in their
 *  own folder as pic-*. */
const PICTURE_NAME = /^pic-[\w-]+\.(png|webp)$/

/** The creator's picture library, newest first. */
async function pictureLibrary(db: ReturnType<typeof editDb>, userId: string): Promise<string[]> {
  const { data } = await db.storage.from(EDIT_BUCKET).list(userId, { search: 'pic-', limit: 40, sortBy: { column: 'created_at', order: 'desc' } })
  return ((data ?? []) as { name: string }[]).filter((f) => PICTURE_NAME.test(f.name))
    .map((f) => db.storage.from(EDIT_BUCKET).getPublicUrl(`${userId}/${f.name}`).data.publicUrl)
}

export async function GET(request: Request) {
  const g = await gate()
  if ('error' in g) return g.error
  const db = editDb()
  // EDITED VIDEOS (?builder=all; lib/edited-videos; Seb, 2026-12-02: "we also
  // have to have edited videos so we can go back onto it if we need to change
  // anything or download or submit"): every Video Builder video across brands,
  // newest first, not its clips, each with its set and until when its cuts can
  // be changed (its takes, or its clips' takes).
  if (new URL(request.url).searchParams.get('builder') === 'all') {
    const { data, error } = await db.from('review_edits').select('*').eq('user_id', g.userId).not('studio_brand_id', 'is', null)
      .or('studio_role.is.null,studio_role.neq.clip').order('created_at', { ascending: false }).limit(60)
    if (error) return NextResponse.json({ error: studioMissing(error.message) ? STUDIO_SQL : error.message }, { status: 500 })
    const rows = (data ?? []) as EditRow[]
    const clipIds = [...new Set(rows.flatMap((r) => r.studio_parts ?? []))].slice(0, 400)
    const clips = new Map<string, TakeSource>()
    if (clipIds.length) {
      const { data: cs } = await db.from('review_edits').select('id,made_at,raw_deleted_at,status').eq('user_id', g.userId).in('id', clipIds)
      for (const c of (cs ?? []) as Array<{ id: string; made_at: string | null; raw_deleted_at: string | null; status: string }>) clips.set(c.id, { madeAt: c.made_at, rawDeletedAt: c.raw_deleted_at, status: c.status })
    }
    const setIds = [...new Set(rows.map((r) => r.studio_project_id).filter((x): x is string => !!x))]
    const sets = new Map<string, { brand_name: string | null; product: string }>()
    if (setIds.length) {
      const { data: ps } = await db.from('studio_projects').select('id,brand_name,product').eq('user_id', g.userId).in('id', setIds)
      for (const p of (ps ?? []) as Array<{ id: string; brand_name: string | null; product: string }>) sets.set(p.id, p)
    }
    return NextResponse.json({
      videos: rows.map((r) => {
        const own: TakeSource = { madeAt: r.made_at, rawDeletedAt: r.raw_deleted_at ?? null, status: r.status }
        const from = r.studio_role === 'combo' ? (r.studio_parts ?? []).map((id) => clips.get(id)).filter((x): x is TakeSource => !!x) : [own]
        const set = r.studio_project_id ? sets.get(r.studio_project_id) : undefined
        return { ...view(r), setId: r.studio_project_id ?? null, brandName: set?.brand_name || 'A brand', setProduct: set?.product ?? null, takes: takesWindow(from),
          // When MVP deletes it (14 days after sent, 30 after made when never sent).
          deleteAt: videoDeleteAt({ madeAt: r.made_at, createdAt: r.created_at, send: (r.studio_send ?? null) as SendLike | null }) }
      }),
    })
  }
  // ONE TRYBE BATCH'S VIDEOS (?campaign=, migration 468): all of them, for its tracker.
  const asked = new URL(request.url).searchParams.get('campaign')
  const forBatch = asked && /^[0-9a-f-]{36}$/i.test(asked) ? asked : null
  // ONE BRAND'S EDIT STUDIO VIDEOS (?studio=, migration 476).
  const askedStudio = new URL(request.url).searchParams.get('studio')
  const forStudio = askedStudio && /^[A-Za-z0-9_-]{4,80}$/.test(askedStudio) ? askedStudio : null
  // ONE VIDEO BUILDER SET'S VIDEOS (?project=, migration 477): one brand and product.
  const askedProject = new URL(request.url).searchParams.get('project')
  const forProject = askedProject && /^[0-9a-f-]{36}$/i.test(askedProject) ? askedProject : null
  // DEAD SPACE'S VIDEOS (?kind=deadspace): only the talking heads cleaned up there.
  const forDeadSpace = new URL(request.url).searchParams.get('kind') === 'deadspace'
  // The Review Editor's own list leaves out the Video Builder's videos put
  // together from clips: their cuts are their clips' (lib/studio-clips).
  const listQ = (hideCombos: boolean) => {
    let q = db.from('review_edits').select('*').eq('user_id', g.userId)
    if (forBatch) q = q.eq('trybe_campaign_id', forBatch)
    if (forStudio) q = q.eq('studio_brand_id', forStudio)
    if (forProject) q = q.eq('studio_project_id', forProject)
    if (forDeadSpace) q = q.eq('settings->>kind', 'deadspace')
    if (hideCombos) q = q.or('studio_role.is.null,studio_role.neq.combo')
    return q.order('created_at', { ascending: false }).limit(forBatch || forStudio ? 300 : 40)
  }
  // ADOPTED INTO THEIR SET (Seb, 2026-12-03: "I added the talking head and then some broll and then nothing else
  // happens"): until today the one-take upload on a set's page sent only the brand, so its videos were made but
  // listed under no set. A brand with this one set takes back its videos added without one in the last week.
  if (forStudio && forProject) {
    const { data: sets } = await db.from('studio_projects').select('id').eq('user_id', g.userId).eq('brand_id', forStudio).limit(2)
    if (sets?.length === 1 && sets[0].id === forProject) {
      await db.from('review_edits').update({ studio_project_id: forProject }).eq('user_id', g.userId).eq('studio_brand_id', forStudio)
        .is('studio_project_id', null).is('studio_role', null).gte('created_at', new Date(Date.now() - ADOPT_DAYS * 86_400_000).toISOString())
        .then(() => null, () => null)
    }
  }
  const plainList = !forBatch && !forStudio && !forProject
  let { data, error } = await listQ(plainList)
  // Before migration 478 there are none to leave out.
  if (error && plainList && /studio_role/.test(error.message)) ({ data, error } = await listQ(false))
  if (error && forBatch && trybeMissing(error.message)) return NextResponse.json({ error: TRYBE_SQL, needsSql: true }, { status: 503 })
  if (error && forStudio && studioMissing(error.message)) return NextResponse.json({ error: /studio_project_id/.test(error.message) ? PROJECT_SQL : STUDIO_SQL, needsSql: true }, { status: 503 })
  if (error) return NextResponse.json({ error: missing(error.message) ? NEEDS_SQL : error.message, needsSql: missing(error.message) }, { status: missing(error.message) ? 503 : 500 })
  // The settings a new video starts from: the creator's saved look, else the
  // last ones used. lookSaved says which, so the page never calls a borrowed
  // look saved.
  const last = (data ?? [])[0]
  const { data: lookRow, error: lookErr } = await db.from('review_edit_looks').select('settings').eq('user_id', g.userId).maybeSingle()
  const lookMissing = !!lookErr && /review_edit_looks/.test(lookErr.message)
  // WHAT THE VIDEO SERVER IS DOING WITH IT (Seb, 2026-10-30: "I don't know if
  // it's stuck somewhere"): asked only when a video is being made.
  const server = (data ?? []).some((r: EditRow) => r.status === 'making') ? await serverJobs() : null
  // A result the server kept but MVP never heard: taken now, and shown.
  let rows = (data ?? []) as EditRow[]
  if (server) {
    const heard = rows.filter((r) => r.status === 'making' && server.done[`edit-${r.id}`] && Date.parse(server.done[`edit-${r.id}`].at) >= Date.parse(r.updated_at))
    for (const r of heard) await finishMaking(db, r.id, r.user_id, { ...server.done[`edit-${r.id}`] })
    if (heard.length) rows = ((await listQ(plainList && !error)).data ?? rows) as EditRow[]
  }
  // An ASIN set on a finished video in Drop names its download too.
  const outs = rows.flatMap((r) => Object.values(r.outputs || {}).map((o) => o.url)).filter(Boolean)
  const dropAsin = new Map<string, string>()
  if (outs.length) {
    const { data: items } = await db.from('drop_items').select('source_url,asin').eq('user_id', g.userId).in('source_url', outs.slice(0, 200)).not('asin', 'is', null)
    for (const it of (items ?? []) as { source_url: string; asin: string }[]) dropAsin.set(it.source_url, it.asin)
  }
  const asinOf = (r: EditRow) => Object.values(r.outputs || {}).map((o) => dropAsin.get(o.url)).find(Boolean) ?? null
  // WHERE EACH WAITING VIDEO STANDS (turns between members, lib/review-edit-queue):
  // only counts are worked out from other members' videos, nothing of theirs is sent.
  const turns: Record<string, number> = {}
  const waitingMake = rows.filter((r) => r.status === 'ready_to_make').map((r) => r.id)
  const waitingRead = rows.filter((r) => r.status === 'queued').map((r) => r.id)
  if (waitingMake.length || waitingRead.length) {
    const busy = async (status: string) => (await db.from('review_edits').select('id', { count: 'exact', head: true }).eq('status', status)).count ?? 0
    if (waitingMake.length) Object.assign(turns, placesInLine(await lineOrder(db, 'make'), waitingMake, await busy('making')))
    if (waitingRead.length) Object.assign(turns, placesInLine(await lineOrder(db, 'read'), waitingRead, await busy('reading')))
  }
  return NextResponse.json({
    edits: rows.map((r: EditRow) => view(r, server, asinOf(r), turns[r.id] ?? null, { pictures: builderFeatureOpen('picture_rules', g.tier, g.trybePlan) })),
    /** The month's edited videos (100 a month on Pro, 25 in the first week). */
    allowance: await editAllowance(db, g.userId, g.tier),
    /** TRYBE ads, on their own (250 a month on Pro, 62 in the first week). */
    trybeAllowance: await editAllowance(db, g.userId, g.tier, 'trybe'),
    defaults: lookRow ? cleanSettings(lookRow.settings) : last ? cleanSettings(last.settings) : DEFAULT_SETTINGS,
    lookSaved: !!lookRow, lookNeedsSql: lookMissing,
    pictures: await pictureLibrary(db, g.userId),
    /** Quick hooks and CTAs, for those its Labs switch lets in (lib/studio-clips quickPlanFor). */
    quickClips: canUsePreview('quick_clips', g.tier),
    /** The look picker (lib/look-kit): Pro and TRYBE MVP Plus (lib/trybe-plan lookKitOpen). */
    lookKit: lookKitOpen(g.tier, g.trybePlan),
    /** Editing with intent (lib/intent-run) and its overlays: titles that follow what is said, and how much of it shows. */
    intentEdit: lookKitOpen(g.tier, g.trybePlan),
    /** Event packs (lib/event-packs): the holiday, a sale, Valentine's and the year's big events. Pro and TRYBE MVP Plus. */
    eventPacks: packsOpen(lookKitOpen(g.tier, g.trybePlan), g.tier),
    /** Sound effects (lib/sfx): Labs, admin first, and only inside a look (lib/labs-preview sound_effects). */
    soundEffects: lookKitOpen(g.tier, g.trybePlan) && builderFeatureOpen('sound_effects', g.tier, g.trybePlan),
    /** Product pop-outs (lib/product-cutout): the product cut out of the set's B-roll by MVP's eyes, inside a look. Labs, admin first. */
    productCutouts: lookKitOpen(g.tier, g.trybePlan) && builderFeatureOpen('set_eyes', g.tier, g.trybePlan),
    /** The Review Editor itself (Pro): TRYBE MVP Plus is never sent to it. */
    reviewEditor: canUsePreview('review_edit', g.tier),
    /** Video editing switched off for this account (lib/video-editing): the page says so and offers no new edit. */
    editingOff: !videoEditingOpen(g.tier),
  })
}

export async function POST(request: Request) {
  const g = await gate()
  if ('error' in g) return g.error
  const db = editDb()
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const action = String(body.action || '')
  if (!videoEditingOpen(g.tier) && !WHILE_EDITING_OFF.has(action)) return NextResponse.json(videoEditingOffBody(), { status: 403 })
  const now = new Date().toISOString()
  const own = (u: unknown) => typeof u === 'string' && ownPath(u, g.userId) !== null

  if (action === 'save_look') {
    // One video's product titles are never part of the look every video starts from.
    const settings = { ...cleanSettings(body.settings), callouts: [] }
    if (settings.logo && !own(settings.logo.url)) settings.logo = null
    settings.pictures = settings.pictures.filter((p) => own(p.url))
    const { error } = await db.from('review_edit_looks').upsert({ user_id: g.userId, settings, updated_at: now }, { onConflict: 'user_id' })
    if (error) {
      const needs = /review_edit_looks/.test(error.message)
      return NextResponse.json({ error: needs ? 'Saving your look needs migration 462 in Supabase first.' : `Your look was not saved: ${error.message}`, needsSql: needs }, { status: needs ? 503 : 500 })
    }
    return NextResponse.json({ ok: true, settings })
  }

  // THE LOOK EVERY NEW SET STARTS WITH (lib/look-kit; Seb, 2026-12-01:
  // "pre-select ... the looks that they want"): only the look is changed in
  // the member's saved look, nothing else in it.
  if (action === 'save_kit') {
    if (!lookKitOpen(g.tier, g.trybePlan)) return NextResponse.json({ error: 'The look picker comes with MVP Pro and TRYBE MVP Plus.' }, { status: 403 })
    const kit = cleanKit(body.kit)
    const { data: cur, error: readErr } = await db.from('review_edit_looks').select('settings').eq('user_id', g.userId).maybeSingle()
    if (readErr && /review_edit_looks/.test(readErr.message)) return NextResponse.json({ error: 'Saving your look needs migration 462 in Supabase first.', needsSql: true }, { status: 503 })
    const settings = { ...cleanSettings(cur?.settings ?? DEFAULT_SETTINGS), callouts: [], kit }
    const { error } = await db.from('review_edit_looks').upsert({ user_id: g.userId, settings, updated_at: now }, { onConflict: 'user_id' })
    if (error) return NextResponse.json({ error: `Your look was not saved: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, kit })
  }

  if (action === 'forget_picture') {
    const p = typeof body.url === 'string' ? ownPath(body.url, g.userId) : null
    if (!p || !PICTURE_NAME.test(p.split('/').pop() || '')) return NextResponse.json({ error: 'That picture is not in your library.' }, { status: 404 })
    const { error } = await db.storage.from(EDIT_BUCKET).remove([p])
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, pictures: await pictureLibrary(db, g.userId) })
  }

  if (action === 'product_titles') {
    const r = await suggestCallouts(typeof body.product === 'string' ? body.product.slice(0, 500) : '', { userId: g.userId, tier: g.tier ?? null })
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 422 })
  }

  if (action === 'uploaded_before') {
    // A take from the computer is known by its name and exact size: picking
    // the same folder again never uploads or makes a video twice.
    const asked = (Array.isArray(body.files) ? body.files : []).slice(0, 300)
      .map((f) => ({ name: String((f as { name?: unknown })?.name || '').slice(0, 200), bytes: Number((f as { bytes?: unknown })?.bytes) || 0 }))
      .filter((f) => f.name && f.bytes > 0)
    if (!asked.length) return NextResponse.json({ used: [] })
    const { data: rows, error } = await db.from('review_edits').select('review_src,broll_src').eq('user_id', g.userId).order('created_at', { ascending: false }).limit(2000)
    if (error) return NextResponse.json({ error: `MVP could not check your earlier videos: ${error.message}` }, { status: 500 })
    const seen = new Set(((rows ?? []) as { review_src: Src | null; broll_src: Src | null }[])
      .flatMap((r) => [...takeFiles(r.review_src), ...takeFiles(r.broll_src)])
      .filter((f) => f?.kind === 'upload' && f.name && f.bytes)
      .map((f) => uploadKey(f.name || '', f.bytes || 0)))
    return NextResponse.json({ used: asked.map((f) => uploadKey(f.name, f.bytes)).filter((k) => seen.has(k)) })
  }

  // A take picked in Google Drive is checked with Google first: MVP can
  // open it, and it is a video. An upload must be in this creator's folder.
  let token: string | null = null
  const file = async (v: unknown): Promise<TakeFile | { error: string } | null> => {
    const o = (v && typeof v === 'object' ? v : null) as Record<string, unknown> | null
    if (!o) return null
    if (isDriveId(o.driveId)) {
      if (!token) {
        const t = await driveAccessToken(db, g.userId)
        if (!t.ok) return { error: t.error }
        token = t.token
      }
      const f = await driveFile(token, o.driveId)
      if (!f.ok) return { error: f.error }
      return { kind: 'drive', fileId: f.file.id, name: f.file.name.slice(0, 200), bytes: f.file.bytes ?? undefined }
    }
    if (!own(o.url)) return null
    // ALL OF IT ARRIVED (Seb, 2026-11-04: a DJI take was added, then could
    // not be read). Storage is asked for the file before it is queued: one
    // that is not there, or is smaller than the file that was sent, is said
    // now, by name. A check that cannot run holds nothing up.
    const name = String(o.name || '').slice(0, 200)
    const sent = Number(o.bytes) || 0
    const got = await storedBytes(String(o.url))
    if (got === 0) return { error: `${name || 'That file'} did not finish uploading: MVP cannot find it. Upload it again.` }
    if (got !== null && sent > 0 && Math.abs(got - sent) > 1024) return { error: `${name || 'That file'} did not finish uploading: MVP has ${mbOf(got)} of ${mbOf(sent)}. Upload it again.` }
    return { kind: 'upload', url: String(o.url), path: ownPath(String(o.url), g.userId)!, name, bytes: sent || undefined }
  }
  // A take of several files (Seb, 2026-11-02: "these files are for video
  // #1"): each checked the same way, joined in the order given, never the
  // same file twice. A file that fails is named.
  const src = async (v: unknown): Promise<Src | { error: string } | null> => {
    const first = await file(v)
    if (!first || 'error' in first) return first
    const rest = Array.isArray((v as { more?: unknown }).more) ? (v as { more: unknown[] }).more : []
    if (1 + rest.length > MAX_TAKE_FILES) return { error: `One video can be joined from up to ${MAX_TAKE_FILES} files.` }
    const more: TakeFile[] = []
    for (const r of rest) {
      const f = await file(r)
      const name = String((r as { name?: unknown })?.name || 'A file').slice(0, 120)
      if (!f) return { error: `${name} is not one of your uploads in MVP. Add it again.` }
      if ('error' in f) return { error: `${name}: ${f.error}` }
      more.push(f)
    }
    const key = (f: TakeFile) => (f.kind === 'drive' ? `d:${f.fileId}` : `u:${f.path}`)
    if (new Set([first, ...more].map(key)).size !== 1 + more.length) return { error: 'The same file is in this video twice.' }
    return more.length ? { ...first, more } : first
  }

  if (action === 'add' || action === 'studio_set' || action === 'studio_mixes') {
    // THE MONTH'S EDITED VIDEOS (lib/review-edit-server editAllowance): none
    // added past what is left, said in words with when more come.
    // The look first: what kind of video it is says which allowance it uses.
    const settings = cleanSettings(body.settings)
    // TRYBE MVP Plus (lib/trybe-plan): the Video Builder only. The review editor,
    // a batch's edits and Dead Space are Pro.
    if (g.trybePlan && !canUsePreview('review_edit', g.tier) && !(body.studio && typeof body.studio === 'object' && !body.trybe)) return NextResponse.json({ error: 'The Review Editor comes with MVP Pro. TRYBE MVP Plus makes your TRYBE videos in the Video Builder.', code: 'tier_not_allowed' }, { status: 403 })
    // DEAD SPACE (lib/labs-preview dead_space): only for those its switch lets in.
    if (settings.kind === 'deadspace' && !canUsePreview('dead_space', g.tier)) return NextResponse.json({ error: 'Dead Space is still being tested by the MVP team.', code: 'tier_not_allowed' }, { status: 403 })
    // A TRYBE AD FROM A BATCH (migration 468): the batch must be this
    // creator's own; its script is given, or found from what is said.
    let trybe: { campaignId: string; idx: number | null } | null = null
    if (body.trybe && typeof body.trybe === 'object') {
      if (!canUsePreview('trybe_edit', g.tier)) return NextResponse.json({ error: 'Editing from a TRYBE batch is still being tested by the MVP team.', code: 'tier_not_allowed' }, { status: 403 })
      const t = body.trybe as { campaignId?: unknown; idx?: unknown }
      const cid = typeof t.campaignId === 'string' && /^[0-9a-f-]{36}$/i.test(t.campaignId) ? t.campaignId : ''
      const { data: camp } = cid ? await db.from('trybe_campaigns').select('id').eq('id', cid).eq('user_id', g.userId).maybeSingle() : { data: null }
      if (!camp) return NextResponse.json({ error: 'That batch is not one of yours.' }, { status: 400 })
      const idx = Number(t.idx)
      trybe = { campaignId: cid, idx: Number.isInteger(idx) && idx > 0 ? idx : null }
      settings.kind = 'trybe'
    }
    // AN EDIT STUDIO VIDEO (migration 476): a TRYBE ad for one brand, checked
    // against that brand's rules when it is made.
    let studio: { brandId: string; projectId: string | null; voiceover: boolean } | null = null
    if (body.studio && typeof body.studio === 'object' && !trybe) {
      if (!videoBuilderOpen(g.tier, g.trybePlan)) return NextResponse.json({ error: 'The Video Builder comes with MVP Pro and TRYBE MVP Plus.', code: 'tier_not_allowed' }, { status: 403 })
      const b = (body.studio as { brandId?: unknown }).brandId
      if (typeof b !== 'string' || !/^[A-Za-z0-9_-]{4,80}$/.test(b)) return NextResponse.json({ error: 'Which TRYBE brand is this video for?' }, { status: 400 })
      const pid = (body.studio as { projectId?: unknown }).projectId
      // A voiceover (lib/studio-render): its takes are the voice, its B-roll the whole picture.
      studio = { brandId: b, projectId: typeof pid === 'string' && /^[0-9a-f-]{36}$/i.test(pid) ? pid : null, voiceover: (body.studio as { voiceover?: unknown }).voiceover === true }
      settings.kind = 'trybe'
    }
    const allowance = await editAllowance(db, g.userId, g.tier, settings.kind)
    if (allowance.left !== null && allowance.left <= 0) return NextResponse.json({ error: allowanceFullWords(allowance), allowanceFull: true, allowance }, { status: 429 })
    // THE MONTH'S AI LIMIT (Seb, 2026-11-30: "add the $35 cap to both"): the
    // plan's monthly ceiling (lib/ai-spend, $35 on TRYBE MVP Plus, Pro's own
    // on Pro) stops new videos too, not only scripts and replies.
    const spend = await spendGate(g.userId, g.tier)
    if (spend) return spend

    // THE PLANNED VIDEOS FROM ONE RECORDING (lib/voice-lines; Seb, 2026-11-28:
    // "i want MVP to work like my claude local editor works"). Each video of
    // the set's plan (lib/shoot-sheet) gets its own voice, joined line by line
    // from the takes in the line table by the video server (/join-voice), and
    // becomes one voiceover video over the set's B-roll. Its captions are the
    // takes' own words; a video whose words do not pass the caption gate, or
    // that needs a line not recorded, is said and not made.
    if (action === 'studio_mixes') {
      if (!studio?.projectId) return NextResponse.json({ error: 'Which video set?' }, { status: 400 })
      const { data: proj } = await db.from('studio_projects').select('id, product, brand_name, video_type, scripts, options').eq('id', studio.projectId).eq('user_id', g.userId).maybeSingle()
      if (!proj) return NextResponse.json({ error: 'That video set is not yours or is gone.' }, { status: 404 })
      const scripts = readScripts(proj.scripts)
      const opts = (proj.options && typeof proj.options === 'object' ? proj.options : {}) as Record<string, unknown>
      const table = readTable(opts.lines)
      const plan = readPlan(opts.plan, scripts)
      if (!table) return NextResponse.json({ error: 'Add the one recording first: MVP finds every line in it.' }, { status: 400 })
      if (!plan.length) return NextResponse.json({ error: 'Plan the videos first, in the Scripts step.' }, { status: 400 })
      const pick = Array.isArray(body.mixes) ? (body.mixes as unknown[]).map(String) : null
      const chosen = pick ? plan.filter((m) => pick.includes(m.id)) : plan
      // The claims the creator chose to cut (lib/shot-catalog), applied to each voice.
      const catalog = readCatalog(opts.catalog)
      // TALKING TO CAMERA (Seb, 2026-11-28: "If users want to do talking method, that should be also taken into consideration").
      const talking = proj.video_type === 'talking'
      const decisions = ((opts.decisions as { claims?: Record<string, string> } | null)?.claims) ?? {}
      const laid = chosen.map((m, k) => {
        const raw = mixPieces(m, table, k)
        const fixed = applyClaims(raw.pieces, table, catalog.check?.claims ?? [], decisions)
        // A talking take is joined end to end: a jump cut, never a silent gap on a face.
        return { m, missing: raw.missing, pieces: talking ? fixed.pieces.map((p) => ({ ...p, gap: 0 })) : fixed.pieces, notes: fixed.notes }
      })
      const waiting = laid.filter((x) => x.missing.length).map((x) => `${x.m.id} needs ${x.missing.join(', ')}`)
      const ready = laid.filter((x) => !x.missing.length && x.pieces.length >= 2)
      if (!ready.length) return NextResponse.json({ error: `No planned video has all its lines recorded yet: ${waiting.join('; ')}.` }, { status: 400 })
      if (allowance.left !== null && ready.length > allowance.left) return NextResponse.json({ error: allowanceFullWords(allowance), allowanceFull: true, allowance }, { status: 429 })
      // The set's B-roll: each video gets up to the most one video joins, taking turns.
      // The set's ready clips from the shot catalog, when it has them.
      const fromCatalog = !(Array.isArray(body.broll) && body.broll.length) && catalog.clips.length > 0
      const rawB = (fromCatalog ? catalog.clips.map((c) => ({ url: c.url, name: c.name, bytes: 0 })) : Array.isArray(body.broll) ? body.broll : []).slice(0, 30)
      const bfiles: TakeFile[] = []
      for (const r of rawB) {
        const f = await file(r)
        const name = String((r as { name?: unknown })?.name || 'A file').slice(0, 120)
        if (!f) return NextResponse.json({ error: `${name} is not one of your uploads in MVP. Add it again.` }, { status: 400 })
        if ('error' in f) return NextResponse.json({ error: `${name}: ${f.error}` }, { status: 400 })
        bfiles.push(f)
      }
      if (!bfiles.length && !talking) return NextResponse.json({ error: 'A voiceover video needs B-roll: it is the whole picture. Add your B-roll clips.' }, { status: 400 })
      // The one recording itself, still in MVP: said by name when it is gone, never a join error.
      if (await storedBytes(table.url) === 0) return NextResponse.json({ error: `MVP no longer has your one ${talking ? 'take on camera' : 'recording'} for this set, so no video was made. Add it again, then press Make.` }, { status: 409 })
      const joined =await videoServer<{ mixes: Array<{ id: string; url: string; seconds: number; bytes: number; offsets: number[]; jumps?: number[]; lufs: number | null; truePeak: number | null }> }>(talking ? '/join-video' : '/join-voice', { url: table.url, userId: g.userId, mixes: ready.map((x) => ({ id: x.m.id, pieces: x.pieces.map((p) => ({ start: p.start, end: p.end, gap: p.gap })) })) }, 280_000)
      if (!joined.ok) return NextResponse.json({ error: joined.status === 404 ? 'MVP\u2019s video server is being updated and cannot join the voices yet. Try again in a few minutes.' : `The video server could not join the voices: ${joined.error}.` }, { status: 502 })
      const prefix = String(body.namePrefix || '').trim().slice(0, 100) || 'Video'
      const rows: Record<string, unknown>[] = []
      const failed: string[] = []
      ready.forEach((x, k) => {
        const j = joined.data.mixes.find((y) => y.id === x.m.id)
        const path = j ? ownPath(j.url, g.userId) : null
        if (!j || !path) { failed.push(`${x.m.id}: the video server did not send its voice back.`); return }
        const words = mixWords(x.pieces, table, j.offsets)
        const gate = captionGate(x.pieces, table, j.offsets, words)
        if (!gate.ok) { failed.push(`${x.m.id}: ${gate.why}`); return }
        const order = brollFor(k, bfiles.length, MAX_TAKE_FILES)
        const list = bfiles.length ? order.map((i) => bfiles[i]) : []
        const clipsHere: CatalogClip[] = fromCatalog ? order.map((i) => catalog.clips[i]) : []
        const hook = scripts?.hooks.find((h) => h.id === x.m.hook)
        // Each video's own look (lib/variation), and its lines where they sit on its voice.
        const kk = plan.findIndex((m) => m.id === x.m.id)
        const look = lookFor(kk < 0 ? k : kk)
        const sl = scripts ? sheetLines(scripts) : []
        const lineTimes = x.pieces.map((p, i) => {
          const from = j.offsets[i] ?? 0, to = from + (p.end - p.start)
          const l = sl.find((y) => y.id === p.line)
          return { line: p.line, kind: l?.kind ?? 'body', at: from, end: Math.round(to * 1000) / 1000, say: l?.say ?? '', film: l?.film ?? '', words: words.filter((w) => w.start >= from - 0.001 && w.end <= to + 0.001) }
        })
        const pc = readKeptCheck(opts.pairs, scripts)
        const vSettings = { ...settings, title: { ...settings.title, look: look.titleLook, color: look.titleColor } }
        // WHAT IS STILL OPEN (Seb's method, step 11): a claim kept as the brand wrote it, a take not heard yet, the offer not checked live.
        const open: string[] = []
        for (const c of catalog.check?.claims ?? []) if (x.pieces.some((p) => p.line === c.line) && decisions[c.line] !== 'cut') open.push(`${c.line} keeps "${c.words}" as the brand wrote it`)
        for (const p of x.pieces) { const l = table.lines.find((y) => y.id === p.line); if (l && l.takes.length > 1 && p.take !== l.pick) open.push(`${p.line} uses its other take, which you may not have heard`) }
        if (readFacts(opts.sheet)?.offer) open.push('the offer is not checked on a live page yet')
        rows.push({
          // Named like Seb's files (KB02 visible scalp before after): the plan's id and the hook's own words.
          user_id: g.userId, name: `${prefix} ${x.m.id} ${(hook?.onScreen || hook?.say || '').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).slice(0, 5).join(' ').toLowerCase()} (${x.m.hook} ${x.m.body}${x.m.cta ? ` ${x.m.cta}` : ''})`.replace(/\s+/g, ' ').slice(0, 120), status: 'queued', note: 'In line to be read',
          review_src: { kind: 'upload', url: j.url, path, name: `${x.m.id} ${talking ? 'take' : 'voice'}`, bytes: j.bytes },
          broll_src: list.length > 1 ? { ...list[0], more: list.slice(1) } : list[0] ?? null,
          product: proj.product || null, settings: vSettings,
          // counted: already one of the month's TRYBE ad edits (recordUsage below), never pending as well.
          info: { counted: true, ...(talking ? {} : { voiceover: true }), joined: { ...(talking ? { talking: true, ...(Array.isArray(j.jumps) ? { jumps: j.jumps } : {}) } : {}), words, seconds: j.seconds, lufs: j.lufs, truePeak: j.truePeak, mix: x.m, pieces: x.pieces.map((p) => ({ line: p.line, take: p.take })), title: hook?.onScreen || '', ...(clipsHere.length ? { catalog: clipsHere } : {}), ...(x.notes.length ? { claimNotes: x.notes } : {}),
            k: kk < 0 ? k : kk, lineTimes, hookKind: pc?.hooks.find((h) => h.id === x.m.hook)?.kind ?? null, pairs: catalog.check?.pairs ?? [], offer: readFacts(opts.sheet)?.offer ?? '', brand: String(proj.brand_name || '').trim(), clean: vSettings.captions === true, open } },
          studio_brand_id: studio.brandId, studio_project_id: studio.projectId,
        })
      })
      if (!rows.length) return NextResponse.json({ error: `No video could be made: ${failed.join('; ')}` }, { status: 502 })
      const { data: vids, error: insErr } = await db.from('review_edits').insert(rows).select('id')
      if (insErr || !vids) return NextResponse.json({ error: insErr?.message || 'The videos were not saved.' }, { status: 500 })
      for (let k = 0; k < vids.length; k++) recordUsage({ userId: g.userId, tier: g.tier, feature: PRIMARY_FEATURE.trybeEdit[0], model: 'counter', images: 0 })
      after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
      return NextResponse.json({ ok: true, videos: vids.length, waiting, failed })
    }

    // A VIDEO BUILDER SET, CLIP FIRST (lib/studio-clips; Seb, 2026-11-27: "so
    // we can render faster"): each hook, body and CTA is one clip, read and
    // edited once; each video is its clips joined. Only the videos use the
    // month's TRYBE ad edits, counted now; a clip is never counted.
    if (action === 'studio_set') {
      if (!studio) return NextResponse.json({ error: 'Which TRYBE brand is this set for?' }, { status: 400 })
      const probe = await db.from('review_edits').select('studio_role, studio_part, studio_parts').limit(1)
      if (probe.error) return NextResponse.json({ error: /studio_role|studio_part/.test(probe.error.message) ? CLIP_SQL : probe.error.message, needsSql: /studio_role|studio_part/.test(probe.error.message) }, { status: 503 })
      const rawClips = (Array.isArray(body.clips) ? body.clips : []).slice(0, 30) as Array<{ label?: unknown; review?: unknown; broll?: unknown; brollRanges?: unknown; heard?: unknown; voice?: unknown; take?: unknown }>
      const rawCombos = (Array.isArray(body.combos) ? body.combos : []).slice(0, 300) as Array<{ label?: unknown; parts?: unknown }>
      const labels = rawClips.map((c) => String(c.label || ''))
      if (!rawClips.length || labels.some((l) => !/^[HBC]\d{1,2}$/.test(l)) || new Set(labels).size !== labels.length) return NextResponse.json({ error: 'The clips of this set are not named H1, B1, C1 and so on.' }, { status: 400 })
      const combos = rawCombos.map((c) => ({ label: String(c.label || '').slice(0, 60), parts: (Array.isArray(c.parts) ? c.parts : []).map(String) }))
      if (!combos.length || combos.some((c) => c.parts.length < 2 || c.parts.length > 3 || c.parts.some((x) => !labels.includes(x)))) return NextResponse.json({ error: 'Each video needs a hook and a body from this set, and a CTA if it has one.' }, { status: 400 })
      if (allowance.left !== null && combos.length > allowance.left) return NextResponse.json({ error: allowanceFullWords(allowance), allowanceFull: true, allowance }, { status: 429 })
      const prefix = String(body.namePrefix || '').trim().slice(0, 100) || 'Video'
      const product = typeof body.product === 'string' ? body.product.trim().slice(0, 300) || null : null
      if (settings.logo && !own(settings.logo.url)) settings.logo = null
      settings.pictures = settings.pictures.filter((p) => own(p.url))
      const partOf = (l: string): ClipPart => (l[0] === 'H' ? 'hook' : l[0] === 'B' ? 'body' : 'cta')
      // ONE LONG TAKE AS ONE VIDEO (lib/studio-clips longTakeCombos, Labs): a video whose hook, body and CTA were
      // all cut from the same long take, on camera, is its parts joined back in order and edited as one clip.
      const voiceOf = (c: { voice?: unknown }) => (typeof c.voice === 'boolean' ? c.voice : !!studio.voiceover)
      const takeOf = (c: { take?: unknown }) => (typeof c.take === 'string' && c.take.trim() ? c.take.trim().slice(0, 400) : null)
      const isLong = builderFeatureOpen('long_take', g.tier, g.trybePlan)
        ? longTakeCombos(rawClips.map((c) => ({ label: String(c.label), take: takeOf(c), voice: voiceOf(c) })), combos)
        : combos.map(() => false)
      // A clip only a long take uses is not made on its own.
      const plain = new Set(combos.filter((_, i) => !isLong[i]).flatMap((c) => c.parts))
      const rawOf = new Map(rawClips.map((c) => [String(c.label), c]))
      const clipRows: Record<string, unknown>[] = []
      for (const c of rawClips) {
        const label = String(c.label)
        if (!plain.has(label)) continue
        const review = await src(c.review)
        if (!review) return NextResponse.json({ error: `${label}: its file is not one of your uploads in MVP. Press Process again.` }, { status: 400 })
        if ('error' in review) return NextResponse.json({ error: `${label}: ${review.error}` }, { status: 400 })
        const broll = c.broll ? await src(c.broll) : null
        if (broll && 'error' in broll) return NextResponse.json({ error: `${label}, its B-roll: ${broll.error}` }, { status: 400 })
        // A MIXED SET (Seb, 2026-12-10): each clip says whether it is sound only (its picture the B-roll) or
        // keeps the face; a clip that does not say follows the set.
        const vo = typeof c.voice === 'boolean' ? c.voice : studio.voiceover
        if (vo && !broll) return NextResponse.json({ error: `${label}: a voiceover clip needs B-roll, which is its picture.` }, { status: 400 })
        // ONE TRANSCRIPT PER RECORDING (lib/heard-words): a part cut from one
        // recording brings its own words, so it is not written down again.
        // Only a clip that is that one file; checked against its length when read.
        const heard = takeFiles(review).length === 1 ? readHeard(c.heard) : null
        clipRows.push({
          user_id: g.userId, name: `${prefix} ${label}`.slice(0, 120), status: 'queued', note: 'In line to be read',
          review_src: review, broll_src: broll, product, settings: clipSettings(settings, partOf(label)),
          // Never one of the month's edits: the videos are.
          // Its own stretch of the set's B-roll, when the set shares files (lib/studio-clips brollPlan).
          info: { counted: true, ...(heard ? { heard } : {}), ...(vo ? { voiceover: true } : {}), ...(broll && cleanRanges(c.brollRanges, takeFiles(broll).length) ? { brollRanges: cleanRanges(c.brollRanges, takeFiles(broll).length) } : {}) },
          studio_brand_id: studio.brandId, ...(studio.projectId ? { studio_project_id: studio.projectId } : {}),
          studio_role: 'clip', studio_part: label,
        })
      }
      // Each long take's video: its parts' files joined in order, every B-roll file its parts were given, and
      // each part's words from the long take's one transcript, so nothing is written down again.
      type RawFile = { url: string; name?: unknown; bytes?: unknown }
      const filesOf = (v: unknown): RawFile[] => {
        const o = v as (RawFile & { more?: unknown }) | null
        if (!o || typeof o.url !== 'string') return []
        return [{ url: o.url, name: o.name, bytes: o.bytes }, ...(Array.isArray(o.more) ? (o.more as RawFile[]).filter((x) => x && typeof x.url === 'string') : [])]
      }
      const asTake = (fs: RawFile[]) => (fs.length ? { ...fs[0], ...(fs.length > 1 ? { more: fs.slice(1) } : {}) } : null)
      const longLabel = new Map<number, string>()
      for (let i = 0; i < combos.length; i++) {
        if (!isLong[i]) continue
        const cb = combos[i]
        const label = longTakeLabel(cb.parts)
        longLabel.set(i, label)
        if (clipRows.some((r) => r.studio_part === label)) continue
        const raws = cb.parts.map((l) => rawOf.get(l)!)
        const review = await src(asTake(raws.flatMap((r) => filesOf(r.review).slice(0, 1))))
        if (!review) return NextResponse.json({ error: `${label}: its files are not your uploads in MVP. Press Process again.` }, { status: 400 })
        if ('error' in review) return NextResponse.json({ error: `${label}: ${review.error}` }, { status: 400 })
        const brollRaw = asTake(brollUnion(raws.map((r) => filesOf(r.broll)), MAX_TAKE_FILES))
        const broll = brollRaw ? await src(brollRaw) : null
        if (broll && 'error' in broll) return NextResponse.json({ error: `${label}, its B-roll: ${broll.error}` }, { status: 400 })
        const longTake = longTakeOf(cb.parts, raws.map((r) => readHeard(r.heard)))
        clipRows.push({
          user_id: g.userId, name: `${prefix} ${label}`.slice(0, 120), status: 'queued', note: 'In line to be read as one long take',
          review_src: review, broll_src: broll, product, settings: clipSettings(settings, 'hook'),
          info: { counted: true, longTake },
          studio_brand_id: studio.brandId, ...(studio.projectId ? { studio_project_id: studio.projectId } : {}),
          studio_role: 'clip', studio_part: label,
        })
      }
      const { data: made, error: clipErr } = await db.from('review_edits').insert(clipRows).select('id, studio_part')
      if (clipErr || !made) return NextResponse.json({ error: /studio_role|studio_part/.test(clipErr?.message || '') ? CLIP_SQL : clipErr?.message || 'The clips were not saved.' }, { status: 500 })
      const idOf = new Map(((made ?? []) as { id: string; studio_part: string }[]).map((r) => [r.studio_part, r.id]))
      const { data: vids, error: comboErr } = await db.from('review_edits').insert(combos.map((c, i) => ({
        user_id: g.userId, name: `${prefix} ${c.label}`.slice(0, 120), status: 'waiting', note: 'Waiting for its clips to be edited',
        review_src: { kind: 'combo', name: c.parts.join(', ').replace(/, ([^,]*)$/, ' and $1') }, broll_src: null, product, settings,
        info: { counted: true },
        studio_brand_id: studio.brandId, ...(studio.projectId ? { studio_project_id: studio.projectId } : {}),
        studio_role: 'combo', studio_parts: longLabel.has(i) ? [idOf.get(longLabel.get(i)!)] : c.parts.map((l) => idOf.get(l)),
      }))).select('id')
      if (comboErr || !vids) {
        // Not half a set: the clips go again.
        await db.from('review_edits').delete().in('id', Array.from(idOf.values()))
        return NextResponse.json({ error: comboErr?.message || 'The videos were not saved.' }, { status: 500 })
      }
      for (let k = 0; k < vids.length; k++) recordUsage({ userId: g.userId, tier: g.tier, feature: PRIMARY_FEATURE.trybeEdit[0], model: 'counter', images: 0 })
      after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
      return NextResponse.json({ ok: true, clips: made.length, videos: vids.length, longTakes: longLabel.size })
    }
    const review = await src(body.review)
    if (!review) return NextResponse.json({ error: 'Add your talking take first.' }, { status: 400 })
    if ('error' in review) return NextResponse.json({ error: review.error }, { status: 400 })
    const broll = body.broll ? await src(body.broll) : null
    if (body.broll && !broll) return NextResponse.json({ error: 'That B-roll file is not one of your uploads in MVP. Add it again.' }, { status: 400 })
    if (broll && 'error' in broll) return NextResponse.json({ error: `The B-roll take: ${broll.error}` }, { status: 400 })
    if (studio?.voiceover && !broll) return NextResponse.json({ error: 'A voiceover video needs B-roll: it is the whole picture. Add at least one B-roll clip.' }, { status: 400 })
    if (settings.logo && !own(settings.logo.url)) settings.logo = null
    settings.pictures = settings.pictures.filter((p) => own(p.url))
    // YOUR IDEA FOR THIS VIDEO (lib/video-idea): kept on it, given to the planner when it is read.
    const idea = cleanIdea(body.idea)
    const info = { ...(studio?.voiceover ? { voiceover: true } : {}), ...(idea ? { idea } : {}) }
    const { data, error } = await db.from('review_edits').insert({
      user_id: g.userId, name: String(body.name || review.name || 'Review').slice(0, 120), status: 'queued', note: 'In line to be read',
      review_src: review, broll_src: broll, product: typeof body.product === 'string' ? body.product.trim().slice(0, 300) || null : null, settings,
      ...(trybe ? { trybe_campaign_id: trybe.campaignId, trybe_script_idx: trybe.idx } : {}),
      ...(studio ? { studio_brand_id: studio.brandId, ...(studio.projectId ? { studio_project_id: studio.projectId } : {}) } : {}),
      ...(Object.keys(info).length ? { info } : {}),
    }).select('*').single()
    if (error && trybe && trybeMissing(error.message)) return NextResponse.json({ error: TRYBE_SQL, needsSql: true }, { status: 503 })
    if (error && studio && studioMissing(error.message)) return NextResponse.json({ error: /studio_project_id/.test(error.message) ? PROJECT_SQL : STUDIO_SQL, needsSql: true }, { status: 503 })
    if (error || !data) return NextResponse.json({ error: missing(error?.message) ? NEEDS_SQL : error?.message || 'Not saved.' }, { status: missing(error?.message) ? 503 : 500 })
    // Start now; the cron carries on with anything this does not finish.
    after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
    return NextResponse.json({ ok: true, edit: view(data as EditRow) })
  }

  const id = typeof body.id === 'string' ? body.id : ''
  const { data: found } = await db.from('review_edits').select('*').eq('id', id).eq('user_id', g.userId).maybeSingle()
  const row = found as EditRow | null
  if (!row) return NextResponse.json({ error: 'That video is not in your list.' }, { status: 404 })

  // The product or its ASIN, said after the video was added (Seb, 2026-11-03:
  // the ASIN in the downloaded file's name). Only the name changes: the edit
  // is not touched, nor when its step began.
  // WHICH SCRIPT A TRYBE AD IS (migration 468), said by the creator when MVP
  // could not tell from the take, or put right when it guessed wrong. The
  // video is read again with that script.
  // A VIDEO PUT TOGETHER FROM CLIPS (lib/studio-clips): its cuts are its
  // clips'. Make it again waits for its clips and puts it together again.
  if (row.studio_role === 'combo') {
    if (['script', 'change', 'reread'].includes(action)) return NextResponse.json({ error: `This video is put together from its clips (${String((row.review_src as { name?: string } | null)?.name || 'its hook, body and CTA')}). Change the cuts of a clip in the Review Editor, and every video with that clip is put together again by itself.` }, { status: 409 })
    // THE MEMBER'S REVIEW OF ITS TITLES (lib/intent-review; editing with intent, step 7): their level and their
    // changes to the director's moments, kept on the video and logged for the creator's rules; made again on
    // request from the plan already kept, with no new call.
    if (action === 'intent') {
      const kept = row.info?.intent
      if (!kept?.plan) return NextResponse.json({ error: 'There is no plan from MVP\u2019s editor on this video to change. Make it again first.' }, { status: 409 })
      const at = new Date().toISOString()
      const edits = Array.isArray(body.edits) ? cleanEdits(body.edits, kept.plan, at) : kept.member?.edits ?? []
      const level = isIntensity(body.intensity) ? body.intensity : kept.member?.intensity ?? null
      const entries = logEntries({ plan: kept.plan, edits, before: kept.member?.edits ?? [], level, levelBefore: kept.member?.intensity ?? kept.intensity ?? null, video: row.id, at })
      const member = { ...(level ? { intensity: level } : {}), ...(edits.length ? { edits } : {}) }
      const words = unpackWords(kept.words)
      const read = previewRead(kept.plan, words, level ?? kept.intensity ?? DEFAULT_INTENSITY, edits)
      const make = body.make === true
      if (make && row.status === 'making' && Date.now() - Date.parse(row.updated_at) <= STUCK_AFTER_MS) return NextResponse.json({ error: 'MVP is putting this one together right now. Change its titles once it is made.' }, { status: 409 })
      if (make && await stillOnServer(row)) return NextResponse.json({ error: ON_SERVER_WORDS, onServer: true }, { status: 409 })
      const info = { ...(row.info || {}), intent: { ...kept, member } }
      const { error } = await db.from('review_edits').update({ info, ...(make ? { status: 'waiting', attempts: 0, note: 'Waiting for its clips' } : {}), updated_at: now }).eq('id', row.id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      // Every change logged for the creator, the newest kept (lib/intent-review learnedRules reads it back).
      if (entries.length) {
        const key = editLogKey(g.userId)
        const { data: was } = await db.from('trybe_directory_meta').select('value').eq('key', key).maybeSingle()
        const log = [...(Array.isArray(was?.value) ? (was!.value as EditLogEntry[]) : []), ...entries].slice(-LOG_MAX)
        await db.from('trybe_directory_meta').upsert({ key, value: log, updated_at: at }).then(() => null, () => null)
      }
      if (make) {
        await sweepCombos(db, { userId: g.userId, ids: [row.id] })
        after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
      }
      return NextResponse.json({ ok: true, read, logged: entries.length, making: make })
    }
    if (action === 'make' || action === 'retry') {
      if (row.status === 'making' && Date.now() - Date.parse(row.updated_at) <= STUCK_AFTER_MS) return NextResponse.json({ error: 'MVP is putting this one together right now.' }, { status: 409 })
      if (await stillOnServer(row)) return NextResponse.json({ error: ON_SERVER_WORDS, onServer: true }, { status: 409 })
      await db.from('review_edits').update({ status: 'waiting', attempts: 0, note: 'Waiting for its clips', info: { ...(row.info || {}), clipFailed: false }, updated_at: now }).eq('id', row.id)
      await sweepCombos(db, { userId: g.userId, ids: [row.id] })
      after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
      return NextResponse.json({ ok: true })
    }
  }

  if (action === 'script') {
    if (!row.trybe_campaign_id) return NextResponse.json({ error: 'This video is not from a TRYBE batch.' }, { status: 400 })
    const idx = Number(body.idx)
    if (!Number.isInteger(idx) || idx < 1) return NextResponse.json({ error: 'Pick one of the batch\u2019s scripts.' }, { status: 400 })
    const { data: has } = await db.from('trybe_campaign_scripts').select('idx').eq('campaign_id', row.trybe_campaign_id).eq('idx', idx).maybeSingle()
    if (!has) return NextResponse.json({ error: 'That script is not in this batch.' }, { status: 400 })
    if (row.status === 'making') return NextResponse.json({ error: 'It is being made right now. Pick its script once it is done.' }, { status: 409 })
    const { error } = await db.from('review_edits').update({ trybe_script_idx: idx, status: 'queued', note: 'In line to be read again with its script', trybe_check: null, updated_at: new Date().toISOString() }).eq('id', row.id)
    if (error) return NextResponse.json({ error: trybeMissing(error.message) ? TRYBE_SQL : error.message }, { status: 500 })
    after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
    return NextResponse.json({ ok: true })
  }

  if (action === 'product') {
    const product = typeof body.product === 'string' ? body.product.trim().slice(0, 300) || null : null
    const { error } = await db.from('review_edits').update({ product }).eq('id', row.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, edit: view({ ...row, product } as EditRow) })
  }

  if (action === 'change') {
    let settings = cleanSettings(body.settings ?? row.settings, cleanSettings(row.settings))
    if (settings.logo && !own(settings.logo.url)) settings.logo = cleanSettings(row.settings).logo
    let plan: Plan | null = row.plan ? { ...row.plan, cuts: [...row.plan.cuts], placements: [...row.plan.placements] } : null
    const nums = (v: unknown) => new Set((Array.isArray(v) ? v : []).map(Number))
    if (plan) {
      const restore = nums(body.restore), recut = nums(body.cut), off = nums(body.placementOff), on = nums(body.placementOn)
      plan.cuts = plan.cuts.map((c, k) => (restore.has(k) ? { ...c, restored: true } : recut.has(k) ? { ...c, restored: false } : c))
      plan.placements = plan.placements.map((p, k) => (off.has(k) ? { ...p, off: true } : on.has(k) ? { ...p, off: false } : p))
    }
    let said: string | null = null
    if (typeof body.prompt === 'string' && body.prompt.trim()) {
      if (!plan || !row.words) return NextResponse.json({ error: 'MVP is still reading this video. Type the change once it is read.' }, { status: 409 })
      const out = await promptChange({ prompt: body.prompt, settings, plan, words: row.words, lines: linesOf(row.words), who: { userId: g.userId, tier: g.tier } })
      settings = out.settings; plan = out.plan; said = out.said
    }
    // Only the creator's own pictures, whatever was sent or typed.
    settings.pictures = settings.pictures.filter((p) => own(p.url))
    const { error } = await db.from('review_edits').update({ settings, plan, updated_at: now }).eq('id', row.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, said, edit: view({ ...row, settings, plan } as EditRow) })
  }

  if (action === 'make' || action === 'retry') {
    // Made again costs AI again: the month's limit applies (lib/ai-spend).
    const spend = await spendGate(g.userId, g.tier)
    if (spend) return spend
    if (row.raw_deleted_at && hasUpload(row)) return NextResponse.json({ error: 'The raw takes for this video were deleted, so it cannot be made again. Add them again.' }, { status: 409 })
    // Working on it, unless that step has gone on far too long: then it is
    // stuck (a restart lost it), and the creator may start it again.
    const stuck = Date.now() - Date.parse(row.updated_at) > STUCK_AFTER_MS
    if (['reading', 'making'].includes(row.status) && !stuck) return NextResponse.json({ error: 'MVP is working on this one right now.' }, { status: 409 })
    if (await stillOnServer(row)) return NextResponse.json({ error: ON_SERVER_WORDS, onServer: true }, { status: 409 })
    const status = (action === 'retry' && !row.plan) || row.status === 'reading' ? 'queued' : 'ready_to_make'
    await db.from('review_edits').update({ status, attempts: 0, note: status === 'queued' ? 'In line to be read' : 'In line to be made', updated_at: now }).eq('id', row.id)
    after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: status === 'queued' ? 1 : 0 }) } catch { /* the cron picks it up */ } })
    return NextResponse.json({ ok: true })
  }

  // CUT IT AGAIN FROM THE START (Seb, 2026-11-04): the takes are read and
  // watched again and every cut is decided afresh, keeping the look. For a
  // video read before MVP watched how takes start and end. Not counted as
  // another video: it was counted the first time it was read.
  if (action === 'reread') {
    const spend = await spendGate(g.userId, g.tier)
    if (spend) return spend
    if (row.raw_deleted_at && hasUpload(row)) return NextResponse.json({ error: 'The raw takes for this video were deleted, so it cannot be cut again. Add them again.' }, { status: 409 })
    const stuck = Date.now() - Date.parse(row.updated_at) > STUCK_AFTER_MS
    if (['reading', 'making'].includes(row.status) && !stuck) return NextResponse.json({ error: 'MVP is working on this one right now.' }, { status: 409 })
    if (await stillOnServer(row)) return NextResponse.json({ error: ON_SERVER_WORDS, onServer: true }, { status: 409 })
    // A new idea for the video (lib/video-idea), when one is sent: an empty one takes it off.
    const ideaNow = 'idea' in body ? cleanIdea(body.idea) : ideaOf(row.info)
    const { idea: _was, ...rest } = (row.info || {}) as Record<string, unknown>
    const info = { ...rest, ...(ideaNow ? { idea: ideaNow } : {}) }
    const { error } = await db.from('review_edits').update({ status: 'queued', attempts: 0, note: ideaNow ? 'In line to be read and cut again with your idea' : 'In line to be read and cut again', info, updated_at: now }).eq('id', row.id)
    if (error) return NextResponse.json({ error: `It was not put in line to be cut again: ${error.message}` }, { status: 500 })
    after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
    return NextResponse.json({ ok: true })
  }

  // MORE B-ROLL FOR A VIDEO ALREADY ADDED (Seb, 2026-12-13: "easier to add
  // shots"): the new files go after the ones it has, each checked the way an
  // added take is, and it is read and cut again with all of them. Its look
  // and its idea stay. Not for a Video Builder video: its B-roll is the set's.
  if (action === 'add_broll') {
    if (row.studio_brand_id || row.info?.joined || row.info?.voiceover) return NextResponse.json({ error: 'Add B-roll to a Video Builder video in the Video Builder.' }, { status: 400 })
    if (row.raw_deleted_at && hasUpload(row)) return NextResponse.json({ error: 'The raw takes for this video were deleted, so it cannot be cut again. Add them again.' }, { status: 409 })
    const stuck = Date.now() - Date.parse(row.updated_at) > STUCK_AFTER_MS
    if (['reading', 'making'].includes(row.status) && !stuck) return NextResponse.json({ error: 'MVP is working on this one right now. Add the B-roll once it is done.' }, { status: 409 })
    if (await stillOnServer(row)) return NextResponse.json({ error: ON_SERVER_WORDS, onServer: true }, { status: 409 })
    const spend = await spendGate(g.userId, g.tier)
    if (spend) return spend
    const got = await src(body.broll)
    if (!got) return NextResponse.json({ error: 'That B-roll file is not one of your uploads in MVP. Add it again.' }, { status: 400 })
    if ('error' in got) return NextResponse.json({ error: `The B-roll: ${got.error}` }, { status: 400 })
    const merged = moreBrollSrc(row.broll_src, got)
    if (!merged.ok) return NextResponse.json({ error: merged.error }, { status: 400 })
    const { error } = await db.from('review_edits').update({ broll_src: merged.src, status: 'queued', attempts: 0, note: `In line to be read and cut again with ${merged.added === 1 ? 'your new B-roll file' : `your ${merged.added} new B-roll files`}`, updated_at: now }).eq('id', row.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    after(async () => { try { await moveQueue(db, { userId: g.userId, readBudget: 1 }) } catch { /* the cron picks it up */ } })
    return NextResponse.json({ ok: true, added: merged.added, files: merged.files })
  }

  // SENT TO THE BRAND FROM THE EDIT STUDIO (migration 476): what TRYBE said,
  // kept on the video so the studio says it after a reload, never "not sent"
  // for a video that went.
  if (action === 'studio_sent') {
    if (!row.studio_brand_id) return NextResponse.json({ error: 'That video is not in the Video Builder.' }, { status: 400 })
    const s = (body.send && typeof body.send === 'object' ? body.send : {}) as Record<string, unknown>
    const state = ['in_review', 'sent_unconfirmed', 'failed', 'sending'].includes(String(s.state)) ? String(s.state) : null
    if (!state) return NextResponse.json({ error: 'What happened to the send?' }, { status: 400 })
    const send = {
      state, at: now,
      itemId: typeof s.itemId === 'string' ? s.itemId.slice(0, 64) : null,
      note: typeof s.note === 'string' ? s.note.slice(0, 400) : null,
    }
    const { error } = await db.from('review_edits').update({ studio_send: send }).eq('id', row.id)
    if (error) return NextResponse.json({ error: studioMissing(error.message) ? STUDIO_SQL : error.message }, { status: 500 })
    return NextResponse.json({ ok: true, send })
  }

  if (action === 'finish') {
    await deleteRaw(db, row)
    return NextResponse.json({ ok: true })
  }

  if (action === 'remove') {
    if (row.status === 'making') return NextResponse.json({ error: 'It is being made right now. Remove it once it is done.' }, { status: 409 })
    // A clip in videos stays until they are removed: they are made from it.
    if (row.studio_role === 'clip') {
      const { count } = await db.from('review_edits').select('id', { count: 'exact', head: true }).eq('user_id', g.userId).eq('studio_role', 'combo').contains('studio_parts', [row.id])
      if (count) return NextResponse.json({ error: `${row.studio_part || 'This clip'} is in ${count} ${count === 1 ? 'video' : 'videos'} of your Video Builder set. Remove ${count === 1 ? 'that video' : 'those videos'} first.` }, { status: 409 })
    }
    // Its files, its row, and its clips once no other video uses them (lib/review-edit-server removeEdit, as the keep-time sweep does it).
    await removeEdit(db, row)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
