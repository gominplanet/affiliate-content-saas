// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE REVIEW EDITOR'S BACKGROUND WORK (Seb, 2026-10-30: "if someone batch
// shoots content ... for 10 or 15 different videos, then just let MVP do its
// thing overnight. Even if it takes 2-3 hours, it doesn't matter, as long as
// MVP does the work in the background").
//
// Each video is a review_edits row that moves along by itself:
//   queued → reading      the takes are looked at, the review is written down
//                         (its sound only, a few MB, never the whole file),
//                         the B-roll's shots are seen, the plan is made;
//   ready_to_make → making the video server makes it (one at a time, so a
//                         batch never swamps it) and posts the result back;
//   done or failed        with what happened, in plain words.
// The cron (app/api/cron/review-edits) moves the queue every two minutes, and
// adding a video starts it straight away. Raw uploads are deleted when the
// creator is finished with the video, or two days after it was made.

import { createAdminClient } from '@/lib/supabase/admin'
import { transcribeToCues, transcribeToCuesStrict, transcriptionConfigured } from '@/lib/shorts-transcribe'
import { keepCaptionWords, readCaptionWords, cutsOf, segmentCuts, compareCaptions, captionCheckDue, type CaptionCheck, type CaptionWordsKept } from '@/lib/caption-check'
import { pictureRulesOf, pictureAsk, judgePictureRules, pictureCheckDue, PICTURE_SYSTEM, type PictureCheck } from '@/lib/picture-rules'
import { readHeard, type HeardWord } from '@/lib/heard-words'
import { makeRenderJob } from '@/lib/render-job'
import { drawTitle } from '@/lib/title-looks'
import { cleanSettings, joinsOf, joinsBlend, joinsWords, CUT_RULES, type JoinCuts, cleanWords, clock, edgeMoments, linesOf, outputWords, renderSpec, tidyWordTimes, LOGO_WIDTH, PICTURE_WIDTH, MAX_CALLOUTS, type CalloutLook, type CalloutTime, type EditSettings, type PictureTime, type Plan, type Segment, type Shot, type Spot, type VideoKind, type Word, deadSpaceFormat, smoothWords, longTakeMarks, longTakeWords, keptLineCount, holdsWords } from '@/lib/review-edit'
import { brollFits, framesPerFile, planEdit, planVoiceShots, readShots } from '@/lib/review-edit-plan'
import { driveAccessToken, driveMediaUrl } from '@/lib/google-drive'
import { recordUsage } from '@/lib/ai-usage'
import { fairOrder, lastServedBy } from '@/lib/review-edit-queue'
import { checkUsageCap, PRIMARY_FEATURE, reviewEditCapFor, trybeEditCapFor } from '@/lib/usage-cap'
import { trybePlanOf, trybePlanTrialing, plusAllowances, lookKitOpen, builderFeatureOpen, TRYBE_TRIAL, TRYBE_TRIAL_DAYS } from '@/lib/trybe-plan'
import { introCap, introNote } from '@/lib/intro-allowance'
import { normalizeTier } from '@/lib/tier'
import { readCampaign, scriptFromRow, type Campaign, type Script } from '@/lib/trybe-batch'
import { matchScript, scriptText, checkCut, type CutCheck } from '@/lib/trybe-edit'
import { readSheet, sheetToCampaign } from '@/lib/studio-rules'
import { musicAfterAccept, musicAfterFinish, musicWords, voiceoverWords, voiceShotWindows, rangeWindows, type MusicPlaced } from '@/lib/studio-render'
import { ideaOf } from '@/lib/video-idea'
import { shotsInRanges, quickPlanFor, quickPlan, QUICK_NOTE, brollLeftWords, partBrollOf, joinHeard, takeSpans, type BrollRange, type LongTake } from '@/lib/studio-clips'
import { canUsePreview } from '@/lib/labs-preview'
import { catalogShots, type CatalogClip } from '@/lib/shot-catalog'
import { bedName } from '@/lib/music-bed'
import { roleWindows, ctaTimes, endCue, lookFor, flashes, qaWords, talkingInserts, type LineTime, type Window as RoleWindow, type RenderQa } from '@/lib/variation'
import { mixFor, kitPlan, cueTextFor, kitSaid, pieceOn, extrasOn, type KitMix, type KitChoice } from '@/lib/look-kit'
import { planRoleShots } from '@/lib/variation-ai'
import { readRules, rulesText, rulesKey, viewerWords, nextFix, stillsWords, sharedLook, LOOK_ROUNDS, STILLS_BUDGET_MS, STILL_ROUND_MS, type MakeFix, type StillRound } from '@/lib/studio-learned'
import { watchAsViewer } from '@/lib/studio-learned-ai'
import { planAccents, type AccentPick } from '@/lib/accents'
import { pickAccents } from '@/lib/accents-ai'
import { drawAccent } from '@/lib/accents-draw'
import { dueToGo, SWEEP_FROM, KEEP_SENT_DAYS, KEEP_CLIP_DAYS, type SendLike } from '@/lib/edited-videos'
import type { HookKind } from '@/lib/shoot-sheet'
import { comboState, remakeOnClip, joinWords, joinClipFailure, joinClipStep, joinClipNote, shortPicture, type ClipState } from '@/lib/studio-clips'
import { runIntent, withIntent, eachLimited, intensityOf, movesSaid, shapeKept, stillsAt, movesKept, type IntentKept } from '@/lib/intent-run'
import { sfxPlan, sfxWords, SFX_UNDER_VOICE, type SfxLevel } from '@/lib/sfx'
import { videoFaces, faceFocus, facesSaid, type ClipFaces } from '@/lib/face-map'
import { saleFacts, packFor, packPlan, withPack, keepPack, packSaid, todayUS, packsOpen as packsOpenFor, type Offer, type PackKept, type PackResult } from '@/lib/event-packs'
import { mapClipFaces } from '@/lib/face-map-ai'
import { EYES_SYSTEM, CAMERA_SYSTEM, EYES_WIDTH, eyesTimes, eyesKey, eyesAsk, readEyesReply, readCameraReply, eyesShots, eyesActions, eyesLeftOut, cameraText, clearOfShows, clipSounds, clipScreen, videoEyes, levelWords, eyesWords, type EyesFile, type EyesHit, type EyesKept, type OnCamera } from '@/lib/set-eyes'
import { lookWithEyes, keptLook, keepLook, onceForSet, keptCutout, keepCutout } from '@/lib/set-eyes-ai'
import { CUTOUT_VERSION, CUTOUT_GRAB, CUTOUT_SYSTEM, cutoutKey, cutoutPicks, grabTimes, cropBox, alphaBounds, cutRefused, readCutoutCheck, cutoutCardWords, cutoutPlan, cutoutWords, isCutout, shownSpans, steadyFace, screenSpans, laidSpans, type CutoutKept, type CutoutMissed } from '@/lib/product-cutout'
import { rehostToFal, removeBackground } from '@/lib/thumbnail-generators'
import { hashText } from '@/lib/studio-rules'
import sharp from 'sharp'
import { learnedRules as intentRules, editLogKey, type EditLogEntry } from '@/lib/intent-review'
import type { IntentRules, Structure } from '@/lib/intent-director'

export const EDIT_BUCKET = 'instagram-videos'
/** Videos on the video server at once, across everyone. */
export const MAKING_AT_ONCE = 1
/** Videos being read at once, across everyone (2026-11-03): a batch of twenty
 *  added at once used to start twenty reads on the video server together. */
export const READ_AT_ONCE = 3
/** How far back a member counts as served, for taking turns (review-edit-queue). */
const SERVED_WINDOW_MS = 6 * 3600_000
export const READ_STALE_MS = 12 * 60_000
export const MAKE_STALE_MS = 90 * 60_000
/** Raw uploads are kept this long after the video is made, for changes. */
export const RAW_KEEP_MS = 48 * 3600_000
export const MAX_ATTEMPTS = 3

// review_edits is newer than the generated database types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = any
export const editDb = (): Db => createAdminClient()
/** One file of a take: uploaded to MVP (deleted when done), or in the
 *  creator's Google Drive (never copied, never deleted by MVP). */
export type TakeFile =
  | { kind: 'upload'; url: string; path: string; name?: string; bytes?: number }
  | { kind: 'drive'; fileId: string; name?: string; bytes?: number }
/** Where a take is: one file, or several joined into one video in this order
 *  (`more` after the first; Seb, 2026-11-02: "these files are for video #1").
 *  The video server joins them (ingest-service join-takes). */
export type Src = TakeFile & { more?: TakeFile[] }
/** The most files one take is joined from (ingest-service MAX_PARTS). */
export const MAX_TAKE_FILES = 6

/** Every file of a take, in order. Pure. */
export const takeFiles = (s: Src | null | undefined): TakeFile[] => (s ? [s, ...(Array.isArray(s.more) ? s.more : [])] : [])

/** MORE B-ROLL FOR A VIDEO ALREADY ADDED (/api/review-edit add_broll; Seb,
 *  2026-12-13: "easier to add shots"): the new files after the ones it has,
 *  in order, as one take. Never past `max` files, never a file it already
 *  has, said in words when it cannot be done. Pure. */
export function moreBrollSrc(had: Src | null | undefined, adding: Src, max = MAX_TAKE_FILES): { ok: true; src: Src; added: number; files: number } | { ok: false; error: string } {
  const plain = (f: TakeFile): TakeFile => { const { more: _more, ...one } = f as Src; return one as TakeFile }
  const old = takeFiles(had).map(plain)
  const fresh = takeFiles(adding).map(plain)
  if (!fresh.length) return { ok: false, error: 'Add a B-roll file first.' }
  const all = [...old, ...fresh]
  if (all.length > max) return { ok: false, error: `One video takes up to ${max} B-roll files, and this one has ${old.length}. Add up to ${Math.max(0, max - old.length)} more.` }
  const keyOf = (f: TakeFile) => (f.kind === 'drive' ? `d:${f.fileId}` : `u:${f.path}`)
  const twice = fresh.find((f, i) => old.some((h) => keyOf(h) === keyOf(f)) || fresh.findIndex((g) => keyOf(g) === keyOf(f)) !== i)
  if (twice) return { ok: false, error: `${twice.name || 'That file'} is already this video\u2019s B-roll.` }
  return { ok: true, src: all.length > 1 ? { ...all[0], more: all.slice(1) } : all[0], added: fresh.length, files: all.length }
}

/** Any take uploaded to MVP: only those are ever deleted. Pure. */
export const hasUpload = (row: { review_src: Src; broll_src: Src | null }) => [...takeFiles(row.review_src), ...takeFiles(row.broll_src)].some((s) => s?.kind === 'upload')

/** What the video server reads a take from: its one address, or the
 *  addresses of the files it joins (`parts`; an older server refuses those
 *  rather than reading only the first). */
type Readable = { url: string; auth?: string } | { parts: { url: string; auth?: string }[] }
const joined = (r: Readable): r is { parts: { url: string; auth?: string }[] } => 'parts' in r

/** Where the video server reads each take from, with a fresh Drive token
 *  when one is from Drive; or why it cannot. */
async function takes(db: Db, row: Pick<EditRow, 'user_id' | 'review_src' | 'broll_src'>): Promise<{ ok: true; review: Readable; broll: Readable | null } | { ok: false; error: string }> {
  let auth: string | undefined
  if ([...takeFiles(row.review_src), ...takeFiles(row.broll_src)].some((s) => s?.kind === 'drive')) {
    const t = await driveAccessToken(db, row.user_id)
    if (!t.ok) return { ok: false, error: t.error }
    auth = `Bearer ${t.token}`
  }
  const one = (s: TakeFile) => (s.kind === 'drive' ? { url: driveMediaUrl(s.fileId), auth } : { url: s.url })
  const read = (s: Src): Readable => {
    const all = takeFiles(s).map(one)
    return all.length === 1 ? all[0] : { parts: all }
  }
  return { ok: true, review: read(row.review_src), broll: row.broll_src ? read(row.broll_src) : null }
}

/** Two files of one video filmed one upright and one sideways cannot be one
 *  video: the names of the first pair that differ, or null. Pure. */
export function mixedShapes(files: { name?: string }[], parts: { width: number; height: number }[]): string | null {
  const up = (p: { width: number; height: number }) => p.height > p.width
  const k = parts.findIndex((p) => up(p) !== up(parts[0]))
  if (k < 1) return null
  const name = (i: number) => files[i]?.name || `file ${i + 1}`
  return `${name(0)} was filmed ${up(parts[0]) ? 'upright' : 'sideways'} and ${name(k)} ${up(parts[k]) ? 'upright' : 'sideways'}, so they cannot be one video. Add them as separate videos.`
}
/** A voice joined from one recording's takes (lib/voice-lines, ingest-service /join-voice). */
export interface Joined { words: Word[]; seconds: number; lufs: number | null; truePeak: number | null; mix: { id: string; hook: string; body: string; cta: string | null }; pieces: Array<{ line: string; take: number }>; title?: string
  /** The set's shot catalog for this video's B-roll, in its order (lib/shot-catalog): its moments are the shots. */
  catalog?: CatalogClip[]
  /** What became of the claims the creator chose to cut. */
  claimNotes?: string[]
  /** Its place in the set's plan (its look, its music), its lines on the
   *  finished voice, the hook's kind and the BEFORE and AFTER pairs, the
   *  offer and the brand for the CTA frame, and whether a copy without
   *  captions is wanted (lib/variation). */
  k?: number; lineTimes?: LineTime[]; hookKind?: HookKind | null; pairs?: Array<{ before: string; after: string }>; offer?: string; brand?: string; clean?: boolean
  /** The shots chosen line by line, laid end to end (lib/variation roleWindows). */
  windows?: RoleWindow[]; picked?: 'editor' | 'order'
  /** The QA sheet and the viewer check of the finished video. */
  qaDone?: boolean
  /** A talking to camera take joined line by line (the face on the hook), and its B-roll inserts by role. */
  talking?: boolean; inserts?: Array<{ at: number; len: number; from: number }>
  /** The words of its accents, picked by the editor (lib/accents). */
  accentPick?: AccentPick
  /** What is still open on it: a claim kept, a take not heard, the offer unchecked. */
  open?: string[]
  /** What a failed viewer check changed for the one make again (lib/studio-learned fixFor). */
  fix?: MakeFix
  /** The stills checked before the render, one entry per look (lib/studio-learned). */
  stills?: StillRound[]
  /** A talking take joined line by line: the frame where each line after the first starts (smooth cuts land there). */
  jumps?: number[] }

export interface EditRow {
  id: string; user_id: string; name: string | null; status: string; note: string | null
  review_src: Src; broll_src: Src | null; product: string | null
  settings: unknown; info: { review?: { duration: number; width: number; height: number; hasAudio: boolean; silences?: [number, number][] }; broll?: { duration: number; unseen?: number[]; starts?: number[] }; placed?: Placed; brollCheck?: { fits: boolean; talk: string; shows: string }
    /** Counted as one of the member's edited videos (the first time it was read). */
    counted?: boolean
    /** The cutting rules it was last sent to be made with (lib/review-edit CUT_RULES); 1 when not said. */
    cutRules?: number
    /** One long take edited as one video (lib/studio-clips LongTake, Labs). */
    longTake?: LongTake
    /** A Video Builder voiceover (set when it was added): the takes are the
     *  voice, the B-roll is the whole picture (lib/studio-render). */
    voiceover?: boolean
    /** The creator's idea for this video, in their own words (lib/video-idea). */
    idea?: string
    /** A Video Builder clip's own stretch of each of its B-roll files, when
     *  the set's parts share files (lib/studio-clips brollPlan): no other
     *  part of its videos uses that footage. */
    brollRanges?: BrollRange[]
    /** A Video Builder clip cut from one recording: its words from that
     *  recording's one transcript, on the clip's clock (lib/heard-words), so
     *  it is not written down again. Checked against its length when read. */
    heard?: HeardWord[]
    /** A Video Builder video whose voice MVP joined line by line from one
     *  recording (lib/voice-lines): its captions' words, already on the joined
     *  voice, and the level it came out at. Read without writing it down
     *  again, made without trimming a pause. */
    joined?: Joined
    /** The finished video's QA: its sheet of stills, its level, the viewer check (lib/studio-learned). */
    qa?: { sheet?: string; lufs?: number; truePeak?: number; musicTempo?: number; viewer?: { pass: boolean; problems: string[] } | null }
    /** A put-together video's number in its set, so Auto gives each its own look (lib/look-kit mixFor). */
    kitK?: number
    /** Editing with intent (lib/intent-run): what the director chose, as drawn, and the story with the sound off. */
    intent?: IntentKept
    /** A talking clip's face map (lib/face-map): where the face and the product held up are, boxes only, read once. */
    faces?: ClipFaces
    /** What MVP saw, one picture a second (lib/set-eyes, Labs): the B-roll's product sounds, and this clip's own. */
    eyes?: EyesKept
    /** When MVP removed its finished copy, 30 days after it was made (lib/review-edit-retention). */
    outputsRemovedAt?: string
    /** The caption words it was sent to be made with, on the finished clock, and where its pieces meet (lib/caption-check). */
    captionWords?: CaptionWordsKept
    /** Those captions against the finished file's own sound, once made (lib/caption-check). */
    captionCheck?: CaptionCheck
    /** The brief's picture rules against the finished file's pictures, once made (lib/picture-rules, Labs). */
    pictureCheck?: PictureCheck } | null
  words: Word[] | null; shots: Shot[] | null; plan: Plan | null; outputs: Record<string, { url: string; seconds: number }> | null
  attempts: number; made_at: string | null; raw_deleted_at: string | null; created_at: string; updated_at: string
  /** A TRYBE ad from a batch (migration 468): its batch, its script once
   *  known, and the finished video checked against the brief. */
  trybe_campaign_id?: string | null; trybe_script_idx?: number | null; trybe_check?: CutCheck | null
  /** An Video Builder video (migration 476): its TRYBE brand, whose rules
   *  check it, and what happened when it was sent to that brand. */
  studio_brand_id?: string | null; studio_send?: Record<string, unknown> | null
  /** Its Video Builder set (migration 477): the set's music is under it. */
  studio_project_id?: string | null
  /** Clip first (migration 478, lib/studio-clips): a 'clip' (one hook, body
   *  or CTA, studio_part its label) or a 'combo' (a video put together from
   *  the clips in studio_parts, in order). */
  studio_role?: 'clip' | 'combo' | null; studio_part?: string | null; studio_parts?: string[] | null
}

/** A studio video's brand rules as the cut check reads them (lib/studio-rules), or null. */
export async function studioOf(db: Db, row: Pick<EditRow, 'user_id' | 'studio_brand_id'>): Promise<Campaign | null> {
  if (!row.studio_brand_id) return null
  const { data } = await db.from('trybe_brand_rules').select('brand_id, brand_name, sheet').eq('user_id', row.user_id).eq('brand_id', row.studio_brand_id).maybeSingle()
  if (!data?.sheet) return null
  return sheetToCampaign(readSheet(data.sheet), { id: String(data.brand_id), name: String(data.brand_name || '') })
}

/** The brand's offer, from its rule sheet (lib/studio-rules), for a sale's words (lib/event-packs). */
async function offerOf(db: Db, row: Pick<EditRow, 'user_id' | 'studio_brand_id'>): Promise<Offer | null> {
  if (!row.studio_brand_id) return null
  const { data } = await db.from('trybe_brand_rules').select('sheet').eq('user_id', row.user_id).eq('brand_id', row.studio_brand_id).maybeSingle()
  return data?.sheet ? readSheet(data.sheet).offer : null
}

/** A TRYBE ad's batch and scripts (migration 468), or null for any other video. */
export async function trybeOf(db: Db, row: Pick<EditRow, 'user_id' | 'trybe_campaign_id'>): Promise<{ campaign: Campaign; scripts: Script[] } | null> {
  if (!row.trybe_campaign_id) return null
  const { data: c } = await db.from('trybe_campaigns').select('id,brand_id,name,setup').eq('id', row.trybe_campaign_id).eq('user_id', row.user_id).maybeSingle()
  if (!c) return null
  const { data: rows } = await db.from('trybe_campaign_scripts').select('*').eq('campaign_id', c.id).order('idx', { ascending: true }).limit(400)
  return {
    campaign: readCampaign({ ...((c.setup as object) || {}), name: c.name, brandId: c.brand_id }, String(c.id)),
    scripts: ((rows ?? []) as Record<string, unknown>[]).map(scriptFromRow),
  }
}

const now = () => new Date().toISOString()
const base = () => (process.env.YOUTUBE_INGEST_URL || '').replace(/\/+$/, '')
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://www.mvpaffiliate.io').replace(/\/+$/, '')

/** WHICH B-ROLL FILES ARE IN THE VIDEO, and why any are not, when there
 *  were several: "" for one file. Pure. */
export function brollFilesLine(names: string[], shots: Shot[], plan: Pick<Plan, 'placements'>, unseen: number[] = []): string {
  if (names.length < 2) return ''
  const used = new Set(plan.placements.filter((p) => !p.off).map((p) => shots.find((s) => s.n === p.shot)?.clip).filter((c): c is number => c !== undefined))
  const seen = new Set(shots.map((s) => s.clip))
  const left = names.map((n, i) => ({ n: n || `file ${i + 1}`, i })).filter(({ i }) => !used.has(i))
  const why = (i: number) => (unseen.includes(i) ? 'MVP could not open it' : !seen.has(i) ? 'no clear shots in it' : 'nothing in it fitted what you said')
  return ` B-roll from ${used.size} of ${names.length} files.${left.length ? ` Not used: ${left.map(({ n, i }) => `${n} (${why(i)})`).join(', ')}.` : ''}`
}

/** A reason from the video server inside a sentence of ours: its own full
 *  stop dropped, so the card never ends on "video..". Pure. */
export function oneStop(s: unknown): string {
  return String(s ?? '').replace(/[\s.]+$/, '')
}

export async function videoServer<T>(path: string, body: unknown, timeoutMs: number): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  if (!base()) return { ok: false, status: 0, error: 'MVP’s video server is not set up.' }
  try {
    const r = await fetch(`${base()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(process.env.YOUTUBE_INGEST_SECRET ? { 'x-ingest-secret': process.env.YOUTUBE_INGEST_SECRET } : {}) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    })
    const data = await r.json().catch(() => ({})) as T & { error?: string }
    if (!r.ok) return { ok: false, status: r.status, error: data?.error || `the video server answered ${r.status}` }
    return { ok: true, data }
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error && /timeout|abort/i.test(e.name + e.message) ? 'the video server took too long' : 'the video server did not answer' }
  }
}

/** A file of this creator's in the bucket, from its public address, or null. */
export function ownPath(url: string, userId: string): string | null {
  const marker = `/storage/v1/object/public/${EDIT_BUCKET}/`
  const i = String(url || '').indexOf(marker)
  if (i < 0) return null
  const path = decodeURIComponent(url.slice(i + marker.length).split('?')[0])
  return path.startsWith(`${userId}/`) && !path.includes('..') ? path : null
}

async function tierOf(db: Db, userId: string): Promise<string> {
  const { data } = await db.from('integrations').select('tier').eq('user_id', userId).maybeSingle()
  return String(data?.tier || 'pro')
}
/** Whether a Video Builder feature that left Labs is open to a member: Pro, the team, or TRYBE MVP Plus (lib/trybe-plan builderFeatureOpen). */
async function builderOpenFor(db: Db, userId: string, feature: 'sound_effects' | 'set_eyes' | 'picture_rules' | 'long_take'): Promise<boolean> {
  const { data } = await db.from('integrations').select('*').eq('user_id', userId).maybeSingle()
  return builderFeatureOpen(feature, String(data?.tier || 'pro'), trybePlanOf(data))
}
/** Whether a member has the look kit and its overlays: Pro, the team, or TRYBE MVP Plus (lib/trybe-plan lookKitOpen). */
async function kitOpenFor(db: Db, userId: string): Promise<boolean> {
  const { data } = await db.from('integrations').select('*').eq('user_id', userId).maybeSingle()
  return lookKitOpen(String(data?.tier || 'pro'), trybePlanOf(data))
}

async function set(db: Db, id: string, patch: Record<string, unknown>) {
  await db.from('review_edits').update({ ...patch, updated_at: now() }).eq('id', id)
}

/** The set's other videos with a look and stills (sharedLook): only the
 *  parts of their rows it needs, newest first. */
async function lookSiblings(db: Db, row: EditRow): Promise<Array<{ mix: string | null; look: string | null; fix: MakeFix | null; stills: StillRound[] | null }>> {
  const { data, error } = await db.from('review_edits')
    .select('id, k:info->joined->k, mix:info->joined->mix->id, fix:info->joined->fix, stills:info->joined->stills')
    .eq('user_id', row.user_id).eq('studio_project_id', row.studio_project_id).neq('id', row.id)
    .order('updated_at', { ascending: false }).limit(80)
  if (error || !Array.isArray(data)) return []
  return (data as Array<{ k: unknown; mix: unknown; fix: unknown; stills: unknown }>)
    .filter((r) => typeof r.k === 'number' && Array.isArray(r.stills))
    .map((r) => ({ mix: typeof r.mix === 'string' ? r.mix : null, look: lookFor(r.k as number).id, fix: (r.fix && typeof r.fix === 'object' ? r.fix : null) as MakeFix | null, stills: r.stills as StillRound[] }))
}

/** Said on a clip whose words came from its recording's one transcript, so
 *  a clip written down again never looks the same (lib/heard-words). */
export const HEARD_NOTE = ' Its words came from the one recording it was cut from, so it was not written down again.'

/** Look at the takes, write the review down, see the B-roll, make the plan.
 *  Claims the row first, so two ticks never read the same video. */
export async function readTakes(db: Db, row: EditRow): Promise<void> {
  const { data: claimed } = await db.from('review_edits')
    .update({ status: 'reading', note: 'Reading your takes', attempts: (row.attempts || 0) + 1, updated_at: now() })
    .eq('id', row.id).eq('status', 'queued').select('id')
  if (!claimed?.length) return
  const fail = (note: string) => set(db, row.id, { status: 'failed', note })
  try {
    if (!transcriptionConfigured()) return await fail('MVP cannot write down what you say right now (no speech service set up).')
    const src = await takes(db, row)
    if (!src.ok) return await fail(src.error)
    const who = { userId: row.user_id, tier: await tierOf(db, row.user_id) }
    if (row.info?.joined?.talking) return await readJoinedTalking(db, row, row.info.joined, who, fail)
    if (row.info?.voiceover === true) return await readVoiceover(db, row, src, who, fail)
    const many = joined(src.review)
    const probe = await videoServer<{ duration: number; width: number; height: number; hasAudio: boolean; parts?: { duration: number; width: number; height: number; hasAudio: boolean }[] }>('/probe', { ...src.review, frames: 0 }, 90_000)
    // A server from before takes could be joined refuses the files, or reads one.
    const updating = 'MVP’s video server is being updated. Press Try again in half an hour.'
    if (!probe.ok) return await fail(probe.status === 404 || (many && probe.status === 400) ? updating : `MVP could not open your review take: ${oneStop(probe.error)}.`)
    if (many && !Array.isArray(probe.data.parts)) return await fail(updating)
    const files = takeFiles(row.review_src)
    if (many && probe.data.parts) {
      const mixed = mixedShapes(files, probe.data.parts)
      if (mixed) return await fail(mixed)
      const quiet = probe.data.parts.findIndex((p) => !p.hasAudio)
      if (quiet >= 0) return await fail(`${files[quiet]?.name || `File ${quiet + 1}`} has no sound, so MVP cannot hear what to cut. Take it out of this video, or film it again.`)
    }
    if (!probe.data.hasAudio) return await fail('Your take has no sound, so MVP cannot hear what to cut.')
    // Filmed the way its kind is made: a review sideways, an ad upright.
    const kindNow = cleanSettings(row.settings).kind
    const upright = probe.data.height > probe.data.width
    if (kindNow === 'review' && upright) return await fail('This take was filmed upright. An Amazon and YouTube review is filmed sideways: film it again sideways, or add it as a TRYBE ad.')
    // THE EDIT STUDIO TAKES VERTICAL 9:16 ONLY (Seb, 2026-11-26).
    if (row.studio_brand_id && !upright) return await fail('The Video Builder takes vertical 9:16 video only, and this take is sideways. Film it upright, or edit it in the Review Editor.')
    const sideNote = kindNow === 'trybe' && !upright ? ' It was filmed sideways, so the upright ad is cut from the middle of the picture.' : ''
    // The sound alone, small, for the transcript; deleted straight after.
    // The sound, and where it is quiet (the dead air, lib/review-edit PACE).
    const audio = await videoServer<{ url: string; silences?: [number, number][] }>('/stream-audio', { ...src.review, userId: row.user_id, silences: true }, 295_000)
    if (!audio.ok) return await fail(many && audio.status === 400 ? updating : `MVP could not take the sound from your review take: ${oneStop(audio.error)}.`)
    // A clip cut from one recording brings its words from that recording's
    // one transcript (lib/heard-words): not written down, or paid for, again.
    // ONE LONG TAKE (lib/studio-clips LongTake, Labs): its parts' words, each moved by the parts before it.
    const lt = row.studio_role === 'clip' ? row.info?.longTake ?? null : null
    const lengths = many && Array.isArray(probe.data.parts) ? probe.data.parts.map((p) => p.duration) : [probe.data.duration]
    const known = lt ? joinHeard(lt.heard, lengths) : row.studio_role === 'clip' ? readHeard(row.info?.heard, probe.data.duration) : null
    const cues = known ?? await transcribeToCues(audio.data.url, { prompt: await nameHint(db, row) })
    // What it cost, every time it is written down (Whisper, lib/ai-usage); never when it was not.
    if (!known) recordUsage({ userId: row.user_id, tier: who.tier, feature: 'review_edit_transcribe', model: 'fal-whisper', images: 1 })
    const audioPath = ownPath(audio.data.url, row.user_id)
    if (audioPath) await db.storage.from(EDIT_BUCKET).remove([audioPath])
    // Words stretched over a walk-in or a walk-off are put back to their size.
    const words = tidyWordTimes(cleanWords(cues.map((c) => ({ start: c.start, end: c.end, text: c.text }))))
    // A whole take says much more than a Video Builder clip: one hook or CTA can be three words (Seb, 2026-11-28).
    if (words.length < (row.studio_role === 'clip' ? 1 : 8)) return await fail(row.studio_role === 'clip' ? `MVP heard no words in ${row.studio_part || 'this clip'}. Check that it is the take with you saying it.` : 'MVP heard almost nothing in your review take. Check that it is the take where you talk.')
    const lines = linesOf(words)
    // ── PICTURES OF THE START AND THE END ───────────────────────────────────
    // Where a creator walks in and gets ready, and where they walk to the
    // camera to stop it. Taken while the B-roll is looked at, so the reading
    // takes no longer for it. A video server from before it could take
    // pictures at chosen moments sends evenly spread ones instead: those are
    // not used, and the plan is made from the words, as before.
    const moments = edgeMoments(words, probe.data.duration)
    const edgeFrames: Promise<{ at: number; jpg: string }[]> = moments.length
      ? videoServer<{ frames: { at: number; jpg: string }[] }>('/probe', { ...src.review, frames: moments.length, at: moments, width: 320 }, 120_000)
        .then((fp) => (fp.ok && Array.isArray(fp.data.frames) && fp.data.frames.every((f) => moments.some((m) => Math.abs(m - f.at) < 0.05)) ? fp.data.frames : []))
        .catch(() => [])
      : Promise.resolve([])
    // MVP'S EYES (lib/set-eyes, Labs): this clip one picture a second, beside the set's B-roll, each file looked at
    // once for the set. A look that fails falls back to the old one, said on the card.
    const eyesOn = row.studio_role === 'clip' && await builderOpenFor(db, who.userId, 'set_eyes').catch(() => false)
    const cameraLook: Promise<OnCamera | null> = eyesOn ? eyesOnCamera(row, src.review, probe.data.duration, lines, who).catch(() => null) : Promise.resolve(null)
    const eyes = eyesOn && src.broll ? await eyesOnBroll(db, row, src.broll, who).catch(() => null) : null
    // THE PRODUCT CUT OUT of what MVP saw (lib/product-cutout), once for the set, beside the rest of the read.
    const cutLook = eyes ? cutoutForSet(db, row, eyes, who).catch(() => null) : Promise.resolve(null)
    const seen = eyes ? { shots: eyes.shots, info: eyes.info, unseen: eyes.unseen } : src.broll ? await lookAtBroll(db, row.id, src.broll, who) : { shots: [] as Shot[], info: undefined, unseen: [] as number[] }
    // Its own stretch of the set's B-roll, so no video shows a shot twice.
    const shots: Shot[] = shotsInRanges(seen.shots, row.info?.brollRanges, seen.info?.starts ?? [0])
    const brollInfo = seen.info
    // B-roll files MVP could not take pictures of (several files only).
    const brollUnseen = seen.unseen
    // A B-roll of another product (a batch paired wrong) is caught here, not
    // put over the talk: its moments are planned but left off, and said.
    // Not in a Video Builder set (Seb, 2026-12-12): its B-roll is what the creator put in this set for this
    // brand, and the check had switched off a body's B-roll of the very product it talks about.
    const check = shots.length && !row.studio_brand_id ? await brollFits({ words, shots, product: row.product, who }) : null
    await set(db, row.id, { note: 'Watching how your take starts and ends' })
    const frames = await edgeFrames
    // A TRYBE AD FROM A BATCH (migration 468, lib/trybe-edit): its script,
    // found from what was said when the take did not say which. Unsure is
    // said, and the take is cut from the words alone.
    const tb = await trybeOf(db, row).catch(() => null)
    let script: Script | null = null
    let scriptNote = ''
    if (tb) {
      script = row.trybe_script_idx ? tb.scripts.find((s) => s.idx === row.trybe_script_idx) ?? null : null
      if (!script) {
        const m = matchScript(words, tb.scripts)
        script = m ? tb.scripts.find((s) => s.idx === m.idx) ?? null : null
        if (script && m) {
          await db.from('review_edits').update({ trybe_script_idx: script.idx }).eq('id', row.id)
          scriptNote = ` Matched to script ${script.idx}, "${script.title}": ${m.hit} of its ${m.of} words heard.`
        } else scriptNote = ' MVP could not tell which script this take is, so it was cut from your words alone. Pick its script in your batch.'
      }
      // Filmed: the script moves along in the batch (never back from submitted).
      if (script && (script.status === 'draft' || script.status === 'approved')) await db.from('trybe_campaign_scripts').update({ status: 'shot', updated_at: now() }).eq('campaign_id', tb.campaign.id).eq('idx', script.idx)
    }
    await set(db, row.id, { note: 'Deciding the cuts' })
    // QUICK HOOKS AND CTAS (lib/studio-clips quickPlanFor, Labs): from the words alone.
    const quick = row.studio_role === 'clip' && !lt && quickPlanFor({ part: row.studio_part, settings: cleanSettings(row.settings), allowed: canUsePreview('quick_clips', who.tier), shots: shots.length })
    const camera = await cameraLook
    const plan = quick ? quickPlan() : await planEdit({ words, lines, shots, product: row.product || (tb ? tb.campaign.product.name : null), kind: kindNow, frames, who, script: script && tb ? scriptText(script, tb.campaign.rules.productDelaySec) : null, seen: camera ? cameraText(camera) : null, longTake: !!lt, idea: ideaOf(row.info) })
    if (check && !check.fits) plan.placements = plan.placements.map((p) => ({ ...p, off: true }))
    // B-roll never covers the creator showing the product to the camera.
    let cleared = 0
    if (camera?.shows.length) { const c = clearOfShows(plan.placements, lines, camera.shows); plan.placements = c.placements; cleared = c.cleared }
    const cut = await cutLook
    const eyesNote = eyesOn ? eyesWords({ camera, eyes, hadBroll: !!src.broll, cleared }) + cutoutCardWords(cut?.kept, !!cut?.made) : ''
    const settings = cleanSettings(row.settings)
    if (!settings.title.text && plan.title) settings.title.text = plan.title
    const brollNote = (files.length > 1 ? ` ${files.length} files joined into one video.` : '')
      + (row.broll_src && !brollInfo ? ' MVP could not open your B-roll take, so this one has none.' : '')
      + (check && !check.fits ? ' The B-roll looks like a different product, so it was left out: see below.' : '') + sideNote + scriptNote
      // SAID EITHER WAY, so a plan made without the pictures never looks like one made with them.
      + (quick ? QUICK_NOTE : plan.read === 'pictures' ? ' MVP watched how it starts and ends.' : ' MVP could not watch how it starts and ends this time, so it cut from your words alone.')
      // WHICH B-ROLL FILES WENT IN, and why any did not.
      + brollFilesLine(takeFiles(row.broll_src).map((f) => f.name || ''), shots, plan, brollUnseen)
      + (known ? HEARD_NOTE : '') + eyesNote
      + (lt ? ` One long take: its ${lt.parts.map((x) => x.label).join(', ')} joined back in order and read as one video, the last good try of each line kept whole.` : '')
    await set(db, row.id, {
      status: 'ready_to_make', attempts: 0,
      note: `Read: ${plan.cuts.length} ${plan.cuts.length === 1 ? 'cut' : 'cuts'}${shots.length ? `, ${plan.placements.length} B-roll ${plan.placements.length === 1 ? 'moment' : 'moments'}` : ''}. Waiting for its turn on the video server.${brollNote}`,
      info: { review: { ...probe.data, silences: Array.isArray(audio.data.silences) ? audio.data.silences : undefined }, ...(brollInfo ? { broll: { ...brollInfo, ...(brollUnseen.length ? { unseen: brollUnseen } : {}) } } : {}), ...(check ? { brollCheck: check } : {}), ...(row.info?.brollRanges ? { brollRanges: row.info.brollRanges } : {}), ...(row.info?.heard ? { heard: row.info.heard } : {}), ...(ideaOf(row.info) ? { idea: ideaOf(row.info)! } : {}), ...(eyesOn ? { eyes: eyesKept(eyes, camera, cut) } : {}), ...(lt ? { longTake: { parts: lt.parts, ...(lt.heard ? { heard: lt.heard } : {}), spans: takeSpans(lt.parts, lengths) } } : {}), counted: true }, words, shots, plan, settings,
    })
    // ONE OF THE MONTH'S EDITED VIDEOS, counted once: the first time it is
    // read. Try again and Make it again never count it twice; removing it
    // does not give it back (editAllowance).
    // A TRYBE ad counts in its own allowance (TRYBE_EDITS_MONTHLY_CAP).
    if (!row.info?.counted) recordUsage({ userId: row.user_id, tier: who.tier, feature: kindNow === 'trybe' ? PRIMARY_FEATURE.trybeEdit[0] : PRIMARY_FEATURE.reviewEdit[0], model: 'counter', images: 0 })
  } catch (e) {
    await fail(`MVP stopped while reading your takes: ${e instanceof Error ? e.message.slice(0, 200) : 'unknown'}.`)
  }
}

/** MVP'S EYES ON THE SET'S B-ROLL (lib/set-eyes, Labs): each file one picture
 *  a second, looked at once for the whole set and kept, so every hook, body
 *  and CTA that uses it reads the same look. Null when no file could be
 *  looked at (the old look is used, and said). */
async function eyesOnBroll(db: Db, row: EditRow, broll: Readable, who: { userId: string; tier: string }): Promise<{ shots: Shot[]; info: { duration: number; starts: number[] }; unseen: number[]; actions: EyesHit[]; looked: number; fresh: number; files: number; leftOut: string; looks: Array<EyesFile | null>; keys: Array<string | null>; parts: Readable[] } | null> {
  const files = takeFiles(row.broll_src)
  const parts = joined(broll) ? broll.parts : [broll]
  if (!files.length || files.length !== parts.length) return null
  await set(db, row.id, { note: 'Watching your B-roll, one picture a second' })
  const keys = files.map((f) => eyesKey(row.user_id, f))
  const looks: Array<EyesFile | null> = await Promise.all(keys.map((k) => (k ? keptLook(db, k) : Promise.resolve(null))))
  let lengths = looks.map((l) => l?.seconds ?? 0)
  if (lengths.some((l) => !(l > 0))) {
    const lp = await videoServer<{ duration: number; parts?: { duration: number }[] }>('/probe', { ...broll, frames: 0 }, 120_000)
    if (!lp.ok) return null
    const got = joined(broll) ? (Array.isArray(lp.data.parts) ? lp.data.parts.map((p) => Number(p.duration) || 0) : []) : [Number(lp.data.duration) || 0]
    if (got.length !== files.length) return null
    lengths = got
  }
  const at = new Date().toISOString()
  let fresh = 0
  for (let i = 0; i < parts.length; i += 2) {
    await Promise.all(parts.slice(i, i + 2).map(async (p, j) => {
      const k = i + j
      if (looks[k] || !(lengths[k] > 0)) return
      const look = async (): Promise<EyesFile | null> => {
        const fp = await videoServer<{ frames: { at: number; jpg: string }[] }>('/probe', { ...p, at: eyesTimes(lengths[k]), width: EYES_WIDTH }, 240_000)
        if (!fp.ok || !Array.isArray(fp.data.frames) || !fp.data.frames.length) return null
        const raw = await lookWithEyes({ system: EYES_SYSTEM, ask: eyesAsk({ seconds: lengths[k], stills: fp.data.frames.map((f) => f.at), product: row.product }), stills: fp.data.frames, who, feature: 'studio_eyes_broll' })
        if (!raw) return null
        const l = readEyesReply(raw, { seconds: lengths[k], frames: fp.data.frames.length, at })
        if (keys[k]) await keepLook(db, keys[k]!, l)
        return l
      }
      // The set's other clips, read beside this one, wait for this look rather than paying for it again.
      const got = keys[k] ? await onceForSet(db, keys[k]!, () => keptLook(db, keys[k]!), look) : { value: await look(), made: true }
      looks[k] = got.value
      if (got.value && got.made) fresh++
    }))
  }
  if (!looks.some(Boolean)) return null
  const starts = lengths.map((_, i) => Math.round(lengths.slice(0, i).reduce((t, d) => t + d, 0) * 100) / 100)
  return {
    shots: eyesShots(looks, starts), info: { duration: Math.round(lengths.reduce((t, d) => t + d, 0) * 100) / 100, starts },
    unseen: looks.map((l, k) => (l ? -1 : k)).filter((k) => k >= 0), actions: eyesActions(looks, starts),
    looked: looks.reduce((t, l) => t + (l?.frames ?? 0), 0), fresh, files: files.length, leftOut: eyesLeftOut(looks), looks, keys, parts,
  }
}

/** THE PRODUCT, CUT OUT (lib/product-cutout, Labs): from the best moment of
 *  the set's B-roll MVP saw, once for the set and kept (the set's other
 *  clips wait for it). Why there is none is kept too, so they do not try
 *  again. Null when it could not be read or made. */
async function cutoutForSet(db: Db, row: EditRow, eyes: { looks: Array<EyesFile | null>; keys: Array<string | null>; parts: Readable[] }, who: { userId: string; tier: string }): Promise<{ kept: CutoutKept; made: boolean } | null> {
  // Never holds up the clip: past its time the clip is read without it (the set's next read picks up what was kept).
  let stop: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((res) => { stop = setTimeout(() => res(null), CUTOUT_BUDGET_MS) })
  try { return await Promise.race([cutoutOnce(db, row, eyes, who), late]) } finally { clearTimeout(stop) }
}
const CUTOUT_BUDGET_MS = 110_000
async function cutoutOnce(db: Db, row: EditRow, eyes: { looks: Array<EyesFile | null>; keys: Array<string | null>; parts: Readable[] }, who: { userId: string; tier: string }): Promise<{ kept: CutoutKept; made: boolean } | null> {
  const key = cutoutKey(row.user_id, eyes.keys)
  const make = async (): Promise<CutoutKept> => {
    const c = await cutProduct(db, row, eyes, who)
    if (key) await keepCutout(db, key, c)
    return c
  }
  if (!key) return { kept: await make(), made: true }
  const got = await onceForSet(db, key, () => keptCutout(db, key), make, { waitMs: 60_000 })
  return got.value ? { kept: got.value, made: got.made } : null
}

/** One cut: a sharp full-size frame of the best moment, cropped to the
 *  product, its background removed, its shape checked, then looked at by
 *  MVP on grey. Used only on a plain yes; else the next best moment, then
 *  why there is none. */
async function cutProduct(db: Db, row: EditRow, eyes: { looks: Array<EyesFile | null>; keys: Array<string | null>; parts: Readable[] }, who: { userId: string; tier: string }): Promise<CutoutKept> {
  const at = now()
  const miss = (why: string): CutoutMissed => ({ v: CUTOUT_VERSION, missed: why, at })
  const picks = cutoutPicks(eyes.looks)
  if (!picks.length) return miss('no moment of your B-roll showed the product clearly and whole')
  let last = ''
  for (const pick of picks.slice(0, 2)) {
    const look = eyes.looks[pick.k]
    if (!look || !eyes.parts[pick.k]) continue
    const fp = await videoServer<{ frames: { at: number; jpg: string }[] }>('/probe', { ...eyes.parts[pick.k], at: grabTimes(pick.at, look.seconds), width: CUTOUT_GRAB }, 120_000)
    if (!fp.ok || !Array.isArray(fp.data.frames) || !fp.data.frames.length) { last = 'MVP’s video server could not take a picture of it'; continue }
    // The sharpest of the pictures, cropped to the product.
    let best: { crop: Buffer; sharpness: number } | null = null
    for (const f of fp.data.frames) {
      try {
        const buf = Buffer.from(f.jpg, 'base64')
        const meta = await sharp(buf).metadata()
        if (!meta.width || !meta.height) continue
        if (meta.width < 640) { last = 'the video server sent pictures too small to cut from (it is being updated)'; continue }
        const crop = await sharp(buf).extract(cropBox(pick.box, meta.width, meta.height)).jpeg({ quality: 92 }).toBuffer()
        const st = await sharp(crop).greyscale().convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0] }).stats()
        const sharpness = st.channels[0]?.stdev ?? 0
        if (!best || sharpness > best.sharpness) best = { crop, sharpness }
      } catch { /* the next picture */ }
    }
    if (!best) continue
    const hosted = await rehostToFal(`data:image/jpeg;base64,${best.crop.toString('base64')}`)
    const cutUrl = hosted ? await removeBackground(hosted) : null
    recordUsage({ userId: row.user_id, tier: who.tier, feature: 'studio_eyes_cutout', model: 'fal-rembg', images: 1 })
    if (!cutUrl) { last = 'the background could not be removed this time'; continue }
    let png: Buffer
    try {
      const r = await fetch(cutUrl, { signal: AbortSignal.timeout(30_000) })
      if (!r.ok) { last = 'the cut-out could not be fetched'; continue }
      png = Buffer.from(await r.arrayBuffer())
    } catch { last = 'the cut-out could not be fetched'; continue }
    let trimmed: { data: Buffer; info: { width: number; height: number } }
    try {
      const { data: alpha, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })
      const b = alphaBounds(alpha, info.width, info.height)
      const no = cutRefused(b)
      if (no || !b) { last = no ?? 'nothing was left after the background was removed'; continue }
      const left = Math.max(0, b.x - 6), top = Math.max(0, b.y - 6)
      trimmed = await sharp(png).extract({ left, top, width: Math.min(info.width - left, b.w + 12), height: Math.min(info.height - top, b.h + 12) })
        .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
    } catch { last = 'the cut-out could not be read'; continue }
    // LOOKED AT BY MVP, on grey: the product alone and whole, or not used.
    const grey = await sharp({ create: { width: trimmed.info.width + 40, height: trimmed.info.height + 40, channels: 3, background: '#808080' } })
      .composite([{ input: trimmed.data, left: 20, top: 20 }]).jpeg({ quality: 88 }).toBuffer()
    const small = await sharp(grey).resize({ width: 512, height: 512, fit: 'inside' }).jpeg({ quality: 85 }).toBuffer()
    const check = readCutoutCheck(await lookWithEyes({ system: CUTOUT_SYSTEM, ask: `THE PRODUCT: ${row.product || 'not named'}\nThe cut-out follows.`, stills: [{ at: 0, jpg: small.toString('base64') }], who, feature: 'studio_eyes_cutout_check' }))
    if (!check.ok) { last = `the cut did not pass MVP’s look (${check.why})`; continue }
    const path = `${row.user_id}/cutout-${hashText(`${eyes.keys[pick.k] || row.id}:${pick.at}`)}.png`
    const { error } = await db.storage.from(EDIT_BUCKET).upload(path, trimmed.data, { contentType: 'image/png', upsert: true })
    if (error) { last = 'the cut-out could not be saved'; continue }
    const url = db.storage.from(EDIT_BUCKET).getPublicUrl(path).data.publicUrl as string
    return { v: CUTOUT_VERSION, url, w: trimmed.info.width, h: trimmed.info.height, from: eyes.looks.length > 1 ? `B-roll file ${pick.k + 1} at ${pick.at}s` : `your B-roll at ${pick.at}s`, what: check.what, at }
  }
  return miss(last || 'no moment of your B-roll gave a clean cut')
}

/** MVP'S EYES ON A TALKING CLIP (lib/set-eyes, Labs): the whole clip one
 *  picture a second, with its words. Null when it could not look. */
async function eyesOnCamera(row: EditRow, review: Readable, seconds: number, lines: Array<{ start: number; text: string }>, who: { userId: string; tier: string }): Promise<OnCamera | null> {
  const fp = await videoServer<{ frames: { at: number; jpg: string }[] }>('/probe', { ...review, at: eyesTimes(seconds), width: EYES_WIDTH }, 240_000)
  if (!fp.ok || !Array.isArray(fp.data.frames) || !fp.data.frames.length) return null
  const raw = await lookWithEyes({ system: CAMERA_SYSTEM, ask: eyesAsk({ seconds, stills: fp.data.frames.map((f) => f.at), product: row.product, lines }), stills: fp.data.frames, who, feature: 'studio_eyes_camera' })
  return raw ? readCameraReply(raw, { seconds, frames: fp.data.frames.length, at: new Date().toISOString() }) : null
}

/** What a clip keeps of what MVP saw: the product sounds and the moments it was shown, for the video it goes into. */
function eyesKept(eyes: { actions: EyesHit[]; looked: number } | null, camera: OnCamera | null, cut?: { kept: CutoutKept } | null): EyesKept {
  return { broll: eyes ? { actions: eyes.actions, looked: eyes.looked } : null, camera: camera ? { shows: camera.shows, away: camera.away, actions: camera.actions, frames: camera.frames, ...(camera.face ? { face: camera.face } : {}) } : null, ...(cut ? { cutout: cut.kept } : {}), at: new Date().toISOString() }
}


/** WHAT THE B-ROLL SHOWS (Seb, 2026-11-04: "MVP is going to use snippets of
 *  each in context"): pictures through each B-roll file, grouped into shots
 *  and each described (readShots), for the plan to place them where they fit
 *  what is said. Several files are each looked at on their own (a short clip
 *  next to long ones is never missed), two at a time; where each file starts
 *  in them all is kept (starts), so a shot is found in its own file later. */
async function lookAtBroll(db: Db, id: string, broll: Readable, who: { userId: string; tier: string }): Promise<{ shots: Shot[]; info?: { duration: number; starts: number[] }; unseen: number[] }> {
  await set(db, id, { note: 'Looking through your B-roll' })
  if (!joined(broll)) {
    const bp = await videoServer<{ duration: number; frames: { at: number; jpg: string }[] }>('/probe', { ...broll, frames: 36, width: 320 }, 240_000)
    if (!bp.ok) return { shots: [], unseen: [] }
    return { shots: await readShots(bp.data.frames, bp.data.duration, who), info: { duration: bp.data.duration, starts: [0] }, unseen: [] }
  }
  // Their lengths first, from the files joined as they are made. Several
  // B-roll files are only used when the server read them all.
  const lp = await videoServer<{ duration: number; parts?: { duration: number }[] }>('/probe', { ...broll, frames: 0 }, 120_000)
  if (!lp.ok || !Array.isArray(lp.data.parts)) return { shots: [], unseen: [] }
  const lengths = lp.data.parts.map((p) => Number(p.duration) || 0)
  const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((t, d) => t + d, 0))
  const counts = framesPerFile(lengths)
  const parts = broll.parts
  const frames: { at: number; jpg: string }[] = []
  const unseen: number[] = []
  for (let i = 0; i < parts.length; i += 2) {
    await Promise.all(parts.slice(i, i + 2).map(async (p, j) => {
      const k = i + j
      const fp = counts[k] ? await videoServer<{ frames: { at: number; jpg: string }[] }>('/probe', { ...p, frames: counts[k], width: 320 }, 150_000) : null
      if (fp?.ok && Array.isArray(fp.data.frames) && fp.data.frames.length) {
        for (const f of fp.data.frames) frames.push({ at: Math.round((starts[k] + Math.min(f.at, Math.max(0, lengths[k] - 0.05))) * 100) / 100, jpg: f.jpg })
      } else unseen.push(k)
    }))
  }
  frames.sort((a, b) => a.at - b.at)
  return { shots: await readShots(frames, lp.data.duration, who, starts), info: { duration: lp.data.duration, starts }, unseen }
}

/** A VOICEOVER VIDEO, READ (the Video Builder; Seb, 2026-11-26: "only
 *  voiceover type videos, and then also videos that have talking head"). Its
 *  takes are the voice (sound files, or videos whose sound is used) and its
 *  B-roll is the whole picture, which the video server lays over the voice
 *  once it is cut. So: the voice is written down and the cuts decided from
 *  the words. There is no creator walking in to watch, no B-roll moments to
 *  place, and no shape to check on a sound file. */
async function readVoiceover(db: Db, row: EditRow, src: { review: Readable; broll: Readable | null }, who: { userId: string; tier: string }, fail: (note: string) => Promise<void>): Promise<void> {
  if (!src.broll) return await fail('A voiceover video needs B-roll: it is the whole picture. Add B-roll clips to this set, then process it again.')
  if (row.info?.joined) return await readJoined(db, row, row.info.joined, src.broll, who, fail)
  const files = takeFiles(row.review_src)
  const audio = await videoServer<{ url: string; durationSeconds?: number; silences?: [number, number][] }>('/stream-audio', { ...src.review, userId: row.user_id, silences: true }, 295_000)
  if (!audio.ok) return await fail(`MVP could not hear your voiceover: ${oneStop(audio.error)}.`)
  const duration = Math.round((Number(audio.data.durationSeconds) || 0) * 100) / 100
  // A clip cut from one recording brings its words (lib/heard-words): not written down again.
  const known = row.studio_role === 'clip' ? readHeard(row.info?.heard, duration || null) : null
  const cues = known ?? await transcribeToCues(audio.data.url, { prompt: await nameHint(db, row) })
  if (!known) recordUsage({ userId: row.user_id, tier: who.tier, feature: 'review_edit_transcribe', model: 'fal-whisper', images: 1 })
  const audioPath = ownPath(audio.data.url, row.user_id)
  if (audioPath) await db.storage.from(EDIT_BUCKET).remove([audioPath])
  const words = tidyWordTimes(cleanWords(cues.map((c) => ({ start: c.start, end: c.end, text: c.text }))))
  // A Video Builder clip is one hook, body or CTA: a few words is a whole clip (Seb, 2026-11-28:
  // H1, C2 and C3 refused for having under eight words).
  const clip = row.studio_role === 'clip'
  if (words.length < (clip ? 1 : 4) || !(duration > (clip ? 0.4 : 1))) return await fail(clip ? `MVP heard no words in ${row.studio_part || 'this clip'}. Check that it is the recording with your voice for it.` : 'MVP heard almost nothing in your voiceover. Check that the hook, body and CTA files are the ones with your voice on them.')
  // WHAT THE B-ROLL SHOWS, MATCHED TO WHAT IS SAID (Seb, 2026-11-28: "is MVP
  // able to see what the video is about ... and of course, voiceover?"):
  // each line gets the shot that shows it (planVoiceShots); the video server
  // lays them, and fills any line without one with the clips taking turns.
  const lines = linesOf(words)
  // MVP'S EYES (lib/set-eyes, Labs): the set's B-roll one picture a second, each file looked at once for the set.
  const eyesOn = clip && await builderOpenFor(db, who.userId, 'set_eyes').catch(() => false)
  const eyes = eyesOn ? await eyesOnBroll(db, row, src.broll, who).catch(() => null) : null
  // THE PRODUCT CUT OUT of what MVP saw (lib/product-cutout), once for the set, beside the rest of the read.
  const cutLook = eyes ? cutoutForSet(db, row, eyes, who).catch(() => null) : Promise.resolve(null)
  const seen = eyes ? { shots: eyes.shots, info: eyes.info, unseen: eyes.unseen } : await lookAtBroll(db, row.id, src.broll, who)
  // Its own stretch of the set's B-roll, so no video shows a shot twice.
  const pool = shotsInRanges(seen.shots, row.info?.brollRanges, seen.info?.starts ?? [0])
  await set(db, row.id, { note: 'Deciding the cuts' })
  const quick = clip && quickPlanFor({ part: row.studio_part, settings: cleanSettings(row.settings), allowed: canUsePreview('quick_clips', who.tier), shots: 0 })
  const plan = quick ? quickPlan() : await planEdit({ words, lines, shots: [], product: row.product, kind: 'trybe', frames: [], who, script: null })
  plan.placements = pool.length ? await planVoiceShots({ lines, shots: pool, product: row.product, who }).catch(() => []) : []
  const settings = cleanSettings(row.settings)
  if (!settings.title.text && plan.title) settings.title.text = plan.title
  const clips = takeFiles(row.broll_src).length
  const matched = plan.placements.length
  const cut = await cutLook
  await set(db, row.id, {
    status: 'ready_to_make', attempts: 0,
    note: `Read: ${plan.cuts.length} ${plan.cuts.length === 1 ? 'cut' : 'cuts'}. Waiting for its turn on the video server. Voiceover${files.length > 1 ? ` from ${files.length} voice files joined in order` : ''}, over ${clips} B-roll ${clips === 1 ? 'clip' : 'clips'} that make the whole picture.`
      + (matched ? ` MVP matched a shot to ${matched} of its ${lines.length} lines by what they say.` : pool.length ? ' MVP could not match shots to the lines this time, so the clips take turns.' : ' MVP could not look at the B-roll this time, so the clips take turns.')
      + (row.info?.brollRanges ? ' Its B-roll is its own stretch of the set’s footage, so no shot repeats in its videos.' : '')
      + (known ? HEARD_NOTE : '') + (quick ? QUICK_NOTE : '') + (eyesOn ? eyesWords({ camera: null, eyes, hadBroll: true, cleared: 0, voice: true }) + cutoutCardWords(cut?.kept, !!cut?.made) : ''),
    info: { voiceover: true, review: { duration, width: 1080, height: 1920, hasAudio: true, silences: Array.isArray(audio.data.silences) ? audio.data.silences : undefined }, ...(seen.info ? { broll: { ...seen.info, ...(seen.unseen.length ? { unseen: seen.unseen } : {}) } } : {}), ...(row.info?.brollRanges ? { brollRanges: row.info.brollRanges } : {}), ...(row.info?.heard ? { heard: row.info.heard } : {}), ...(eyesOn ? { eyes: eyesKept(eyes, null, cut) } : {}), counted: true },
    words, shots: pool, plan, settings,
  })
  if (!row.info?.counted) recordUsage({ userId: row.user_id, tier: who.tier, feature: PRIMARY_FEATURE.trybeEdit[0], model: 'counter', images: 0 })
}

/** Where each matched shot lands in the finished voiceover; for a clip held
 *  to its own stretches of B-roll, every moment of it, so the video server
 *  never fills from footage the set's other parts use. */
function voicePlan(row: Pick<EditRow, 'info' | 'plan' | 'shots'>, words: Word[], spec: { segments: Segment[]; seconds: number }) {
  if (row.info?.joined?.windows?.length) return row.info.joined.windows
  const starts = row.info?.broll?.starts ?? [0]
  const windows = voiceShotWindows({ placements: row.plan?.placements ?? [], lines: linesOf(words), shots: row.shots || [], starts, segments: spec.segments, seconds: spec.seconds })
  const ranges = row.info?.brollRanges
  if (!ranges?.length) return windows
  const total = row.info?.broll?.duration ?? 0
  const lengths = ranges.map((_, k) => (k < starts.length ? (k + 1 < starts.length ? starts[k + 1] : total) - starts[k] : 0))
  return rangeWindows({ windows, ranges, lengths, seconds: spec.seconds })
}

/** A VOICE JOINED LINE BY LINE (lib/voice-lines; Seb, 2026-11-28: "i want MVP
 *  to work like my claude local editor works"). Its words are the takes'
 *  own, already on the joined voice, so it is not written down again; nothing
 *  is cut, because the voice was cut where it was joined; and the B-roll is
 *  matched to its lines as any voiceover. */
async function readJoined(db: Db, row: EditRow, j: Joined, broll: Readable, who: { userId: string; tier: string }, fail: (note: string) => Promise<void>): Promise<void> {
  const words = tidyWordTimes(cleanWords(Array.isArray(j.words) ? j.words : []))
  const duration = Math.round((Number(j.seconds) || 0) * 100) / 100
  if (!words.length || !(duration > 1)) return await fail('This video\u2019s joined voice has no words. Add the recording again in the Make step.')
  const lines = linesOf(words)
  // The set's catalog, looked at once for every video; else this video's own look.
  const cat = Array.isArray(j.catalog) && j.catalog.length ? catalogShots(j.catalog) : null
  const seen = cat ? { shots: cat.shots as Shot[], info: { duration: cat.duration, starts: cat.starts }, unseen: [] as number[] } : await lookAtBroll(db, row.id, broll, who)
  await set(db, row.id, { note: 'Matching your B-roll to each line' })
  // SHOTS LINE BY LINE BY ROLE (lib/variation): the Film notes, the hook's
  // "this", the reaction and the CTA frame, each scene once, end to end.
  let joinedNow: Joined = j
  let placements: Plan['placements'] = []
  if (cat && Array.isArray(j.lineTimes) && j.lineTimes.length && Array.isArray(j.catalog)) {
    const picks = await planRoleShots({ lines: j.lineTimes, clips: j.catalog, hookKind: j.hookKind ?? null, pairs: j.pairs ?? [], who, rules: await learnedRules(db, row.user_id) })
    const windows = roleWindows({ lines: j.lineTimes, picks: picks ?? [], clips: j.catalog, seconds: duration, hookKind: j.hookKind ?? null, pairs: j.pairs ?? [] })
    joinedNow = { ...j, windows, picked: picks ? 'editor' : 'order', accentPick: await pickAccents({ lines: j.lineTimes, who }) }
  } else placements = seen.shots.length ? await planVoiceShots({ lines, shots: seen.shots, product: row.product, who }).catch(() => []) : []
  const plan: Plan = { cuts: [], keys: [], placements, title: j.title || '', read: 'words' }
  const settings = cleanSettings(row.settings)
  if (!settings.title.text && plan.title) settings.title.text = plan.title
  const clips = takeFiles(row.broll_src).length
  const level = j.lufs != null ? ` Its voice came out at ${j.lufs} LUFS${j.truePeak != null ? `, peaks ${j.truePeak} dBTP` : ''}.` : ' The video server did not report the voice\u2019s level.'
  await set(db, row.id, {
    status: 'ready_to_make', attempts: 0,
    note: `Read: its voice is ${j.pieces.map((p) => p.line).join(', ')} from your one recording, joined line by line.${level}${j.claimNotes?.length ? ` ${j.claimNotes.join(' ')}` : ''} Over ${clips} B-roll ${clips === 1 ? 'clip' : 'clips'}${cat ? ' from the set\u2019s shot catalog' : ''}.`
      + (joinedNow.windows ? (joinedNow.picked === 'editor' ? ` Shots chosen line by line from the catalog: ${joinedNow.windows.length} shots, each scene once.` : ' MVP could not choose the shots line by line this time, so the catalog\u2019s moments go in order.') : placements.length ? ` MVP matched a shot to ${placements.length} of its ${lines.length} lines by what they say.` : seen.shots.length ? ' MVP could not match shots to the lines this time, so the clips take turns.' : ' MVP could not look at the B-roll this time, so the clips take turns.')
      + (j.k != null ? ` Look: ${lookFor(j.k).says}.` : '') + (j.open?.length ? ` Still open: ${j.open.join('; ')}.` : ''),
    info: { voiceover: true, joined: joinedNow, review: { duration, width: 1080, height: 1920, hasAudio: true }, ...(seen.info ? { broll: { ...seen.info, ...(seen.unseen.length ? { unseen: seen.unseen } : {}) } } : {}), counted: true },
    words, shots: seen.shots, plan, settings,
  })
}

/** When the QA sheet's stills are taken: the opening title, every timed title
 *  (the offer and the end cue among them), every split screen. Up to 8. Pure. */
export function qaMoments(seconds: number, title: number | null, titles: number[], windows: RoleWindow[]): number[] {
  const at = [...(title != null ? [title] : []), ...titles.map((t) => t + 0.6), ...windows.filter((w) => w.split).map((w) => w.at + 0.5)]
    .map((t) => Math.round(Math.min(Math.max(0, t), Math.max(0, seconds - 0.2)) * 100) / 100)
  return Array.from(new Set(at)).sort((a, b) => a - b).slice(0, 8)
}

/** The creator's own rules from videos they would not post (lib/studio-learned), as the editors read them. */
async function learnedRules(db: Db, userId: string): Promise<string> {
  const { data } = await db.from('trybe_directory_meta').select('value').eq('key', rulesKey(userId)).maybeSingle()
  return rulesText(readRules(data?.value))
}

/** A TALKING TAKE JOINED LINE BY LINE (lib/variation; Seb, 2026-11-28: "If
 *  users want to do talking method, that should be also taken into
 *  consideration"). Its words are the takes' own; nothing is cut; the B-roll
 *  is chosen line by line by role from the set's catalog and laid where each
 *  line's Film note asks for a shot, the hook on the face. */
async function readJoinedTalking(db: Db, row: EditRow, j: Joined, who: { userId: string; tier: string }, fail: (note: string) => Promise<void>): Promise<void> {
  const words = tidyWordTimes(cleanWords(Array.isArray(j.words) ? j.words : []))
  const duration = Math.round((Number(j.seconds) || 0) * 100) / 100
  if (!words.length || !(duration > 1)) return await fail('This video\u2019s joined take has no words. Add the video again in the Make step.')
  const cat = Array.isArray(j.catalog) && j.catalog.length ? catalogShots(j.catalog) : null
  let inserts: Array<{ at: number; len: number; from: number }> = []
  let picked: 'editor' | 'order' = 'order'
  let windows: RoleWindow[] = []
  if (cat && Array.isArray(j.lineTimes) && j.lineTimes.length && Array.isArray(j.catalog)) {
    await set(db, row.id, { note: 'Choosing the B-roll line by line' })
    const picks = await planRoleShots({ lines: j.lineTimes, clips: j.catalog, hookKind: j.hookKind ?? null, pairs: j.pairs ?? [], who, rules: await learnedRules(db, row.user_id) })
    picked = picks ? 'editor' : 'order'
    windows = roleWindows({ lines: j.lineTimes, picks: picks ?? [], clips: j.catalog, seconds: duration, hookKind: null, pairs: [] })
    inserts = talkingInserts(windows, j.lineTimes, cat.starts)
  }
  const plan: Plan = { cuts: [], keys: [], placements: [], title: j.title || '', read: 'words' }
  const settings = cleanSettings(row.settings)
  if (!settings.title.text && plan.title) settings.title.text = plan.title
  const level = j.lufs != null ? ` Its sound came out at ${j.lufs} LUFS${j.truePeak != null ? `, peaks ${j.truePeak} dBTP` : ''}.` : ' The video server did not report the sound\u2019s level.'
  await set(db, row.id, {
    status: 'ready_to_make', attempts: 0,
    note: `Read: ${j.pieces.map((p) => p.line).join(', ')} from your one take on camera, joined line by line.${level}${j.claimNotes?.length ? ` ${j.claimNotes.join(' ')}` : ''}`
      + (inserts.length ? ` ${inserts.length} B-roll ${inserts.length === 1 ? 'shot' : 'shots'} ${picked === 'editor' ? 'chosen line by line from the catalog' : 'from the catalog in order (MVP could not choose them line by line this time)'}, the hook on your face.` : cat ? ' No line asks for B-roll, so it is all on your face.' : ' There is no shot catalog for this set, so it has no B-roll.')
      + (j.k != null ? ` Look: ${lookFor(j.k).says}.` : '') + (j.open?.length ? ` Still open: ${j.open.join('; ')}.` : ''),
    info: { joined: { ...j, inserts, windows, picked, ...(Array.isArray(j.lineTimes) && j.lineTimes.length ? { accentPick: await pickAccents({ lines: j.lineTimes, who }) } : {}) }, review: { duration, width: 1080, height: 1920, hasAudio: true }, ...(cat ? { broll: { duration: cat.duration, starts: cat.starts } } : {}), counted: true },
    words, shots: [], plan, settings,
  })
}

/** The music picked for a Video Builder set (studio_projects.options.music),
 *  when it is still one of this creator's accepted beds; or why it is not
 *  used; or null when the set has no music. */
async function musicFor(db: Db, row: Pick<EditRow, 'user_id' | 'studio_project_id' | 'info'>): Promise<{ url: string; label: string } | { missed: string; label: string } | null> {
  if (!row.studio_project_id) return null
  const { data: proj, error } = await db.from('studio_projects').select('options').eq('id', row.studio_project_id).eq('user_id', row.user_id).maybeSingle()
  if (error) return { label: 'Music', missed: 'MVP could not read this set’s music choice, so this video was made without music. Press Make it again to try once more.' }
  const m = (proj?.options as { music?: { bedId?: unknown; label?: unknown } | null } | null)?.music
  if (!m || typeof m.bedId !== 'string') return null
  const label = typeof m.label === 'string' && m.label.trim() ? m.label.trim().slice(0, 120) : 'Your music bed'
  // The creator's own track, or one from the shared library (migration 478).
  let read = await db.from('music_beds').select('id, url, status, user_id, shared').eq('id', m.bedId).maybeSingle()
  if (read.error) read = await db.from('music_beds').select('id, url, status, user_id').eq('id', m.bedId).eq('user_id', row.user_id).maybeSingle()
  const bed = read.data && (read.data.user_id === row.user_id || read.data.shared === true) ? read.data : null
  if (!bed?.url) return { label, missed: 'The music picked for this set is gone, so this video was made without music. Pick music again, then press Make it again.' }
  if (bed.status !== 'accepted') return { label, missed: 'The music picked for this set is no longer accepted, so this video was made without music. Pick music again, then press Make it again.' }
  // ONE TRACK PER VARIATION (Seb's method, step 9): a shoot sheet set's videos
  // take turns through the creator's accepted tracks, starting at the set's own.
  const k = row.info?.joined?.k
  // A track made for this video's look (Seb's method, step 9), when the set has one.
  const perLook = ((proj?.options as { musicLooks?: Record<string, string> } | null)?.musicLooks ?? null)
  if (k != null && perLook?.[lookFor(k).id]) {
    // music_beds has no name column: a track is said by what it was made as.
    const { data: own } = await db.from('music_beds').select('id, url, status, styles, moods, tempo').eq('id', perLook[lookFor(k).id]).eq('user_id', row.user_id).maybeSingle()
    if (own?.url && own.status === 'accepted') return { label: `${bedName(own)} (made for the ${lookFor(k).id} look)`.slice(0, 120), url: String(own.url) }
  }
  if (k != null && k > 0) {
    // (A select naming a label column, which music_beds never had, failed and
    // left every video on the set's own track while the rotation was promised.)
    const { data: mine } = await db.from('music_beds').select('id, url, styles, moods, tempo').eq('user_id', row.user_id).eq('status', 'accepted').order('created_at', { ascending: true }).limit(20)
    const list = ((mine ?? []) as Array<{ id: string; url: string; styles?: unknown; moods?: unknown; tempo?: unknown }>).filter((b) => b.url)
    const at = list.findIndex((b) => b.id === bed.id)
    if (list.length > 1) { const b = list[((at < 0 ? 0 : at) + k) % list.length]; return { label: (b.id === bed.id ? label : bedName(b)).slice(0, 120), url: String(b.url) } }
  }
  return { label, url: String(bed.url) }
}

// ── THE MONTH'S EDITED VIDEOS (Seb, 2026-11-03: "go with 100 and 25 for free
// week"). Counted on the member's real billing month (lib/usage-cap), a
// quarter in their first 7 days (lib/intro-allowance). Used: the videos
// counted this month, plus the ones added and not read yet, so a batch never
// adds more than is left. ────────────────────────────────────────────────────
// TWO ALLOWANCES (Seb, 2026-11-16: "go with 200 trybe edits a month"): a
// review counts in the 100, a TRYBE ad in its own 200, each a quarter in the
// first week. The kind is the video's own (settings.kind).
export interface EditAllowance { used: number; limit: number | null; left: number | null; resetLabel: string; introNote: string | null; kind?: VideoKind }
export async function editAllowance(db: Db, userId: string, tier: unknown, kind: VideoKind = 'review'): Promise<EditAllowance> {
  const { data: ig } = await db.from('integrations').select('*').eq('user_id', userId).maybeSingle()
  const t = normalizeTier(tier)
  const subscribedAt = (ig?.subscribed_at as string | null | undefined) ?? null
  // TRYBE MVP Plus (lib/trybe-plan): its Video Builder videos, and no review edits
  // (the review editor is Pro). No quarter: its 3 free days have their own
  // number (TRYBE_TRIAL, Seb 2026-12-03), and the full month opens on day 4.
  const trybePlan = t === 'trial' ? trybePlanOf(ig) : null
  const trybeTrial = !!trybePlan && trybePlanTrialing(ig)
  const limit = t === 'admin' ? null : trybePlan ? (kind === 'trybe' ? plusAllowances(trybeTrial).videos : 0) : introCap(kind === 'trybe' ? trybeEditCapFor(t) : reviewEditCapFor(t), subscribedAt)
  const cap = await checkUsageCap(db, userId, kind === 'trybe' ? PRIMARY_FEATURE.trybeEdit : PRIMARY_FEATURE.reviewEdit, limit, (ig?.subscription_period_start as string | null) ?? null, (ig?.subscription_period_end as string | null) ?? null)
  let pendingQ = db.from('review_edits').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).in('status', ['queued', 'reading']).is('info->counted', null)
  pendingQ = kind === 'trybe' ? pendingQ.eq('settings->>kind', 'trybe') : pendingQ.or('settings->>kind.is.null,settings->>kind.neq.trybe')
  const { count: pending } = await pendingQ
  const used = (cap?.used ?? 0) + (pending ?? 0)
  const note = limit === null ? null : trybePlan ? (trybeTrial ? `Your ${TRYBE_TRIAL_DAYS} free days include ${TRYBE_TRIAL.videos} videos. The full month opens on day ${TRYBE_TRIAL_DAYS + 1}.` : null) : introNote(subscribedAt)
  return { used, limit, left: limit === null ? null : Math.max(0, limit - used), resetLabel: cap?.resetLabel ?? '', introNote: note, kind }
}
/** The words when the month's edited videos are used up. Pure. */
export function allowanceFullWords(a: EditAllowance): string {
  return `You have used all ${a.limit} ${a.kind === 'trybe' ? 'TRYBE ad edits' : 'edited videos'} for this month${a.resetLabel ? `. More on ${a.resetLabel}` : ''}.${a.introNote ? ` ${a.introNote}` : ''}`
}

/** The order a line is worked through: turns between members (lib/review-edit-queue). */
export async function lineOrder(db: Db, line: 'make' | 'read'): Promise<string[]> {
  const status = line === 'make' ? 'ready_to_make' : 'queued'
  const { data: rows } = await db.from('review_edits').select('id,user_id,created_at,updated_at').eq('status', status)
    .order(line === 'make' ? 'updated_at' : 'created_at', { ascending: true }).limit(300)
  if (!rows?.length) return []
  const since = new Date(Date.now() - SERVED_WINDOW_MS).toISOString()
  const { data: served } = await db.from('review_edits').select('user_id,status,updated_at,made_at')
    .in('status', line === 'make' ? ['making', 'done'] : ['reading', 'ready_to_make', 'making', 'done']).gte('updated_at', since).limit(2000)
  const last = lastServedBy(((served ?? []) as { user_id: string; status: string; updated_at: string; made_at: string | null }[])
    .map((x) => ({ user_id: x.user_id, at: line === 'make' && x.status === 'done' ? x.made_at : x.updated_at })))
  return fairOrder((rows as { id: string; user_id: string; created_at: string; updated_at: string }[])
    .map((r) => ({ id: r.id, user_id: r.user_id, at: line === 'make' ? r.updated_at : r.created_at })), last)
}
async function nextInLine(db: Db, line: 'make' | 'read'): Promise<EditRow | null> {
  for (const id of (await lineOrder(db, line)).slice(0, 3)) {
    const { data } = await db.from('review_edits').select('*').eq('id', id).eq('status', line === 'make' ? 'ready_to_make' : 'queued').maybeSingle()
    if (data) return data as EditRow
  }
  return null
}

/** When each Drive file was filmed, read from the file itself by the video
 *  server (for pairing a batch). Null for a file it could not read; all null
 *  when the server could not be asked, and `read` says so. */
export async function filmedTimes(token: string, fileIds: string[]): Promise<{ read: boolean; times: (string | null)[] }> {
  if (!fileIds.length) return { read: true, times: [] }
  const r = await videoServer<{ times?: unknown[] }>('/filmed', { items: fileIds.map((id) => ({ url: driveMediaUrl(id), auth: `Bearer ${token}` })) }, 110_000)
  if (!r.ok || !Array.isArray(r.data.times)) return { read: false, times: fileIds.map(() => null) }
  return { read: true, times: fileIds.map((_, i) => (typeof r.data.times![i] === 'string' && !Number.isNaN(Date.parse(r.data.times![i] as string)) ? r.data.times![i] as string : null)) }
}

/** What was put on the video when it was last sent to be made, in finished
 *  video seconds, and what was left out and why: the card shows this, not
 *  the settings, so a title that could not be drawn or a picture waiting for
 *  words never said is seen as missing (Seb's rule: report what happened). */
export interface Placed {
  title: { from: number; to: number } | { missed: string } | null; pictures: PictureTime[]; callouts?: CalloutTime[]; music?: MusicPlaced | null
  /** THE LOOK KIT (lib/look-kit): the mix asked for, and what the video server said it drew. */
  kit?: { mix: KitMix; said?: KitBack; pack?: PackKept; season?: boolean } | null
  /** Where its talking clips meet: the set's choice, and whether this video blends them (lib/review-edit joinsOf). */
  joins?: { choice: JoinCuts; blend: boolean; count: number }
  /** A clip made without captions or a title, for the look drawn when its videos are put together. */
  bare?: boolean
  /** SOUND EFFECTS (lib/sfx): the level chosen, each sound placed, and what the video server said it mixed. */
  sfx?: { level: SfxLevel; cues: Array<{ name: string; at: number }>; said?: unknown } | null
  /** THE VOICE LEVELLED (lib/set-eyes, Labs): the clips by their labels, and what the video server said it did. */
  level?: { labels: string[]; said?: unknown } | null
  /** PRODUCT POP-OUTS (lib/product-cutout, Labs): when each was asked for, each moment left out with why, or why there were none. */
  cutout?: { spots: Array<{ from: number; to: number }>; missed: string[]; none?: string } | null
}
/** What the video server said about the look kit on one video (ingest-service kit-render). */
export interface KitBack { drawn?: boolean; missed?: string; titles?: number; captions?: boolean; cue?: boolean; finePrint?: boolean; season?: string[] }

/** THE LOOK KIT on a video: the member's choice, when it is not Classic and
 *  their Labs switch lets them (lib/labs-preview look_kit); else null, and
 *  the video is made in MVP's classic look. */
async function kitChoiceOf(db: Db, row: Pick<EditRow, 'user_id'>, settings: EditSettings): Promise<KitChoice | null> {
  if (settings.kind !== 'trybe' || !settings.kit || settings.kit.mode === 'classic') return null
  return (await kitOpenFor(db, row.user_id)) ? settings.kit : null
}
/** A steady number for a video, so Auto gives it the same look on every make. */
function kitKOf(id: string): number { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h }
/** The brand a video is for, for its end cue. */
/** The names a Video Builder take is written down with, the brand and the
 *  product, as the listen's hint (lib/shorts-transcribe), so the captions
 *  spell them right (Seb, 2026-12-02: the brand's name was spelled wrong). */
async function nameHint(db: Db, row: EditRow): Promise<string> {
  if (!row.studio_brand_id) return ''
  const brand = await brandNameOf(db, row).catch(() => null)
  return [brand, row.product].filter(Boolean).join(' ')
}

async function brandNameOf(db: Db, row: Pick<EditRow, 'user_id' | 'studio_project_id' | 'studio_brand_id' | 'info'>): Promise<string | null> {
  if (row.info?.joined?.brand) return row.info.joined.brand
  if (row.studio_project_id) {
    const { data } = await db.from('studio_projects').select('brand_name').eq('id', row.studio_project_id).eq('user_id', row.user_id).maybeSingle()
    if (data?.brand_name) return String(data.brand_name)
  }
  if (row.studio_brand_id) {
    const { data } = await db.from('trybe_brand_rules').select('brand_name').eq('user_id', row.user_id).eq('brand_id', row.studio_brand_id).maybeSingle()
    if (data?.brand_name) return String(data.brand_name)
  }
  return null
}

/** The title as a picture, in the creator's folder, overwritten on each make. */
/** Drawn for a 1920 wide frame: on the wide version it keeps its own size,
 *  on the vertical one it is half as big again, so it reads on a phone. */
async function titleImage(db: Db, row: EditRow, t: EditSettings['title']): Promise<{ url: string; widthPct: { wide: number; vertical: number } } | null> {
  try {
    const { png, width } = await drawTitle(t.text, { look: t.look, color: t.color, size: t.size, position: t.position })
    const path = `${row.user_id}/edit-title-${row.id}.png`
    const { error } = await db.storage.from(EDIT_BUCKET).upload(path, png, { contentType: 'image/png', upsert: true })
    if (error) return null
    const share = Math.min(0.9, Math.max(0.1, width / 1920))
    return { url: `${db.storage.from(EDIT_BUCKET).getPublicUrl(path).data.publicUrl}?v=${Date.now()}`, widthPct: { wide: share, vertical: Math.min(0.9, share * 1.5) } }
  } catch { return null }
}

/** A product title as a picture (calloutTimes), in its own look (the look,
 *  colour and size chosen under Product titles), in the creator's folder,
 *  overwritten on each make. Null when it could not be drawn. */
async function calloutImage(db: Db, row: EditRow, text: string, k: number, cl: CalloutLook, spot: Spot): Promise<{ url: string; widthPct: { wide: number; vertical: number } } | null> {
  try {
    const { png, width } = await drawTitle(text, { look: cl.look, color: cl.color, size: cl.size, position: spot === 'center' || spot === 'safe-upper' ? 'top' : spot === 'safe-lower' ? 'bottom' : spot })
    const path = `${row.user_id}/edit-callout-${row.id}-${k}.png`
    const { error } = await db.storage.from(EDIT_BUCKET).upload(path, png, { contentType: 'image/png', upsert: true })
    if (error) return null
    const share = Math.min(0.85, Math.max(0.08, width / 1920))
    return { url: `${db.storage.from(EDIT_BUCKET).getPublicUrl(path).data.publicUrl}?v=${Date.now()}`, widthPct: { wide: share, vertical: Math.min(0.9, share * 1.5) } }
  } catch { return null }
}

/** Send a planned video to the video server. Claims the row first. */
export async function startMaking(db: Db, row: EditRow): Promise<void> {
  // A Video Builder video put together from its clips (clip first).
  if (row.studio_role === 'combo') return startAssembling(db, row)
  const { data: claimed } = await db.from('review_edits')
    .update({ status: 'making', note: 'Being made on MVP’s video server', attempts: (row.attempts || 0) + 1, updated_at: now() })
    .eq('id', row.id).eq('status', 'ready_to_make').select('id')
  if (!claimed?.length) return
  if (row.raw_deleted_at && hasUpload(row)) return set(db, row.id, { status: 'failed', note: 'The raw takes were deleted, so this cannot be made again. Add them again.' })
  const src = await takes(db, row)
  if (!src.ok) return set(db, row.id, { status: 'failed', note: src.error })
  if (!row.words?.length || !row.plan || !row.info?.review) return set(db, row.id, { status: 'queued', note: 'Reading your takes again' })
  const settings = cleanSettings(row.settings)
  const words = row.words
  let info = row.info
  // A video read before the dead air was found from the sound: found now.
  let silences = row.info.review.silences
  if (!Array.isArray(silences)) {
    const a = await videoServer<{ url: string; silences?: [number, number][] }>('/stream-audio', { ...src.review, userId: row.user_id, silences: true }, 240_000)
    if (a.ok) {
      const p = ownPath(a.data.url, row.user_id)
      if (p) await db.storage.from(EDIT_BUCKET).remove([p])
      if (Array.isArray(a.data.silences)) {
        silences = a.data.silences
        info = { ...info, review: { ...row.info.review, silences } }
        await set(db, row.id, { info })
      }
    }
  }
  const voiceover = row.info?.voiceover === true
  if (voiceover && !src.broll) return set(db, row.id, { status: 'failed', note: 'A voiceover video needs B-roll: it is the whole picture. Add B-roll clips to this set, then process it again.' })
  // ONE LONG TAKE AS ONE VIDEO (Labs): lines whole, cut only between them, punch-ins, B-roll under whole lines.
  const makingLong = row.studio_role === 'clip' && !!row.info?.longTake && !voiceover
  // A voiceover's B-roll is its picture, made by the video server; nothing is laid over it.
  const spec = renderSpec({ words, lines: linesOf(words), plan: row.plan, shots: voiceover ? [] : row.shots || [], duration: row.info.review.duration, settings, hasBroll: !voiceover && !!row.broll_src, silences: silences ?? [], keepAll: !!row.info?.joined, ...(row.info?.joined?.talking ? { inserts: row.info.joined.inserts ?? [] } : {}), rules: CUT_RULES, whole: makingLong })
  // A clip can be a one second CTA; a whole video under 3 seconds was cut too far.
  if (spec.seconds < (row.studio_role === 'clip' ? 0.6 : 3)) return set(db, row.id, { status: 'failed', note: 'Almost everything was cut. Put some cuts back and make it again.' })
  if (makingLong && info?.longTake) {
    const lt = info.longTake
    const lines = linesOf(words)
    info = { ...info, longTake: { ...lt, marks: longTakeMarks(lt.spans ?? [], spec.segments), holds: spec.holds.length, said: longTakeWords({ lines: keptLineCount(lines, row.plan.cuts), segs: spec.segments, inserts: spec.inserts, holds: spec.holds, hadBroll: !!row.broll_src }) } }
  }
  // THE FINISHED VIDEO AGAINST THE BRIEF (lib/trybe-edit checkCut): from the
  // words that are in this cut and when they are heard, every time it is made.
  if (row.trybe_campaign_id) {
    const tb = await trybeOf(db, row).catch(() => null)
    if (tb) await db.from('review_edits').update({ trybe_check: checkCut({ words: outputWords(words, spec.segments), seconds: spec.seconds, campaign: tb.campaign }) }).eq('id', row.id)
  } else if (row.studio_brand_id && row.studio_role !== 'clip') {
    // A Video Builder video: checked against its brand's rules (lib/studio-rules).
    // A clip is checked as part of each video it is in (startAssembling).
    const rules = await studioOf(db, row).catch(() => null)
    if (rules) await db.from('review_edits').update({ trybe_check: checkCut({ words: outputWords(words, spec.segments), seconds: spec.seconds, campaign: rules }) }).eq('id', row.id)
  }
  const job = makeRenderJob({ shortId: `edit-${row.id}`, userId: row.user_id, reservationId: null })
  if (!job) return set(db, row.id, { status: 'failed', note: 'MVP’s video server is not set up for background work.' })
  // THE LOOK KIT (lib/look-kit): this video's own look, when its member picked
  // one. A clip of a set is made bare (no captions, no title): its videos get
  // their look when they are put together (startAssembling). A whole video
  // gets it here; MVP's classic title and end cue go too, marked kitAlt, so
  // the video server uses them only if it cannot draw the kit.
  const kitChoice = await kitChoiceOf(db, row, settings).catch(() => null)
  const clipBare = !!kitChoice && row.studio_role === 'clip'
  const jn0 = row.info?.joined
  const kitMix = kitChoice && row.studio_role !== 'clip' ? mixFor(kitChoice, jn0?.k ?? kitKOf(row.id)) : null
  const kit = kitMix && kitChoice ? kitPlan({
    mix: kitMix, seconds: spec.seconds, words: spec.words, title: settings.title.text || null,
    hookEnd: jn0?.lineTimes?.find((l) => l.kind === 'hook')?.end ?? null, ctaFrom: jn0?.lineTimes?.find((l) => l.kind === 'cta')?.at ?? null,
    cueText: cueTextFor(kitChoice, await brandNameOf(db, row).catch(() => null)), finePrint: kitChoice.finePrint,
  }) : null
  const title = !clipBare && kitChoice?.mode !== 'none' && settings.title.on && settings.title.text ? await titleImage(db, row, settings.title) : null
  // A title on for the whole video (a disclosure) stays to the last frame.
  const titleTo = settings.title.seconds === 0 ? spec.seconds + 1 : 0.3 + settings.title.seconds
  const shown = spec.pictures.filter((p): p is Extract<PictureTime, { from: number }> => 'from' in p)
  // The product's titles, each drawn; one that could not be drawn is said, not dropped.
  const callouts: CalloutTime[] = []
  const calloutPics: { url: string; position: Spot; widthPct: { wide: number; vertical: number }; opacity: number; startSec: number; endSec: number; xy?: { x: number; y: number }; kitAlt?: boolean }[] = []
  const calloutKs: number[] = []
  for (const c of spec.callouts) {
    if (!('from' in c)) { callouts.push(c); continue }
    const img = await calloutImage(db, row, c.text, c.k, settings.calloutLook, spec.calloutSpot)
    if (!img) { callouts.push({ k: c.k, text: c.text, missed: 'It could not be drawn, so it is not on this video. Make it again to try once more.' }); continue }
    callouts.push(c)
    calloutPics.push({ url: img.url, position: spec.calloutSpot, widthPct: img.widthPct, opacity: 1, startSec: c.from, endSec: c.to })
    calloutKs.push(c.k)
  }
  // THE CTA FRAME (lib/variation): the sheet's offer from the CTA to the end,
  // above the product inside the 4:5 area, and an end cue that names the brand.
  const jn = row.info?.joined
  const look = jn && jn.k != null ? lookFor(jn.k) : null
  /** The CTA frame and this look's accents, drawn with the fixes asked for. */
  const framePics = async (fix: MakeFix | undefined): Promise<typeof calloutPics> => {
    const out: typeof calloutPics = []
    // None: nothing drawn but the captions, so no accent titles, offer or end cue either.
    if (!jn || !look || kitChoice?.mode === 'none') return out
    const ctaAt = jn.lineTimes?.find((l) => l.kind === 'cta')?.at ?? null
    const times = ctaTimes({ ctaAt, seconds: spec.seconds })
    const cl = { ...settings.calloutLook, look: look.titleLook, color: look.titleColor }
    const offerText = (jn.offer || '').trim()
    // THE ACCENTS OF THIS LOOK (lib/accents): titles only at the punch moments,
    // the offer in the look's own way. A talking video's shapes stay off the face.
    const accents = planAccents({ look: look.id, lines: jn.lineTimes ?? [], windows: jn.talking ? [] : jn.windows ?? [], clips: jn.catalog ?? [], pick: jn.accentPick ?? {}, offer: offerText, seconds: spec.seconds, talking: !!jn.talking, lower: !!fix?.lower })
    let offerDrawn = false
    for (const [k, a] of accents.entries()) {
      const d = await drawAccent(a, look, { big: !!fix?.offerBig, small: !!fix?.smaller })
      if (!d) continue
      const path = `${row.user_id}/edit-accent-${row.id}-${k}.png`
      const { error: upErr } = await db.storage.from(EDIT_BUCKET).upload(path, d.png, { contentType: 'image/png', upsert: true })
      if (upErr) continue
      const share = Math.min(0.9, Math.max(0.12, (d.width / 1920) * 1.5))
      out.push({ url: `${db.storage.from(EDIT_BUCKET).getPublicUrl(path).data.publicUrl}?v=${Date.now()}`, position: a.spot, widthPct: { wide: share / 1.5, vertical: share }, opacity: 1, startSec: a.from, endSec: a.to, ...(a.xy ? { xy: a.xy } : {}) })
      if (a.kind === 'offer') offerDrawn = true
    }
    if (offerText && times.offer && !offerDrawn) {
      const img = await calloutImage(db, row, offerText, 90, { ...cl, size: 'large', ...(fix?.offerBig ? { look: 'highlight' as const, color: 'yellow' as const } : {}) }, fix?.lower ? 'safe-lower' : 'safe-upper')
      if (img) out.push({ url: img.url, position: fix?.lower ? 'safe-lower' : 'safe-upper', widthPct: img.widthPct, opacity: 1, startSec: times.offer.from, endSec: times.offer.to })
    }
    if (jn.brand) {
      const img = await calloutImage(db, row, endCue(jn.brand), 91, { ...cl, size: fix?.smaller ? 'small' : 'medium' }, 'safe-lower')
      // Only in case the look kit's own end cue cannot be drawn.
      if (img) out.push({ url: img.url, position: 'safe-lower', widthPct: img.widthPct, opacity: 1, startSec: times.cue.from, endSec: times.cue.to, ...(kit?.cta ? { kitAlt: true } : {}) })
    }
    return out
  }
  let fix: MakeFix | undefined = jn?.fix
  let frame = await framePics(fix)
  // What the render lays over the picture, shared by the stills so they show the same.
  const logoSpec = spec.logo ? {
    url: spec.logo.url, position: spec.logo.position, widthPct: LOGO_WIDTH[spec.logo.size], opacity: spec.logo.opacity,
    // The first or the last seconds; on the whole video it has no timing.
    ...(spec.logo.when === 'start' ? { startSec: 0, endSec: Math.min(spec.seconds, spec.logo.seconds) }
      : spec.logo.when === 'end' ? { startSec: Math.max(0, spec.seconds - spec.logo.seconds), endSec: spec.seconds + 1 } : {}),
  } : undefined
  const titleSpec = title ? { url: title.url, position: settings.title.position, startSec: settings.title.seconds === 0 ? 0 : 0.3, endSec: titleTo, widthPct: title.widthPct, ...(kit?.titles ? { kitAlt: true } : {}) } : undefined
  const ownPictures = shown.map((p) => {
    const pic = settings.pictures[p.k]
    // On for the whole video: no timing, so it is there from the first frame to the last.
    return { url: p.url, position: pic.position, widthPct: PICTURE_WIDTH[pic.size], opacity: pic.opacity, ...(pic.when === 'whole' ? {} : { startSec: p.from, endSec: p.to }) }
  })
  const voPlan = voiceover && src.broll ? voicePlan(row, words, spec) : null
  const brollNow = !voiceover && spec.inserts.length ? src.broll : null
  // THE STILLS BEFORE THE RENDER (Seb's method, step 8: "Make a still at every
  // title and at the CTA, and look at them. It took three rounds of stills to
  // get right"): the video server makes each still from the render's own
  // pieces, MVP looks at them as a viewer, fixes what a make can fix (the
  // offer bolder, the titles lower or smaller), draws them again and looks
  // again, up to three looks. Only then is the video made, once.
  const stills: StillRound[] = []
  const canStill = !!jn && !!look && (voiceover ? !!src.broll : !!jn.talking)
  // ONE CHECK PER LOOK (lib/studio-learned sharedLook): a first make in a set
  // where another video in this look already passed its stills is made the
  // way that one settled, and not checked again. Said on the video.
  const shared = canStill && jn && look && !jn.fix && row.studio_project_id ? await lookSiblings(db, row).then((sib) => sharedLook(sib, look.id)).catch(() => null) : null
  if (shared && jn) {
    fix = Object.keys(shared.fix).length ? { ...shared.fix } : undefined
    frame = await framePics(fix)
    const fixed = (['offerBig', 'lower', 'smaller'] as const).filter((k) => shared.fix[k])
    stills.push({ round: 1, made: false, same: shared.from, ...(fixed.length ? { fixed } : {}) })
  } else if (canStill && jn && look) {
    const started = Date.now()
    const rules = readRules((await db.from('trybe_directory_meta').select('value').eq('key', rulesKey(row.user_id)).maybeSingle()).data?.value)
    const said = words.map((w) => w.text).join(' ')
    // Last make's sheets are replaced, so they do not pile up.
    const oldSheets = (jn.stills ?? []).map((r) => (r.sheet ? ownPath(r.sheet, row.user_id) : null)).filter((x): x is string => !!x)
    if (oldSheets.length) await db.storage.from(EDIT_BUCKET).remove(oldSheets)
    const times = qaMoments(spec.seconds, settings.title.on && settings.title.text ? 0.8 : null, [...calloutPics, ...frame].map((c) => c.startSec), jn.windows ?? [])
    const base = {
      userId: row.user_id, times, duration: row.info.review.duration, segments: spec.segments, words: spec.words, zooms: spec.zooms,
      captionStyle: look.caption, grade: kitMix ? (kitMix.grade === 'none' ? undefined : kitMix.grade) : look.grade, color: settings.color, logo: logoSpec, title: titleSpec, ...(kit ? { kit } : {}),
      ...(voiceover && src.broll ? { voiceover: { clips: joined(src.broll) ? src.broll.parts : [src.broll], plan: voPlan, labelStyle: look.id } }
        // One file each, or the files the render joins first: the same as the render is sent.
        : { ...(joined(src.review) ? { mainParts: src.review.parts } : { mainUrl: src.review.url, mainAuth: src.review.auth }), ...(brollNow ? { ...(joined(brollNow) ? { brollParts: brollNow.parts } : { brollUrl: brollNow.url, brollAuth: brollNow.auth }), inserts: spec.inserts } : {}) }),
    }
    for (let round = 1; round <= LOOK_ROUNDS; round++) {
      if (round > 1 && Date.now() - started > STILLS_BUDGET_MS - STILL_ROUND_MS) { stills.push({ round, made: false, why: 'out of time for another look; the finished video is checked instead' }); break }
      await set(db, row.id, { note: `Checking the stills before the render (look ${round} of ${LOOK_ROUNDS})` })
      const r = await videoServer<{ sheet?: string; at?: number[]; missed?: number[] }>('/stills', { ...base, pictures: [...ownPictures, ...calloutPics, ...frame] }, STILL_ROUND_MS)
      if (!r.ok || !r.data.sheet) { stills.push({ round, made: false, why: r.ok ? 'no sheet came back' : r.status === 404 ? 'the video server is being updated' : oneStop(r.error) }); break }
      const v = await watchAsViewer({ sheetUrl: r.data.sheet, words: said, hook: jn.lineTimes?.find((l) => l.kind === 'hook')?.say ?? '', offer: jn.offer ?? '', rules, who: { userId: row.user_id, tier: 'pro' } })
      const next = v && !v.pass ? nextFix(fix, v.problems) : null
      stills.push({ round, made: true, sheet: r.data.sheet, at: r.data.at ?? [], missed: r.data.missed ?? [], pass: v ? v.pass : null, problems: v?.problems ?? [], ...(next ? { fixed: next.added } : {}) })
      if (!next) break
      fix = next.fix
      frame = await framePics(fix)
    }
  }
  calloutPics.push(...frame)
  if (jn) info = { ...info, joined: { ...jn, fix, ...(canStill ? { stills } : {}) } }
  if (shared) await set(db, row.id, { note: `Stills as ${shared.from}, same look; being made on MVP’s video server` })
  else if (stills.length) await set(db, row.id, { note: `Stills checked (${stills.filter((x) => x.made).length} ${stills.filter((x) => x.made).length === 1 ? 'look' : 'looks'}); being made on MVP’s video server` })
  // THE SET'S MUSIC, under the voice (lib/studio-render): asked for here,
  // said as in only once the video server reports it mixed it.
  // A clip has none: the music goes under each whole video it is in.
  const clip = row.studio_role === 'clip'
  const music = clip ? null : await musicFor(db, row).catch(() => null)
  const placed: Placed = {
    // A title the look kit draws is said by the kit's own report, not here.
    title: !settings.title.on || !settings.title.text || kit?.titles || clipBare ? null
      : title ? { from: settings.title.seconds === 0 ? 0 : 0.3, to: Math.min(spec.seconds, titleTo) }
      : { missed: 'The title could not be drawn, so it is not on this video. Make it again to try once more.' },
    pictures: spec.pictures,
    callouts,
    music: music ? ('missed' in music ? { label: music.label, missed: music.missed } : { label: music.label, asked: true }) : null,
    ...(kitMix && kit ? { kit: { mix: kitMix } } : {}),
    ...(clipBare ? { bare: true } : {}),
  }
  // THE CAPTIONS IT IS SENT WITH (a Video Builder video, never a clip: a clip
  // is checked inside each video it is put into), for checkCaptions once made.
  info = { ...info, captionWords: !clip && !clipBare && row.studio_brand_id ? keepCaptionWords(spec.words, { cuts: segmentCuts(spec.segments), seconds: spec.seconds }) : undefined, captionCheck: undefined, cutRules: CUT_RULES } as NonNullable<EditRow['info']>
  await set(db, row.id, { info: { ...info, placed } })
  const broll = brollNow
  // A voiceover goes to its own address, so a server from before them
  // answers 404 (wait for the update) instead of failing on a sound file.
  const sent = await videoServer<{ accepted?: boolean; pictures?: number; music?: boolean }>(voiceover ? '/render-voiceover' : '/render-edit', {
    // One file each, or the files the video server joins first.
    ...(joined(src.review) ? { mainParts: src.review.parts } : { mainUrl: src.review.url, mainAuth: src.review.auth }),
    ...(broll ? (joined(broll) ? { brollParts: broll.parts } : { brollUrl: broll.url, brollAuth: broll.auth }) : {}),
    ...(voiceover && src.broll ? { voiceover: { clips: joined(src.broll) ? src.broll.parts : [src.broll], plan: voPlan, ...(row.info?.joined?.k != null ? { labelStyle: lookFor(row.info.joined.k).id } : {}) } } : {}),
    ...(music && 'url' in music ? { music: { url: music.url, volume: 0.2, ...(jn ? { fit: true } : {}) } } : {}),
    // A still at every title, the split screens and the CTA, for the QA sheet (lib/studio-learned).
    ...(jn && jn.k != null ? { qaStills: qaMoments(spec.seconds, settings.title.on && settings.title.text ? 0.8 : null, calloutPics.map((c) => c.startSec), jn.windows ?? []) } : {}),
    // Made ready to be joined to the set's other clips (ingest-service clip-join).
    ...(clip ? { clip: true } : {}),
    // A shoot sheet variation (lib/variation): its own caption look and grade, and the copy without captions.
    ...(jn && jn.k != null ? { captionStyle: lookFor(jn.k).caption, grade: lookFor(jn.k).grade, ...(jn.clean ? { alsoClean: true } : {}) } : {}),
    // THE LOOK KIT: the plan the video server draws, and the look's grade.
    ...(kit && kitMix ? { kit, ...(kitMix.grade !== 'none' ? { grade: kitMix.grade } : {}) } : {}),
    userId: row.user_id, job, callbackUrl: `${appUrl()}/api/review-edit/callback`,
    segments: spec.segments, inserts: spec.inserts, zooms: spec.zooms, ...(spec.holds.length ? { holds: spec.holds } : {}), color: settings.color,
    // Dead Space is made in the shape it was filmed (lib/review-edit deadSpaceFormat).
    // A bare clip has no captions: its videos are captioned when put together.
    formats: settings.kind === 'deadspace' ? [deadSpaceFormat(row.info.review)] : settings.formats, cropX: settings.cropX, words: clipBare ? [] : spec.words,
    // SMOOTH CUTS (lib/review-edit EditSettings.smoothCuts): the take's own cuts, and where a talking take's lines were joined.
    // A long take's cuts between lines stay hard: the punch-in is what changes there.
    smoothCuts: settings.smoothCuts !== false && !makingLong, ...(jn?.jumps?.length ? { jumps: jn.jumps } : {}),
    logo: logoSpec,
    title: titleSpec,
    pictures: [...ownPictures, ...calloutPics],
  }, 60_000)
  // A video server from before music makes the video without it, and says nothing.
  if (sent.ok && placed.music?.asked) {
    placed.music = musicAfterAccept(placed.music, sent.data.music)
    if (placed.music?.missed) await set(db, row.id, { info: { ...info, placed } })
  }
  // A video server older than the product titles draws four pictures and
  // says nothing: a title past what it draws is said to be left out.
  if (sent.ok && calloutPics.length) {
    const room = typeof sent.data.pictures === 'number' ? sent.data.pictures : 4
    const over = shown.length + calloutPics.length - room
    if (over > 0) {
      const cut = new Set(calloutKs.slice(-over))
      placed.callouts = callouts.map((c) => (cut.has(c.k) ? { k: c.k, text: c.text, missed: 'MVP’s video server was being updated and drew fewer titles. Make it again to add this one.' } : c))
      await set(db, row.id, { info: { ...info, placed } })
    }
  }
  if (!sent.ok) {
    // Not there yet (the server is updating): back in line, not a failure.
    // Nor a try: the claim's count is given back, so a server that was being
    // deployed never later fails this video as "stopped 3 times".
    if (sent.status === 404 || sent.status === 0) return set(db, row.id, { status: 'ready_to_make', attempts: row.attempts || 0, note: `Waiting for MVP’s video server (${sent.error}). It is tried again by itself.` })
    return set(db, row.id, { status: 'failed', note: `The video server would not take it: ${oneStop(sent.error)}.` })
  }
}

// ── CLIP FIRST: THE VIDEOS PUT TOGETHER FROM CLIPS (lib/studio-clips) ───────
/** How many of one member's videos go to the video server in one batch: its
 *  clips are downloaded once for all of them. */
export const ASSEMBLE_AT_ONCE = 30
type PartRow = Pick<EditRow, 'id' | 'status' | 'note' | 'outputs' | 'studio_part' | 'made_at' | 'words' | 'plan' | 'shots' | 'info' | 'settings' | 'broll_src'>
const PART_COLS = 'id,status,note,outputs,studio_part,made_at,words,plan,shots,info,settings,broll_src'
const partState = (p: PartRow | undefined): ClipState | null => (p ? { label: p.studio_part || 'A clip', status: p.status, note: p.note, hasOutput: !!p.outputs?.vertical?.url } : null)

/** Videos waiting for their clips, moved on: ready once every clip is
 *  edited, stopped (and said why) when one failed, waiting again when that
 *  clip is tried again. A video that failed on its own (its join) is left
 *  for the creator to try again. */
export async function sweepCombos(db: Db, o: { userId?: string; ids?: string[] } = {}): Promise<number> {
  let q = db.from('review_edits').select('id,user_id,status,note,studio_parts,info').eq('studio_role', 'combo').in('status', ['waiting', 'failed'])
  if (o.userId) q = q.eq('user_id', o.userId)
  if (o.ids?.length) q = q.in('id', o.ids)
  const { data: combos, error } = await q.order('updated_at', { ascending: true }).limit(300)
  if (error || !combos?.length) return 0
  const want = combos.filter((c: { status: string; info: { clipFailed?: boolean } | null }) => c.status === 'waiting' || c.info?.clipFailed)
  const ids = Array.from(new Set(want.flatMap((c: { studio_parts: string[] | null }) => c.studio_parts || []))) as string[]
  if (!ids.length) return 0
  const parts = new Map<string, PartRow>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from('review_edits').select('id,status,note,outputs,studio_part').in('id', ids.slice(i, i + 200))
    for (const p of (data ?? []) as PartRow[]) parts.set(p.id, p)
  }
  let moved = 0
  for (const c of want as Array<{ id: string; status: string; note: string | null; studio_parts: string[] | null; info: Record<string, unknown> | null }>) {
    const st = comboState((c.studio_parts || []).map((id) => partState(parts.get(id))))
    if (st.state === 'ready') { await set(db, c.id, { status: 'ready_to_make', note: 'Its clips are edited. In line to be put together.', info: { ...(c.info || {}), clipFailed: false } }); moved++ }
    else if (st.state === 'failed') { if (c.status !== 'failed' || c.note !== st.note) { await set(db, c.id, { status: 'failed', note: st.note, info: { ...(c.info || {}), clipFailed: true } }); moved++ } }
    else if (c.status !== 'waiting' || c.note !== st.note) { await set(db, c.id, { status: 'waiting', note: st.note, info: { ...(c.info || {}), clipFailed: false } }); moved++ }
  }
  return moved
}

/** A clip was made: the videos waiting for it move on, and the videos put
 *  together from its last cut are put together again (not one already sent). */
async function releaseCombos(db: Db, userId: string, clipId: string, madeAt: string): Promise<void> {
  const { data } = await db.from('review_edits').select('id,status,made_at,studio_send').eq('user_id', userId).eq('studio_role', 'combo').contains('studio_parts', [clipId]).limit(300)
  const rows = (data ?? []) as Array<{ id: string; status: string; made_at: string | null; studio_send: { state?: string } | null }>
  // A new clip is a fresh start for the video: its tries count again from none.
  for (const r of rows) if (remakeOnClip(r, madeAt)) await set(db, r.id, { status: 'ready_to_make', attempts: 0, note: 'One of its clips was made again, so it is being put together again.' })
  const waiting = rows.filter((r) => r.status === 'waiting' || r.status === 'failed').map((r) => r.id)
  if (waiting.length) await sweepCombos(db, { userId, ids: waiting })
}

/** This member's videos of one set that are ready, put together on the video
 *  server in one batch: each checked against the brand's rules as a whole,
 *  with the set's music under it. */
async function startAssembling(db: Db, first: EditRow): Promise<void> {
  let q = db.from('review_edits').select('*').eq('user_id', first.user_id).eq('status', 'ready_to_make').eq('studio_role', 'combo')
  q = first.studio_project_id ? q.eq('studio_project_id', first.studio_project_id) : q.is('studio_project_id', null)
  const { data: ready } = await q.order('updated_at', { ascending: true }).limit(ASSEMBLE_AT_ONCE)
  const wanted = ((ready ?? []) as EditRow[]).filter((r) => r.studio_brand_id === first.studio_brand_id)
  if (!wanted.some((r) => r.id === first.id)) wanted.unshift(first)
  const { data: claimedRows } = await db.from('review_edits')
    .update({ status: 'making', note: 'Being put together on MVP\u2019s video server', updated_at: now() })
    .in('id', wanted.slice(0, ASSEMBLE_AT_ONCE).map((r) => r.id)).eq('status', 'ready_to_make').select('id')
  const claimedIds = new Set(((claimedRows ?? []) as { id: string }[]).map((r) => r.id))
  const combos = wanted.filter((r) => claimedIds.has(r.id))
  if (!combos.length) return
  // EACH SEND IS A TRY, as for a single video (startMaking): a video whose
  // putting together keeps stopping the video server stops after MAX_ATTEMPTS
  // with a reason (moveQueue), instead of being sent again for ever and taking
  // everyone's renders down with it.
  for (const c of combos) await db.from('review_edits').update({ attempts: (c.attempts || 0) + 1 }).eq('id', c.id)
  // Their clips, each once.
  const ids = Array.from(new Set(combos.flatMap((c) => c.studio_parts || [])))
  const parts = new Map<string, PartRow>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from('review_edits').select(PART_COLS).eq('user_id', first.user_id).in('id', ids.slice(i, i + 200))
    for (const p of (data ?? []) as PartRow[]) parts.set(p.id, p)
  }
  const rules = await studioOf(db, first).catch(() => null)
  const music = await musicFor(db, first).catch(() => null)
  // THE LOOK KIT (lib/look-kit): each video's own look, drawn as it is put
  // together. Auto's video numbers run on through the set, so neighbours
  // never share a title style, caption style or grade.
  const tier = await tierOf(db, first.user_id).catch(() => 'free')
  // THE LOOK KIT, EDITING WITH INTENT AND THE OVERLAYS: Pro and TRYBE MVP Plus since 2026-12-08 (lib/trybe-plan lookKitOpen).
  const kitAllowed = await kitOpenFor(db, first.user_id).catch(() => false)
  const intentAllowed = kitAllowed
  // EVENT PACKS (lib/event-packs; Seb, 2026-12-09): the holiday, a sale, Valentine's and the year's big events,
  // put on a video that talks about them. Wherever the look kit is: Pro and TRYBE MVP Plus since 2026-12-10.
  const packsOpen = packsOpenFor(kitAllowed, tier)
  // SOUND EFFECTS (lib/sfx; Seb, 2026-12-10): only when the set's look asks for them. Pro and TRYBE MVP Plus since 2026-12-15.
  const sfxOpen = kitAllowed && await builderOpenFor(db, first.user_id, 'sound_effects').catch(() => false)
  // THE VOICE LEVELLED (lib/set-eyes step 1): every clip to the same loudness as the video is put together. Pro and Plus since 2026-12-15.
  const levelOn = await builderOpenFor(db, first.user_id, 'set_eyes').catch(() => false)
  const offer = packsOpen ? await offerOf(db, first).catch(() => null) : null
  const today = todayUS()
  let nextK = 0
  const recent: Structure[] = []
  if (kitAllowed && first.studio_project_id) {
    const { data: sib } = await db.from('review_edits').select('info,updated_at').eq('user_id', first.user_id).eq('studio_project_id', first.studio_project_id).eq('studio_role', 'combo').order('updated_at', { ascending: false }).limit(2000)
    for (const r of (sib ?? []) as Array<{ info: { kitK?: number; intent?: IntentKept } | null }>) {
      const k = Number(r.info?.kitK); if (Number.isInteger(k) && k >= nextK) nextK = k + 1
      const d = r.info?.intent?.device; if (d && d !== 'none' && recent.length < 1) recent.push(d)
    }
  }
  const brandName = kitAllowed ? await brandNameOf(db, first).catch(() => null) : null
  const job = (id: string) => makeRenderJob({ shortId: `edit-${id}`, userId: first.user_id, reservationId: null })
  const clipUrls: string[] = []
  const clipIndex = new Map<string, number>()
  const items: { job: string; parts: number[]; music?: { url: string; volume: number }; smooth?: boolean; kit?: Record<string, unknown>; grade?: string; words?: Array<{ text: string; start: number; end: number }>; moves?: Record<string, unknown>; qaStills?: number[]; sfx?: { under: number; cues: Array<{ name: string; take: number; at: number; gain: number }> }; level?: boolean }[] = []
  const sentIds: string[] = []
  // ONE LONG TAKE (Labs): a video of one long-take clip has its hook's end and its call to action where its
  // parts start in that clip (info.longTake.marks), not where clips meet.
  const marksOf = (mine: Array<PartRow | undefined>) => (mine.length === 1 ? mine[0]?.info?.longTake?.marks ?? null : null)
  const hookEndOf = (mine: Array<PartRow | undefined>, each: Array<{ seconds: number }>) => { const m = marksOf(mine); return m ? m.hookEnd : each[0]?.seconds ?? null }
  const ctaFromOf = (mine: Array<PartRow | undefined>, each: Array<{ seconds: number }>) => { const m = marksOf(mine); return m ? m.ctaFrom : mine.length >= 3 ? each.slice(0, -1).reduce((t, x) => t + x.seconds, 0) : null }
  // Every clip's words on the video's own timeline (lib/studio-clips joinWords).
  const timeline = (mine: PartRow[]) => {
    const each = mine.map((p) => {
      const settings = cleanSettings(p.settings)
      const vo = p.info?.voiceover === true
      const spec = renderSpec({ words: p.words || [], lines: linesOf(p.words || []), plan: p.plan as Plan, shots: vo ? [] : p.shots || [], duration: p.info?.review?.duration || 0, settings, hasBroll: !vo && !!p.broll_src, silences: p.info?.review?.silences ?? [], rules: p.info?.cutRules, whole: !!p.info?.longTake && !vo })
      const seconds = Number(p.outputs?.vertical?.seconds) || spec.seconds
      // WHAT MVP SAW (lib/set-eyes, Labs): the product sounds where their frames land in this clip, and what is on screen.
      const e = p.info?.eyes
      const starts = p.info?.broll?.starts ?? [0]
      const windows = e && vo ? voicePlan(p, p.words || [], spec) : undefined
      const laid = e && !vo ? spec.inserts : undefined
      const sounds = e ? clipSounds({ seconds, broll: e.broll?.actions ?? [], laid, windows, starts, camera: vo ? [] : e.camera?.actions ?? [], segments: spec.segments }) : []
      const screen = e ? clipScreen({ seconds, shots: p.shots || [], laid, windows, starts, camera: vo ? null : e.camera ?? null, segments: spec.segments }) : []
      // Where the face is (its face map, else where MVP saw it), and when the creator holds the product up, for the pop-outs.
      const faces = p.info?.faces?.samples?.length ? p.info.faces.samples : !vo && e?.camera?.face ? steadyFace(e.camera.face, seconds) : []
      const shown = !vo && e?.camera?.shows?.length ? shownSpans(e.camera.shows, spec.segments) : []
      return { words: outputWords(p.words || [], spec.segments), seconds, sounds, screen, eyes: !!e, faces, shown }
    })
    const seen = videoEyes(each)
    const spans = screenSpans(seen.screen, laidSpans(each.map((x) => ({ seconds: x.seconds, spans: x.shown }))))
    return { each, all: joinWords(each), seen, eyes: each.some((x) => x.eyes), cut: { ...spans, faces: videoFaces(each.map((x) => ({ seconds: x.seconds, faces: x.faces }))) } }
  }
  // WHAT EACH VIDEO SHOWS, BY WHAT IS SAID (lib/intent-run): one call per
  // video, 8 at a time, none started after two and a half minutes (a video
  // left without one is made as before and says so); kept, so a video made
  // again from the same words costs nothing.
  // Each ready video's look number in its set, given before MVP's editor runs, so its titles wear that video's own
  // look (Auto gives neighbours different title styles), in the order the videos are put together.
  const kitKs = new Map<string, number>()
  for (const c of combos) {
    const cs = cleanSettings(c.settings)
    if (!(kitAllowed && cs.kind === 'trybe' && cs.kit && cs.kit.mode !== 'classic')) continue
    if (comboState((c.studio_parts || []).map((id) => partState(parts.get(id)))).state !== 'ready') continue
    const k = Number(c.info?.kitK)
    kitKs.set(c.id, Number.isInteger(k) ? k : first.studio_project_id ? nextK++ : kitKOf(c.id))
  }
  const intents = new Map<string, IntentKept>()
  if (intentAllowed) {
    const ruleOf: IntentRules = rules ? { neverSay: rules.product.neverSay, noPrices: rules.rules.noPrices, noPercentOff: rules.rules.noPercentOff, approvedClaims: rules.rules.approvedClaims.map((x) => x.text) } : {}
    const todo = combos.filter((c) => {
      const cs = cleanSettings(c.settings)
      // The editor only where its titles are on (never under None or Classic): a set with them off costs no call.
      return comboState((c.studio_parts || []).map((id) => partState(parts.get(id)))).state === 'ready' && cs.kind === 'trybe' && !!cs.kit && pieceOn(cs.kit, 'editor')
    })
    // THE FACE MAP (step 3, lib/face-map): each clip of these videos looked at once, beside the director's
    // calls, and kept on the clip; a look that failed is tried again on a later make, after ten minutes. B-roll
    // under a voice too, since the overlays (2026-12-08): where the product is, so an arrow can point at it.
    const looks = new Map<string, PartRow>()
    for (const c of todo) for (const id of c.studio_parts || []) {
      const p = parts.get(id)
      const url = p?.outputs?.vertical?.url
      const f = p?.info?.faces
      if (!p || !url || looks.has(id)) continue
      if (f && f.url === url && (!f.missed || Date.now() - Date.parse(f.at) < 10 * 60_000)) continue
      looks.set(id, p)
    }
    const faceJobs = eachLimited([...looks.values()].map((p) => async () => {
      const faces = await mapClipFaces({ url: String(p.outputs!.vertical.url), seconds: Number(p.outputs!.vertical.seconds) || 0, who: { userId: first.user_id, tier }, frames: videoServer })
      const info = { ...(p.info || {}), faces }
      await db.from('review_edits').update({ info }).eq('id', p.id)
      parts.set(p.id, { ...p, info })
      return faces
    }), 4, 60_000)
    // The creator's own changes on earlier videos, repeated, as rules the director follows (lib/intent-review).
    const { data: logRow } = await db.from('trybe_directory_meta').select('value').eq('key', editLogKey(first.user_id)).maybeSingle()
    const learned = intentRules(Array.isArray(logRow?.value) ? (logRow!.value as EditLogEntry[]) : [])
    const got = await eachLimited(todo.map((c) => async () => {
      const mine = (c.studio_parts || []).map((id) => parts.get(id)) as PartRow[]
      const { each, all, seen, eyes } = timeline(mine)
      const cs = cleanSettings(c.settings)
      const mix = mixFor(cs.kit!, kitKs.get(c.id) ?? 0)
      return runIntent({
        // WHAT IS ON SCREEN, as MVP saw it one picture a second (lib/set-eyes, Labs): the director reads it with the words.
        ...(eyes && seen.screen.length ? { broll: seen.screen.map((s) => ({ clip: 'On screen', shows: s.shows, from: s.from, to: s.to })) } : {}),
        words: all.words.map((w) => ({ text: w.text, start: w.start, end: w.end })),
        cuts: each.slice(0, -1).reduce<number[]>((acc, x) => [...acc, (acc[acc.length - 1] ?? 0) + x.seconds], []),
        rules: ruleOf, product: c.product || brandName || '', recent, seconds: all.seconds,
        style: mix && mix.title !== 'none' ? mix.title : 'highlight', ctaFrom: ctaFromOf(mine, each),
        who: { userId: first.user_id, tier }, kept: c.info?.intent ?? null,
        // How much shows: the member's choice on the video's card, else the set's look (Story by default).
        intensity: intensityOf(c.info?.intent, cs.kit?.intensity), learned,
      })
    }), 8, 120_000)
    await faceJobs
    todo.forEach((c, i) => {
      const k = got[i]
      if (!k) return
      // Placed again with its clips' face maps: titles off the face, punches toward it. No call.
      const mine = (c.studio_parts || []).map((id) => parts.get(id)) as PartRow[]
      const { each, all } = timeline(mine)
      const talking = mine.filter((p) => p.info?.voiceover !== true)
      const faces = videoFaces(mine.map((p, j) => ({ seconds: each[j]?.seconds ?? 0, faces: p.info?.faces?.samples })))
      const placedBy = facesSaid({ clips: talking.length, read: talking.filter((p) => p.info?.faces?.samples?.length).length, missed: talking.map((p) => p.info?.faces?.missed).filter((x): x is string => !!x) })
      const cs = cleanSettings(c.settings)
      const mix = mixFor(cs.kit!, kitKs.get(c.id) ?? 0)
      const shaped = k.plan && faces.length ? shapeKept(k, {
        words: all.words.map((w) => ({ text: w.text, start: w.start, end: w.end })), cuts: each.slice(0, -1).reduce<number[]>((acc, x) => [...acc, (acc[acc.length - 1] ?? 0) + x.seconds], []),
        rules: ruleOf, recent, seconds: all.seconds, style: mix && mix.title !== 'none' ? mix.title : 'highlight', ctaFrom: ctaFromOf(mine, each),
        intensity: k.intensity ?? intensityOf(c.info?.intent, cs.kit?.intensity), faces, focus: faceFocus(faces), product: c.product || brandName || '',
      }) : k
      intents.set(c.id, { ...shaped, ...(placedBy ? { placedBy } : {}) })
    })
  }
  for (const c of combos) {
    const mine = (c.studio_parts || []).map((id) => parts.get(id))
    const st = comboState(mine.map(partState))
    if (st.state !== 'ready') { await set(db, c.id, { status: st.state === 'failed' ? 'failed' : 'waiting', note: st.note, info: { ...(c.info || {}), clipFailed: st.state === 'failed' } }); continue }
    const token = job(c.id)
    if (!token) { await set(db, c.id, { status: 'failed', note: 'MVP\u2019s video server is not set up for background work.' }); continue }
    const { each, all, seen, cut: cutSpans } = timeline(mine as PartRow[])
    // THE WHOLE VIDEO AGAINST THE BRAND'S RULES.
    if (rules) await db.from('review_edits').update({ trybe_check: checkCut({ words: all.words, seconds: all.seconds, campaign: rules }) }).eq('id', c.id)
    // ITS LOOK: the clips were made bare for it, so its captions, hero title
    // (the hook clip's title) and end cue (from the CTA clip) are drawn now.
    // Clips made bare whose look can no longer be drawn are still captioned.
    const cs = cleanSettings(c.settings)
    const choice = kitAllowed && cs.kind === 'trybe' && cs.kit && cs.kit.mode !== 'classic' ? cs.kit : null
    const bare = (mine as PartRow[]).every((p) => p.info?.placed?.bare === true)
    let kitK = kitKs.get(c.id) ?? Number(c.info?.kitK)
    if (choice && !Number.isInteger(kitK)) kitK = first.studio_project_id ? nextK++ : kitKOf(c.id)
    const mix = choice ? mixFor(choice, kitK) : null
    const lookWords = bare && cs.captions ? all.words.map((w) => ({ text: w.text, start: w.start, end: w.end })) : []
    const ctaFrom = ctaFromOf(mine as PartRow[], each)
    const heroText = (cleanSettings((mine[0] as PartRow).settings).title.text || cs.title.text || '').trim() || null
    // The editor's moves the member turned off are taken out before anything reads them.
    const intent = movesKept(intents.get(c.id) ?? null, { punches: pieceOn(choice, 'punches'), mono: pieceOn(choice, 'mono') })
    const looked = withIntent(mix && choice ? kitPlan({ mix, seconds: all.seconds, words: lookWords, title: heroText, hookEnd: hookEndOf(mine as PartRow[], each), ctaFrom, cueText: cueTextFor(choice, brandName), finePrint: choice.finePrint }) : null, intent)
    // ITS EVENT PACK: the one the set chose, or (Auto) the event the video talks about in its weeks, or its sale.
    let pack: PackResult | null = null
    if (looked && choice && extrasOn(choice) && packsOpen && (choice.pack ?? 'auto') !== 'off') {
      const said = all.words.map((w) => ({ text: w.text, start: w.start }))
      const facts = saleFacts({ words: said, offer, rules: rules ? { noPrices: rules.rules.noPrices, noPercentOff: rules.rules.noPercentOff, neverSay: rules.product.neverSay } : {}, today })
      const pick = packFor({ choice: choice.pack ?? 'auto', text: said.map((w) => w.text).join(' '), offerText: offer?.text ?? '', today, sale: facts })
      const faces = videoFaces((mine as PartRow[]).map((p, j) => ({ seconds: each[j]?.seconds ?? 0, faces: p.info?.faces?.samples })))
      if (pick) pack = packPlan(pick, facts, { seconds: all.seconds, hookEnd: hookEndOf(mine as PartRow[], each), ctaFrom, level: intensityOf(intent, choice.intensity), faces })
    }
    const packed = withPack(looked, pack, mix?.color)
    // ITS PRODUCT POP-OUTS (lib/product-cutout, Labs): the set's cut-out when the product is named or pointed at, and by
    // the call to action; never over the face, a title or the captions, nor while the product is already on screen.
    let plan = packed
    let cutPlaced: Placed['cutout'] = null
    if (levelOn && choice?.cutout && extrasOn(choice)) {
      const kept = (mine as PartRow[]).map((p) => p.info?.eyes?.cutout).find((x) => !!x) ?? null
      if (!packed) cutPlaced = { spots: [], missed: [], none: 'the look had nothing to draw on this video' }
      else if (!kept) cutPlaced = { spots: [], missed: [], none: 'no cut-out was kept when its clips were read (they were read before pop-outs, MVP could not look at its B-roll, or the cut ran out of time)' }
      else if (!isCutout(kept)) cutPlaced = { spots: [], missed: [], none: kept.missed }
      else {
        const titles = (Array.isArray(packed.titles) ? packed.titles as Array<Record<string, unknown>> : []).map((t) => ({ from: Number(t.from), to: Number(t.to), ...(typeof t.x === 'number' ? { x: t.x } : {}), ...(typeof t.y === 'number' ? { y: t.y } : {}) })).filter((t) => t.to > t.from)
        const capY = packed.captions && typeof packed.captions === 'object' && typeof (packed.captions as { y?: unknown }).y === 'number' ? (packed.captions as { y: number }).y : null
        const r = cutoutPlan({ seconds: all.seconds, cutout: { w: kept.w, h: kept.h }, words: all.words, product: c.product || null, hookEnd: hookEndOf(mine as PartRow[], each), ctaFrom, busy: cutSpans.busy, onCamera: cutSpans.onCamera, faces: cutSpans.faces, titles, captionsY: capY })
        if (r.spots.length) plan = { ...packed, products: r.spots.map((x) => ({ url: kept.url, x: x.x, y: x.y, w: x.w, from: x.from, to: x.to, rotate: x.rotate })) }
        cutPlaced = { spots: r.spots.map((x) => ({ from: x.from, to: x.to })), missed: r.missed }
      }
    }
    // WHERE ITS CLIPS MEET (lib/review-edit joinsOf): talking clips blend or meet as plain jump cuts, as the
    // set chose (mixed: picked at random per video); clips of B-roll under a voice always meet as clean cuts.
    const talkingJoins = !(mine as PartRow[]).some((p) => p.info?.voiceover === true)
    const joinChoice = joinsOf(cleanSettings(c.settings))
    const smooth = talkingJoins && joinsBlend(joinChoice, c.id)
    // ITS SOUND EFFECTS: where its clips meet, on its titles, zooms and call to action (lib/sfx), placed from the times above.
    const sfxLevel: SfxLevel = sfxOpen && choice?.sfx && extrasOn(choice) ? choice.sfx : 'none'
    const sfx = sfxLevel === 'none' ? [] : sfxPlan({ level: sfxLevel, seconds: all.seconds, cuts: each.slice(0, -1).reduce<number[]>((acc, x) => [...acc, (acc[acc.length - 1] ?? 0) + x.seconds], []), plan, moves: plan && intent?.kit?.moves ? intent.kit.moves : null, seed: c.id, actions: [...seen.sounds.map((h) => ({ at: h.at, name: h.action })), ...(cutPlaced?.spots ?? []).map((x) => ({ at: x.from, name: 'pop' as const }))] })
    const placed: Placed = { title: null, pictures: [], callouts: [], music: music ? ('missed' in music ? { label: music.label, missed: music.missed } : { label: music.label, asked: true }) : null, ...(plan && mix ? { kit: { mix, ...(pack ? { pack: keepPack(pack), season: !!pack.season } : {}) } } : {}), ...(sfxLevel !== 'none' ? { sfx: { level: sfxLevel, cues: sfx.map((x) => ({ name: x.name, at: x.at })) } } : {}), ...(levelOn ? { level: { labels: (mine as PartRow[]).map((p, j) => p.studio_part || `Clip ${j + 1}`) } } : {}), ...(cutPlaced ? { cutout: cutPlaced } : {}), ...(talkingJoins && mine.length > 1 ? { joins: { choice: joinChoice, blend: smooth, count: mine.length - 1 } } : {}) }
    // With the editor off (or None), an earlier make's editor plan goes, so the video's card never shows titles it does not have.
    const editorOff = !!cs.kit && !pieceOn(cs.kit, 'editor')
    // THE CAPTIONS IT IS SENT WITH, so the finished file's sound can be checked against them (checkCaptions).
    await set(db, c.id, { info: { ...(c.info || {}), placed, clipFailed: false, ...(choice ? { kitK } : {}), ...(editorOff ? { intent: undefined } : intent ? { intent } : {}), captionWords: keepCaptionWords(lookWords, { cuts: cutsOf(each.map((x) => x.seconds)), seconds: all.seconds }), captionCheck: undefined } })
    const idx = (mine as PartRow[]).map((p) => {
      if (!clipIndex.has(p.id)) { clipIndex.set(p.id, clipUrls.length); clipUrls.push(String(p.outputs!.vertical.url)) }
      return clipIndex.get(p.id)!
    })
    // What moves the picture (the grade split, the punches), drawn by the video server under the titles.
    const moves = plan && intent?.kit?.moves ? intent.kit.moves : null
    // The stills sheet: one frame 0.7 s into each title the editor placed, and just after the colour comes back.
    const qaStills = [...new Set([...(plan && intent?.kit ? stillsAt(intent.kit, all.seconds) : []), ...(pack ? pack.titles.filter((t) => t.style !== 'confetti').map((t) => Math.round(Math.min(t.to - 0.05, t.from + 0.7) * 100) / 100) : [])])].filter((t) => t >= 0 && t < all.seconds - 0.05).sort((a, b) => a - b).slice(0, 8)
    items.push({ job: token, parts: idx, ...(music && 'url' in music ? { music: { url: music.url, volume: 0.2 } } : {}), ...(smooth ? { smooth: true } : {}), ...(plan && mix ? { kit: plan, ...(mix.grade !== 'none' ? { grade: mix.grade } : {}) } : {}), ...(lookWords.length ? { words: lookWords } : {}), ...(moves ? { moves: moves as unknown as Record<string, unknown> } : {}), ...(qaStills.length ? { qaStills } : {}), ...(sfx.length && sfxLevel !== 'none' ? { sfx: { under: SFX_UNDER_VOICE[sfxLevel], cues: sfx } } : {}), ...(levelOn ? { level: true } : {}) })
    sentIds.push(c.id)
  }
  if (!items.length) return
  const sent = await videoServer<{ accepted?: boolean; items?: number; music?: boolean }>('/assemble-edit', {
    userId: first.user_id, callbackUrl: `${appUrl()}/api/review-edit/callback`, clips: clipUrls.map((url) => ({ url })), items,
  }, 60_000)
  if (!sent.ok) {
    // A server from before clip first answers 404: back in line, said.
    const back = sent.status === 404 || sent.status === 0
    // Not a try when the server was being updated: each video's count is given back.
    for (const id of sentIds) await set(db, id, back
      ? { status: 'ready_to_make', attempts: combos.find((c) => c.id === id)?.attempts || 0, note: `Waiting for MVP\u2019s video server to be updated (${sent.error}). It is tried again by itself.` }
      : { status: 'failed', note: `The video server would not put it together: ${oneStop(sent.error)}.` })
    return
  }
  for (const id of sentIds) await set(db, id, { note: `Being put together on MVP\u2019s video server, with ${items.length - 1} more of this set` })
}

/** ONE LONG TAKE (lib/studio-clips LongTake, Labs): what its edit did, on the
 *  clip's card and on the card of the video made of it; on the clip, also the
 *  punch-ins the video server did not draw. '' for any other video. */
async function longTakeNote(db: Db, row: EditRow, userId: string, drawn: unknown): Promise<string> {
  if (row.studio_role === 'clip') {
    const lt = row.info?.longTake
    return lt?.said ? `${lt.said}${holdsWords(lt.holds ?? 0, drawn)}` : ''
  }
  if (row.studio_role !== 'combo' || (row.studio_parts || []).length !== 1) return ''
  const { data } = await db.from('review_edits').select('said:info->longTake->said').eq('user_id', userId).eq('id', row.studio_parts![0]).maybeSingle()
  const said = (data as { said?: unknown } | null)?.said
  return typeof said === 'string' ? said : ''
}

/** A video the video server could not put together because one of its clips
 *  could not be used (lib/studio-clips joinClipFailure): that clip is made
 *  again by MVP and the video waits for it, or the video says which clip and
 *  what to do. False when the failure was something else. */
async function clipNotUsable(db: Db, row: EditRow, userId: string, error: string): Promise<boolean> {
  const f = joinClipFailure(error)
  const clipId = f ? (row.studio_parts || [])[f.n - 1] : null
  if (!f || !clipId) return false
  const { data: clip } = await db.from('review_edits').select('id,status,studio_part,raw_deleted_at,info').eq('id', clipId).eq('user_id', userId).maybeSingle()
  if (!clip) return false
  const c = clip as { id: string; status: string; studio_part: string | null; raw_deleted_at: string | null; info: Record<string, unknown> | null }
  const label = c.studio_part || `Clip ${f.n}`
  const step = joinClipStep(c as Parameters<typeof joinClipStep>[0])
  if (step === 'remake') await set(db, c.id, { status: 'ready_to_make', attempts: 0, note: `Being made again: the video server could not use its last file (${f.why}).`, info: { ...(c.info || {}), remadeForJoinAt: now() } })
  const waits = step === 'remake' || step === 'wait'
  await set(db, row.id, { status: waits ? 'waiting' : 'failed', attempts: 0, note: joinClipNote(label, f.why, step), info: { ...(row.info || {}), clipFailed: false } })
  return true
}

/** Of these finished-video addresses, the ones a Drop item still points at
 *  (it sends that file). When Drop cannot be read, all of them: a file is
 *  never removed on a guess. */
export async function keptForDrop(db: Db, userId: string, urls: string[]): Promise<Set<string>> {
  if (!urls.length) return new Set()
  const { data, error } = await db.from('drop_items').select('source_url').eq('user_id', userId).in('source_url', urls)
  if (error) return new Set(urls)
  return new Set(((data ?? []) as Array<{ source_url: string | null }>).map((d) => String(d.source_url || '')).filter((u) => urls.includes(u)))
}

/** What the video server reported back. */
export async function finishMaking(db: Db, id: string, userId: string, body: Record<string, unknown>): Promise<boolean> {
  const { data: row } = await db.from('review_edits').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (!row) return false
  if (body.ok !== true) {
    if (row.studio_role === 'combo' && await clipNotUsable(db, row as EditRow, userId, String(body.error || ''))) return true
    await set(db, id, { status: 'failed', note: `The video server could not make it: ${String(body.error || 'no reason given').slice(0, 300)}` })
    return true
  }
  const outputs = (body.outputs && typeof body.outputs === 'object' ? body.outputs : {}) as Record<string, { url: string; seconds: number }>
  // A video made again replaces the last one, so old copies do not pile up,
  // except a copy a Drop item still sends (keptForDrop): that file is what the
  // brand, Amazon or YouTube is sent, so it stays.
  const oldUrls = Object.values((row.outputs || {}) as Record<string, { url: string }>).map((o) => o.url).filter((u) => !!ownPath(u, userId))
  const fresh = new Set(Object.values(outputs).map((o) => ownPath(o.url, userId)))
  const staleUrls = oldUrls.filter((u) => !fresh.has(ownPath(u, userId)))
  const held = await keptForDrop(db, userId, staleUrls)
  const stale = staleUrls.filter((u) => !held.has(u)).map((u) => ownPath(u, userId)!)
  if (stale.length) await db.storage.from(EDIT_BUCKET).remove(stale)
  const secs = Number(body.seconds) || Object.values(outputs)[0]?.seconds || 0
  // A CLIP WITH LESS PICTURE THAN SOUND is stopped and said, never joined
  // into videos that cut the words (lib/studio-clips shortPicture).
  const short = row.studio_role === 'clip' ? shortPicture(row.studio_part || 'This clip', body.picture, secs) : null
  if (short) {
    await set(db, id, { status: 'failed', outputs, made_at: now(), note: short })
    await sweepCombos(db, { userId }).catch(() => 0)
    return true
  }
  const extra = [Number(body.inserts) > 0 && `${body.inserts} B-roll ${Number(body.inserts) === 1 ? 'moment' : 'moments'}`, Number(body.zooms) > 0 && `${body.zooms} slow ${Number(body.zooms) === 1 ? 'zoom' : 'zooms'}`].filter(Boolean).join(', ')
  // What the server says it did with the music and the voiceover's picture (lib/studio-render).
  const info = (row.info || {}) as NonNullable<EditRow['info']>
  const music = musicAfterFinish(info.placed?.music, body.music)
  // THE LOOK KIT as the video server says it went: drawn, or left out and why.
  const kitBack = (body.kit ?? (body.look && typeof body.look === 'object' ? (body.look as { kit?: unknown }).kit : undefined)) as KitBack | undefined
  const kitNow = info.placed?.kit ? { ...info.placed.kit, said: kitBack && typeof kitBack === 'object' ? kitBack : { missed: 'MVP’s video server did not say (it is being updated)' } } : null
  const placedNow = info.placed ? { ...info.placed, music, ...(kitNow ? { kit: kitNow } : {}), ...(info.placed.sfx ? { sfx: { ...info.placed.sfx, said: body.sfx ?? null } } : {}), ...(info.placed.level ? { level: { ...info.placed.level, said: body.level ?? null } } : {}) } : null
  // The black and white and the punches as the video server says it drew them (or did not).
  const movesBack = body.look && typeof body.look === 'object' ? (body.look as { moves?: unknown }).moves : undefined
  const lookNote = kitNow ? ` ${kitSaid(kitNow.said, kitNow.mix)}${movesSaid(info.intent?.kit?.moves ?? null, movesBack)}${packSaid(kitNow.pack, kitNow.said, { season: !!kitNow.season })}` : ''
  const madeAt = now()
  // A video put together from clips says which (lib/studio-clips).
  const from = row.studio_role === 'combo' && Number(body.assembled) > 0 ? ` Put together from ${String((row.review_src as { name?: string } | null)?.name || `${body.assembled} clips`)}.` : ''
  // WHERE THE B-ROLL WENT (lib/studio-clips brollLeftWords): a part given B-roll that shows none says why.
  const brollLeft = await brollLeftOf(db, row as EditRow, userId).catch(() => '')
  // ONE LONG TAKE (Labs): what its edit did, and the punch-ins the video server reports it drew.
  const longNote = await longTakeNote(db, { ...(row as EditRow), info }, userId, body.holds).catch(() => '')
  // WATCHED AS A VIEWER (lib/studio-learned): the QA sheet and the words.
  let viewer = ''
  const qa = (body.qa && typeof body.qa === 'object' ? body.qa : null) as { sheet?: string; lufs?: number; truePeak?: number; musicTempo?: number } | null
  if (info.joined?.k != null && qa?.sheet) {
    const scripts = ((row.words || []) as Array<{ text: string }>).map((w) => w.text).join(' ')
    const v = await watchAsViewer({ sheetUrl: qa.sheet, words: scripts, hook: info.joined.lineTimes?.find((l) => l.kind === 'hook')?.say ?? '', offer: info.joined.offer ?? '', rules: readRules((await db.from('trybe_directory_meta').select('value').eq('key', rulesKey(userId)).maybeSingle()).data?.value), who: { userId, tier: 'pro' } })
    viewer = viewerWords(v)
    info.qa = { ...(qa || {}), viewer: v }
    // FIXED AND MADE AGAIN, UP TO THREE LOOKS (Seb's method, step 8: "it took
    // three rounds of stills to get right"): what a make can fix (the offer
    // bolder, the titles lower or smaller) is fixed and the video made again,
    // while rounds are left and each round has something new to fix.
    const next = v && !v.pass ? nextFix(info.joined.fix, v.problems) : null
    if (next) {
      const again = { ...info, joined: { ...info.joined, fix: next.fix } }
      const says = { offerBig: 'the offer bolder', lower: 'the titles lower', smaller: 'the titles smaller' }
      await set(db, id, { status: 'ready_to_make', attempts: 0, outputs, made_at: madeAt, info: again, note: `Made, then watched as a viewer (look ${next.fix.rounds} of ${LOOK_ROUNDS}): ${v!.problems.join('; ')}. MVP is fixing it (${next.added.map((k) => says[k]).join(', ')}) and making it again.` })
      return true
    }
  } else if (info.joined?.k != null) viewer = ' No QA sheet came back from the video server, so MVP could not watch it as a viewer.'
  // A video put together with the editor's titles: its stills sheet, one frame 0.7 s into each (or why there is none).
  const sheetMissed = row.studio_role === 'combo' && qa && typeof (qa as { sheetMissed?: unknown }).sheetMissed === 'string' ? String((qa as { sheetMissed: string }).sheetMissed) : null
  if (row.studio_role === 'combo' && qa?.sheet) info.qa = { ...(info.qa || {}), sheet: qa.sheet }
  if (sheetMissed) viewer += ` The stills sheet could not be made (${sheetMissed}).`
  await set(db, id, {
    status: 'done', outputs, made_at: madeAt,
    note: `Made: ${clock(secs)} long${extra ? `, ${extra}` : ''}.${from}${longNote}${brollLeft}${voiceoverWords(body.voiceover)}${musicWords(music)}${sfxWords(info.placed?.sfx?.cues?.length ?? 0, body.sfx, !!info.placed?.sfx)}${levelWords(info.placed?.level?.labels, body.level)}${info.joined?.k != null ? qaWords(body.qa as RenderQa | undefined, { seconds: secs, flashCuts: Array.isArray((qa as { flashScan?: { flashes?: unknown[] } } | null)?.flashScan?.flashes) ? (qa as { flashScan: { flashes: unknown[] } }).flashScan.flashes.length : flashes(info.joined.windows ?? []), wantClean: !!info.joined.clean, gotClean: !!outputs['vertical-clean'] }).words : ''}${info.placed?.joins ? joinsWords(info.placed.joins, body.smoothed) : smoothWords(body.smoothed)}${lookNote}${cutoutWords(info.placed?.cutout, kitBack)}${stillsWords(info.joined?.stills)}${viewer}${qa?.musicTempo ? ` The music was fitted to it by tempo (x${qa.musicTempo}).` : ''}`,
    ...(placedNow || info.qa ? { info: { ...info, ...(placedNow ? { placed: placedNow } : {}) } } : {}),
  })
  // A clip made: the videos waiting for it, or put together from its last cut, go on.
  if (row.studio_role === 'clip') await releaseCombos(db, userId, id, madeAt).catch(() => { /* the queue's sweep picks them up */ })
  return true
}

/** Why B-roll it was given is not on a finished video: its own read, or each
 *  of its clips' for a video put together from them. '' when all was used. */
async function brollLeftOf(db: Db, row: EditRow, userId: string): Promise<string> {
  if (row.studio_role !== 'combo') return brollLeftWords([partBrollOf(row)])
  const ids = (row.studio_parts || []).filter(Boolean) as string[]
  if (!ids.length) return ''
  const { data } = await db.from('review_edits').select('id,studio_part,broll_src,shots,placements:plan->placements,brollCheck:info->brollCheck,voiceover:info->voiceover').eq('user_id', userId).in('id', ids)
  const rows = (data ?? []) as Array<{ id: string; studio_part: string | null; broll_src: unknown; shots: unknown; placements: unknown; brollCheck: unknown; voiceover: unknown }>
  const parts = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r)
  return brollLeftWords(parts.map((r) => partBrollOf({ studio_part: r.studio_part, broll_src: r.broll_src, shots: r.shots, plan: { placements: r.placements }, info: { brollCheck: r.brollCheck, voiceover: r.voiceover } })))
}

/** THE CAPTIONS AGAINST THE FINISHED FILE'S OWN SOUND (lib/caption-check;
 *  Seb's method, spec 3.3 and 5.5 step 7). A Video Builder video made with
 *  captions is listened to once, its own finished file, and what is heard is
 *  compared with the captions it was drawn with: a word cut off where two
 *  pieces meet, a restart kept, speech with no caption, captions early or
 *  late. What it found is kept on the video for its card. A check that could
 *  not run is kept as that, said, and tried again (three times at most),
 *  never kept as a pass. Its state, or null when there was nothing to check. */
export async function checkCaptions(db: Db, id: string, userId: string): Promise<CaptionCheck['state'] | null> {
  const { data } = await db.from('review_edits').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  const row = data as EditRow | null
  if (!row || row.status !== 'done' || row.studio_role === 'clip') return null
  const kept = readCaptionWords(row.info?.captionWords)
  const url = String(row.outputs?.vertical?.url || '')
  if (!kept || !url || !ownPath(url, userId)) return null
  const was = row.info?.captionCheck ?? null
  if (!captionCheckDue(was, url, Date.now())) return null
  const tries = (was && was.url === url && (was.state === 'missed' || was.state === 'checking') ? (was.tries ?? 1) : 0) + 1
  if (!await keepCheck(db, id, userId, url, { captionCheck: { state: 'checking', url, at: now(), tries } })) return null
  const missed = async (why: string) => { await keepCheck(db, id, userId, url, { captionCheck: { state: 'missed', missed: why, url, at: now(), tries } }); return 'missed' as const }
  if (!transcriptionConfigured()) return missed('MVP has no speech service set up')
  // Its sound alone, small, for the listen; deleted straight after.
  const audio = await videoServer<{ url: string }>('/stream-audio', { url, userId }, 240_000)
  if (!audio.ok) return missed(audio.status === 404 || audio.status === 0 ? 'MVP\u2019s video server is being updated' : `MVP\u2019s video server could not take its sound (${oneStop(audio.error)})`)
  const heardPath = ownPath(audio.data.url, userId)
  let timer: ReturnType<typeof setTimeout> | undefined
  let cues: Awaited<ReturnType<typeof transcribeToCuesStrict>>
  try {
    // The brand and the product as the hint, as the captions were written with (nameHint).
    const hint = await nameHint(db, row).catch(() => '')
    cues = await Promise.race([
      transcribeToCuesStrict(audio.data.url, { prompt: hint }),
      new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('slow')), 150_000) }),
    ])
  } catch (e) {
    return missed(e instanceof Error && e.message === 'slow' ? 'the listen took longer than two and a half minutes' : 'the listen did not finish')
  } finally {
    if (timer) clearTimeout(timer)
    if (heardPath) await db.storage.from(EDIT_BUCKET).remove([heardPath]).catch(() => null)
  }
  // What it cost (Whisper, lib/ai-usage), once per listen.
  recordUsage({ userId, tier: await tierOf(db, userId), feature: 'caption_check', model: 'fal-whisper', images: 1 })
  const r = compareCaptions(kept.words, cues.map((c) => ({ text: c.text, start: c.start, end: c.end })), { cuts: kept.cuts })
  return await keepCheck(db, id, userId, url, { captionCheck: { ...r, url, at: now(), tries } }) ? r.state : null
}

/** A check on a finished video (its captions, its pictures) kept on it, only
 *  while the file it was made on is still that video's (a video made again in
 *  the meantime gets its own), read fresh so the other check is kept too. */
async function keepCheck(db: Db, id: string, userId: string, url: string, check: { captionCheck: CaptionCheck } | { pictureCheck: PictureCheck }): Promise<boolean> {
  const { data } = await db.from('review_edits').select('status,outputs,info').eq('id', id).eq('user_id', userId).maybeSingle()
  const freshUrl = String((data?.outputs as Record<string, { url?: string }> | null)?.vertical?.url || '')
  if (!data || data.status !== 'done' || freshUrl !== url) return false
  await set(db, id, { info: { ...((data.info as Record<string, unknown> | null) || {}), ...check } })
  return true
}

/** THE BRIEF'S PICTURE RULES AGAINST THE FINISHED FILE (lib/picture-rules;
 *  Labs, lib/labs-preview picture_rules). A Video Builder video, once made, is
 *  looked at one picture a second (MVP's eyes, lib/set-eyes-ai), captions and
 *  titles on it as the brand sees it, for what its brand's brief says must be
 *  shown (and by when), must never be shown, and how long the product waits.
 *  What it found is kept on the video for its card. Nothing is blocked. A
 *  check that could not run is kept as that and tried again (three times at
 *  most), never as a pass; a brief with no rule about the picture is said as
 *  that. Its state, or null when there was nothing to do. */
export async function checkPictures(db: Db, id: string, userId: string): Promise<PictureCheck['state'] | null> {
  const { data } = await db.from('review_edits').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  const row = data as EditRow | null
  if (!row || row.status !== 'done' || row.studio_role === 'clip' || !row.studio_brand_id) return null
  const out = row.outputs?.vertical
  const url = String(out?.url || '')
  if (!url || !ownPath(url, userId)) return null
  const tier = await tierOf(db, userId)
  if (!await builderOpenFor(db, userId, 'picture_rules').catch(() => false)) return null
  const was = row.info?.pictureCheck ?? null
  if (!pictureCheckDue(was, url, Date.now())) return null
  const tries = (was && was.url === url && (was.state === 'missed' || was.state === 'checking') ? (was.tries ?? 1) : 0) + 1
  const { data: brief } = await db.from('trybe_brand_rules').select('brand_name, sheet').eq('user_id', userId).eq('brand_id', row.studio_brand_id).maybeSingle()
  const sheet = brief?.sheet ? readSheet(brief.sheet) : null
  const rules = pictureRulesOf(sheet)
  if (!rules.length) {
    const none = sheet ? 'the brief has nothing about what must or must not be on screen' : 'MVP has no brief for this brand yet'
    return await keepCheck(db, id, userId, url, { pictureCheck: { state: 'none', none, url, at: now(), tries } }) ? 'none' : null
  }
  if (!await keepCheck(db, id, userId, url, { pictureCheck: { state: 'checking', url, at: now(), tries } })) return null
  const missed = async (why: string) => { await keepCheck(db, id, userId, url, { pictureCheck: { state: 'missed', missed: why, url, at: now(), tries } }); return 'missed' as const }
  const seconds = Number(out?.seconds) || 0
  if (!(seconds > 0)) return missed('MVP does not know how long it is')
  // One picture a second of the finished file (40 spread through a longer one), as the eyes look at a clip.
  const fp = await videoServer<{ frames: { at: number; jpg: string }[] }>('/probe', { url, at: eyesTimes(seconds), width: EYES_WIDTH }, 240_000)
  if (!fp.ok || !Array.isArray(fp.data.frames) || !fp.data.frames.length) return missed(fp.ok ? 'MVP\u2019s video server took no pictures of it' : fp.status === 404 || fp.status === 0 ? 'MVP\u2019s video server is being updated' : `MVP\u2019s video server could not take pictures of it (${oneStop(fp.error)})`)
  const frames = fp.data.frames
  const raw = await lookWithEyes({ system: PICTURE_SYSTEM, ask: pictureAsk({ seconds, stills: frames.map((f) => f.at), product: row.product || sheet?.product || null, brand: brief?.brand_name ? String(brief.brand_name) : null, rules }), stills: frames, who: { userId, tier }, feature: 'studio_picture_rules' })
  if (!raw) return missed('MVP could not look at its pictures')
  const judged = judgePictureRules(rules, raw, { seconds, frames: frames.length })
  return await keepCheck(db, id, userId, url, { pictureCheck: { ...judged, url, at: now(), tries } }) ? judged.state : null
}

/** Video Builder videos made in the last six hours whose pictures are still
 *  to be checked, for members it is open to: the next `max` of them, newest
 *  first. How many were looked at. */
export async function pictureChecksDue(db: Db, max = 1): Promise<number> {
  const since = new Date(Date.now() - 6 * 3600_000).toISOString()
  const { data, error } = await db.from('review_edits').select('id,user_id,outputs,check:info->pictureCheck')
    .eq('status', 'done').gt('made_at', since).not('studio_brand_id', 'is', null).or('studio_role.is.null,studio_role.neq.clip').order('made_at', { ascending: false }).limit(40)
  if (error || !data) return 0
  const open = new Map<string, boolean>()
  let n = 0
  for (const r of data as unknown as Array<{ id: string; user_id: string; outputs: Record<string, { url?: string }> | null; check: PictureCheck | null }>) {
    if (n >= max) break
    if (!pictureCheckDue(r.check, String(r.outputs?.vertical?.url || ''), Date.now())) continue
    if (!open.has(r.user_id)) open.set(r.user_id, await builderOpenFor(db, r.user_id, 'picture_rules').catch(() => false))
    if (!open.get(r.user_id)) continue
    if (await checkPictures(db, r.id, r.user_id).catch(() => null)) n++
  }
  return n
}

/** Videos made in the last six hours whose captions are still to be checked
 *  (the check after the make fell over, or the make was picked up from the
 *  video server later): the next `max` of them, newest first. How many were checked. */
export async function captionChecksDue(db: Db, max = 1): Promise<number> {
  const since = new Date(Date.now() - 6 * 3600_000).toISOString()
  const { data, error } = await db.from('review_edits').select('id,user_id,outputs,check:info->captionCheck')
    .eq('status', 'done').gt('made_at', since).not('info->captionWords', 'is', null).order('made_at', { ascending: false }).limit(40)
  if (error || !data) return 0
  let n = 0
  for (const r of data as unknown as Array<{ id: string; user_id: string; outputs: Record<string, { url?: string }> | null; check: CaptionCheck | null }>) {
    if (n >= max) break
    if (!captionCheckDue(r.check, String(r.outputs?.vertical?.url || ''), Date.now())) continue
    await checkCaptions(db, r.id, r.user_id).catch(() => null)
    n++
  }
  return n
}

/** Delete a video's raw uploads now. */
export async function deleteRaw(db: Db, row: Pick<EditRow, 'id' | 'user_id' | 'review_src' | 'broll_src' | 'raw_deleted_at' | 'studio_brand_id'>): Promise<void> {
  if (row.raw_deleted_at) return
  // Only takes uploaded to MVP: a Drive file is the creator's, never touched.
  let paths = [...takeFiles(row.review_src), ...takeFiles(row.broll_src)].map((s) => (s?.kind === 'upload' ? ownPath(s.url, row.user_id) : null)).filter((p): p is string => !!p)
  // A STUDIO CLIP IS SHARED (lib/studio-mix): one hook is in many videos, so a
  // file still in another studio video not finished stays until that one is.
  // When MVP cannot tell, nothing is deleted now; the next pass tries again.
  if (paths.length && row.studio_brand_id) {
    const { data: others, error } = await db.from('review_edits').select('id, review_src, broll_src').eq('user_id', row.user_id).not('studio_brand_id', 'is', null).is('raw_deleted_at', null).neq('id', row.id).limit(2000)
    if (error) return
    const inUse = new Set<string>()
    for (const o of (others ?? []) as Array<Pick<EditRow, 'review_src' | 'broll_src'>>) for (const f of [...takeFiles(o.review_src), ...takeFiles(o.broll_src)]) { const p = f?.kind === 'upload' ? ownPath(f.url, row.user_id) : null; if (p) inUse.add(p) }
    paths = paths.filter((p) => !inUse.has(p))
  }
  if (paths.length) await db.storage.from(EDIT_BUCKET).remove(paths)
  await set(db, row.id, { raw_deleted_at: now() })
}

const BUSY = ['reading', 'making', 'queued', 'ready_to_make']

/** A make sent this long ago is checked against what the video server says
 *  it is working on. */
export const LOST_CHECK_MS = 4 * 60_000

export type ServerStage = 'wait' | 'download' | 'broll' | 'cut' | 'look' | 'make' | 'save'
export interface ServerJob { stage: ServerStage; pct: number | null; since: string; ahead: number }
/** A result the server kept: what it posted back, and whether MVP got it. */
export interface ServerDone { ok: boolean; error?: string; outputs?: Record<string, { url: string; seconds: number }>; seconds?: number; inserts?: number; zooms?: number; at: string; delivered: boolean; callback: string }
export interface ServerView { edits: Set<string>; others: number; progress: Record<string, ServerJob>; done: Record<string, ServerDone>; bootAt: string | null }

/** What the video server is working on (its in-memory queue), each video's
 *  step and how far along, or null when it cannot say (not answering, or a
 *  build before /jobs). */
export async function serverJobs(): Promise<ServerView | null> {
  if (!base()) return null
  try {
    const r = await fetch(`${base()}/jobs`, { headers: process.env.YOUTUBE_INGEST_SECRET ? { 'x-ingest-secret': process.env.YOUTUBE_INGEST_SECRET } : {}, signal: AbortSignal.timeout(15_000) })
    if (!r.ok) return null
    const d = await r.json() as { edits?: string[]; others?: number; progress?: Record<string, ServerJob>; done?: Record<string, ServerDone>; bootAt?: string }
    return Array.isArray(d.edits) ? {
      edits: new Set(d.edits), others: Number(d.others) || 0,
      progress: d.progress && typeof d.progress === 'object' ? d.progress : {},
      done: d.done && typeof d.done === 'object' ? d.done : {}, bootAt: d.bootAt ?? null,
    } : null
  } catch { return null }
}

/** One turn of the queue: stuck work back in line, the next video made, the
 *  next video read, old raw uploads deleted. userId: that creator's video is
 *  read first (they just added it). */
export async function moveQueue(db: Db, o: { userId?: string; readBudget?: number } = {}): Promise<{ read: number; started: number; cleaned: number; removedVideos?: number; removedClips?: number }> {
  const t = Date.now()
  // LOST IN A RESTART (Seb, 2026-10-30: half an hour "being made"). Every
  // deploy restarts the video server and empties its queue. A make it no
  // longer has is sent again now, not after MAKE_STALE_MS, and the restart
  // does not count as a try.
  const { data: making0 } = await db.from('review_edits').select('id,user_id,attempts,updated_at').eq('status', 'making').limit(20)
  // What the video server says it has, asked once for this turn (null: it could not say).
  let jobs: ServerView | null = null
  if (making0?.length) {
    jobs = await serverJobs()
    if (jobs) for (const m of making0) {
      // A result the server kept that never reached MVP: taken now.
      const done = jobs.done[`edit-${m.id}`]
      if (done && Date.parse(done.at) >= Date.parse(m.updated_at)) { await finishMaking(db, m.id, m.user_id, { ...done }); continue }
      if (jobs.edits.has(`edit-${m.id}`) || t - Date.parse(m.updated_at) < LOST_CHECK_MS) continue
      // Lost: counted as a try, so a video that keeps stopping the server
      // stops with a reason instead of going round for ever.
      if ((m.attempts || 0) >= MAX_ATTEMPTS) await set(db, m.id, { status: 'failed', note: `The video server stopped while making this video ${m.attempts} times, so MVP stopped trying. It may be too long or too big for the server; tell Seb which video it was.` })
      else await set(db, m.id, { status: 'ready_to_make', note: 'MVP\u2019s video server stopped before finishing this one, so it is being made again.' })
    }
  }
  // Stuck: a read or a make that never came back.
  const { data: stuck } = await db.from('review_edits').select('id,status,attempts,updated_at')
    .in('status', ['reading', 'making']).lt('updated_at', new Date(t - READ_STALE_MS).toISOString()).limit(20)
  for (const s of stuck || []) {
    const age = t - Date.parse(s.updated_at)
    if (s.status === 'making' && age < MAKE_STALE_MS) continue
    // Still in the video server's line (a long batch of a set's videos): not
    // stuck, and sending it again would make it twice.
    if (s.status === 'making' && jobs?.edits.has(`edit-${s.id}`)) continue
    if ((s.attempts || 0) >= MAX_ATTEMPTS) await set(db, s.id, { status: 'failed', note: s.status === 'making' ? 'The video server never finished it. Press Try again.' : 'MVP could not finish reading your takes. Press Try again.' })
    else await set(db, s.id, { status: s.status === 'making' ? 'ready_to_make' : 'queued', note: 'Trying again' })
  }

  // Videos waiting for their clips (clip first), moved on.
  await sweepCombos(db).catch(() => 0)

  // Make: one at a time on the video server.
  let started = 0
  const { count: making } = await db.from('review_edits').select('id', { count: 'exact', head: true }).eq('status', 'making')
  if ((making ?? 0) < MAKING_AT_ONCE) {
    // In turns between members (lib/review-edit-queue), not in arrival order.
    const next = await nextInLine(db, 'make')
    if (next) { await startMaking(db, next); started++ }
  }

  // Read: the next queued videos (this creator's first), up to READ_AT_ONCE
  // across everyone, side by side (Seb, 2026-11-27: "so we can render
  // faster": a Video Builder set is nine clips, and one read every two
  // minutes was most of the wait).
  let read = 0
  const budget = o.readBudget ?? 1
  const { count: reading } = await db.from('review_edits').select('id', { count: 'exact', head: true }).eq('status', 'reading')
  const room = Math.max(0, Math.min(budget, READ_AT_ONCE - (reading ?? 0)))
  const picked: EditRow[] = []
  if (room > 0 && o.userId) {
    const { data } = await db.from('review_edits').select('*').eq('status', 'queued').eq('user_id', o.userId).order('created_at', { ascending: true }).limit(1)
    if (data?.[0]) picked.push(data[0] as EditRow)
  }
  // Then in turns between members.
  if (picked.length < room) {
    for (const id of await lineOrder(db, 'read')) {
      if (picked.length >= room) break
      if (picked.some((r) => r.id === id)) continue
      const { data } = await db.from('review_edits').select('*').eq('id', id).eq('status', 'queued').maybeSingle()
      if (data) picked.push(data as EditRow)
    }
  }
  await Promise.all(picked.map(async (row) => { await readTakes(db, row); read++ }))
  // Read and nothing on the server: start it now rather than next tick.
  if (picked.length) {
    const { count: busy } = await db.from('review_edits').select('id', { count: 'exact', head: true }).eq('status', 'making')
    if ((busy ?? 0) < MAKING_AT_ONCE) {
      const next = await nextInLine(db, 'make')
      if (next) { await startMaking(db, next); started++ }
    }
  }

  // FINISHED VIDEO BUILDER VIDEOS, AT THEIR KEEP-TIME (lib/edited-videos;
  // Seb, 2026-12-02: "yes do the 14 days and 30 days if never sent").
  const swept = await sweepBuilderVideos(db, t).catch(() => ({ videos: 0, clips: 0 }))

  // Raw uploads: two days after the video was made, or three after it was
  // added when it never was, unless it is still being worked on.
  let cleaned = 0
  const { data: old } = await db.from('review_edits').select('id,user_id,status,review_src,broll_src,raw_deleted_at,made_at,created_at')
    .is('raw_deleted_at', null).lt('created_at', new Date(t - RAW_KEEP_MS).toISOString()).limit(20)
  for (const r of old || []) {
    if (BUSY.includes(r.status)) continue
    const madeAt = r.made_at ? Date.parse(r.made_at) : null
    if (madeAt ? t - madeAt < RAW_KEEP_MS : t - Date.parse(r.created_at) < RAW_KEEP_MS * 1.5) continue
    await deleteRaw(db, r as EditRow)
    cleaned++
  }
  return { read, started, cleaned, removedVideos: swept.videos, removedClips: swept.clips }
}

/** A video removed from MVP: its takes, its files (the video, its title,
 *  call-outs and thumbnail pictures), its row, and, for a video put together
 *  from clips, each clip no other video uses any more, with its files. The
 *  Remove button (app/api/review-edit) and the keep-time sweep both use it. */
/** Working files a frame thumbnail left, before 2026-11-02 (none are made now). */
const OLD_THUMB_FILES: Array<[string, string]> = [['thumb' + 'src', 'jpg'], ['thumb' + 'cut', 'png']]

export async function removeEdit(db: Db, row: EditRow): Promise<void> {
  const uid = row.user_id
  await deleteRaw(db, row)
  const files = [...Object.values(row.outputs || {}).map((o) => ownPath(o.url, uid)), `${uid}/edit-title-${row.id}.png`, ...Array.from({ length: MAX_CALLOUTS }, (_, k) => `${uid}/edit-callout-${row.id}-${k}.png`),
    // A thumbnail from a video frame, left from when that was made (until 2026-11-02): its picture and two working files.
    (row.info as { thumb?: { url?: string } } | null)?.thumb?.url ? ownPath(String((row.info as { thumb?: { url?: string } }).thumb!.url), uid) : null,
    ...OLD_THUMB_FILES.map(([n, ext]) => `${uid}/edit-${n}-${row.id}.${ext}`)].filter((p): p is string => !!p)
  if (files.length) await db.storage.from(EDIT_BUCKET).remove(files)
  await db.from('review_edits').delete().eq('id', row.id)
  // Its clips, once no other video uses them: their files too.
  if (row.studio_role === 'combo' && row.studio_parts?.length) {
    for (const clipId of row.studio_parts) {
      const { count } = await db.from('review_edits').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('studio_role', 'combo').contains('studio_parts', [clipId])
      if (count !== 0) continue
      const { data: c } = await db.from('review_edits').select('*').eq('id', clipId).eq('user_id', uid).eq('studio_role', 'clip').maybeSingle()
      if (!c || c.status === 'making') continue
      await deleteRaw(db, c as EditRow)
      const cf = [...Object.values(((c as EditRow).outputs) || {}).map((o) => ownPath(o.url, uid)), `${uid}/edit-title-${c.id}.png`].filter((x): x is string => !!x)
      if (cf.length) await db.storage.from(EDIT_BUCKET).remove(cf)
      await db.from('review_edits').delete().eq('id', c.id)
    }
  }
}

/** FINISHED VIDEO BUILDER VIDEOS AT THEIR KEEP-TIME (lib/edited-videos): 14
 *  days after sent to the brand, 30 after made when never sent, removed as
 *  Remove does it (removeEdit); then clips no video ever used, 30 days after
 *  they were made. A few each run; nothing before SWEEP_FROM, nothing being
 *  worked on or sent. What it removed is counted in the cron's answer. */
export async function sweepBuilderVideos(db: Db, t: number, max = 10): Promise<{ videos: number; clips: number }> {
  if (t < Date.parse(SWEEP_FROM)) return { videos: 0, clips: 0 }
  let videos = 0, clips = 0
  // Anything due is at least 14 days old (sent can only come after made).
  const { data } = await db.from('review_edits').select('*').not('studio_brand_id', 'is', null).or('studio_role.is.null,studio_role.neq.clip')
    .lt('created_at', new Date(t - KEEP_SENT_DAYS * 86_400_000).toISOString()).order('created_at', { ascending: true }).limit(200)
  const rows = (data ?? []) as EditRow[]
  const due = dueToGo(rows.map((r) => ({ row: r, status: r.status, madeAt: r.made_at, createdAt: r.created_at, send: (r.studio_send ?? null) as SendLike | null })), t)
  for (const d of due.slice(0, max)) { await removeEdit(db, d.row); videos++ }
  // Clips never put into a video, once their keep-time is up.
  const { data: old } = await db.from('review_edits').select('*').eq('studio_role', 'clip')
    .lt('created_at', new Date(t - KEEP_CLIP_DAYS * 86_400_000).toISOString()).order('created_at', { ascending: true }).limit(50)
  for (const c of (old ?? []) as EditRow[]) {
    if (clips >= max) break
    if (BUSY.includes(c.status) || t - Date.parse(c.made_at || c.created_at) < KEEP_CLIP_DAYS * 86_400_000) continue
    const { count } = await db.from('review_edits').select('id', { count: 'exact', head: true }).eq('user_id', c.user_id).eq('studio_role', 'combo').contains('studio_parts', [c.id])
    if (count !== 0) continue
    await removeEdit(db, c)
    clips++
  }
  return { videos, clips }
}
