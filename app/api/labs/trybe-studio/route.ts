// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE EDIT STUDIO'S BRAND RULES (lib/studio-rules, migration 476). One sheet
// per creator and brand, read from every source MVP has for it.
//
//   GET  ?brand=<id>                    the sources, the sheet and its questions
//   POST { action: 'source' }           brandId, brandName, kind 'trybe_brief' | 'link' | 'text',
//                                       text?, url?, briefUrl? (with trybe_brief: its link, read too)
//   POST { action: 'chat' }             brandId: what the brand sent in chat (Messages), as a source
//   POST { action: 'remember' }         brandId, brief?, briefUrl?, chat?: Save brand info to memory
//   POST { action: 'file_url' }         bytes, name: a signed upload for a PDF or picture
//   POST { action: 'file' }             brandId, path, name, type: read the uploaded file, then delete it
//   POST { action: 'remove' }           brandId, id
//   POST { action: 'build' }            brandId: Claude writes the sheet from the sources
//   POST { action: 'save' }             brandId, sheet: the creator's edits
//   POST { action: 'answer' }           brandId, idx, answer
//
// For Pro, the team and TRYBE MVP Plus (lib/trybe-plan videoBuilderOpen).

import { NextResponse, after } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTemplates, templatesBlock, type TemplatesRead } from '@/lib/trybe-templates'
import { canUsePreview } from '@/lib/labs-preview'
import { trybePlanFor } from '@/lib/trybe-plan-server'
import { spendGate } from '@/lib/ai-spend'
import { cleanLines, chatText, chatLinks } from '@/lib/studio-chat'
import { splitVoice, splitWords, needsMeaning, pickSplit, phoneTakes, noVoiceHeard, type CutJob, type SplitHow, CUT_STALE_MS, LISTEN_STALE_MS } from '@/lib/voice-split'
import { wordsWithin } from '@/lib/heard-words'
import { splitByMeaning } from '@/lib/voice-split-meaning'
import { makeRenderJob } from '@/lib/render-job'
import { videoServer, ownPath } from '@/lib/review-edit-server'
import { brandsForPhone, recordedParts, recordedName } from '@/lib/phone-studio'
import { transcribeToCues, transcriptionConfigured } from '@/lib/shorts-transcribe'
import { cleanWords, tidyWordTimes } from '@/lib/review-edit'
import type { ModularScripts } from '@/lib/studio-scripts'
import { createAnthropicClient } from '@/lib/anthropic'
import { recordUsage, usageFromAnthropic } from '@/lib/ai-usage'
import { docsForScripts, type LinksDigest } from '@/lib/trybe-message-links'
import { SHEET_SYSTEM, hashText, safeJson, readQuestions, readSheet, sheetFromReply, sheetInput, upsertSource, SOURCE_TEXT_MAX, type OldSource, type RuleQuestion, type RuleSource, type SourceKind } from '@/lib/studio-rules'
import { readFileBytes, readLinkText, READ_MAX_BYTES } from '@/lib/studio-read'
import { scriptsSystem, scriptsInput, parseScripts, checkScripts, readScripts, MAX_PARTS, type VideoType, freshBlock, applyScriptEdits, ideasToScripts, type WriterVideo, SCRIPTS_TOOL, scriptsReplyText } from '@/lib/studio-scripts'
import { directionParts, directionText, directionFrom, knowsProduct, factsAsk } from '@/lib/brand-direction'
import { currentEdits, type ProjectLite } from '@/lib/current-edits'
import { cleanSettings } from '@/lib/review-edit'
import { readBrandSheet, checkPairs } from '@/lib/shoot-sheet-ai'
import { proposeMixes, defaultCount, readKeptCheck, planWords, sheetWords } from '@/lib/shoot-sheet'
import { findLineTakes, edgeAsk, withEdges, readTable, tableWords, relistenAsk, withRelisten, type LineTable } from '@/lib/voice-lines'
import { catalogAsk, readCatalogReply, readCatalog, checkWords, ROLE_WORDS, type CatalogClip } from '@/lib/shot-catalog'
import { lookAtClip, checkCatalog } from '@/lib/shot-catalog-ai'
import { readRules, addRule, rulesText, rulesKey } from '@/lib/studio-learned'
import { BANNED_RULE } from '@/lib/scrub'
import { videoBuilderOpen, videoBuilderHad } from '@/lib/trybe-plan'
import { videoEditingOpen, videoEditingOffBody } from '@/lib/video-editing'

export const maxDuration = 300

/** The app's own address, for the video server's answer (as lib/review-edit-server). */
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://www.mvpaffiliate.io').replace(/\/+$/, '')
const BUCKET = 'instagram-videos'
const SHEET_MODEL = 'claude-sonnet-5'
const SCRIPT_MODEL = 'claude-sonnet-5'
const PROJECT_SQL = 'The Video Builder needs migration 477 in Supabase first.'
const projectMissing = (m?: string) => /studio_projects|studio_project_id/.test(m || '') && /does not exist|schema cache|could not find/i.test(m || '')
const PROJECT_COLS = 'id, brand_id, brand_name, product, video_type, scripts, script_check, options, updated_at'
interface ProjectRow { id: string; brand_id: string; brand_name: string | null; product: string; video_type: string; scripts: unknown; script_check: unknown; options: unknown; updated_at: string }
const projectOut = (r: ProjectRow | null) => (r ? { id: r.id, brandId: r.brand_id, product: r.product, videoType: r.video_type === 'voiceover' ? 'voiceover' : 'talking', scripts: readScripts(r.scripts), check: r.script_check ?? null, options: r.options ?? null, updatedAt: r.updated_at } : null)
const NEEDS_SQL = 'The Video Builder needs migration 476 in Supabase first.'
const missing = (m?: string) => /trybe_brand_rules|studio_brand_id|studio_send/.test(m || '') && /does not exist|schema cache|could not find/i.test(m || '')
const BRAND_ID = /^[A-Za-z0-9_-]{4,80}$/

// trybe_brand_rules is newer than the generated database types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any
interface RulesRow { brand_id: string; brand_name: string | null; sources: RuleSource[]; history: OldSource[]; sheet: unknown; questions: RuleQuestion[]; built_at: string | null; edited_at: string | null }

// BRAND INFO IN MEMORY IS NOT VIDEO EDITING (Seb, 2026-12-16: "this is no
// longer needed?" over "Nothing more was saved: Video editing is switched
// off"). The brand's brief, its chat and its documents, kept here, are what
// the brand scripts follow when the page cannot read the brief live (the
// phone, no SCOUT), so saving and reading them stays open on the plans that
// had it, Pro and TRYBE MVP Plus, while the editing actions stay off.
const BRAND_INFO_ACTIONS = new Set(['phone_brands', 'file_url', 'source', 'chat', 'remember', 'adopt', 'file', 'remove', 'build', 'save', 'answer'])

async function gate(opts: { editing: boolean } = { editing: true }) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Sign in again.' }, { status: 401 }) }
  const { data: intg } = await (supabase as Db).from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  const plan = await trybePlanFor(supabase, user.id)
  if (!opts.editing) {
    if (!videoBuilderHad(intg?.tier, plan)) return { error: NextResponse.json({ error: 'Brand info in memory comes with MVP Pro and TRYBE MVP Plus.' }, { status: 403 }) }
    return { userId: user.id as string, tier: (intg?.tier as string) || null }
  }
  // Video editing switched off (lib/video-editing): the Video Builder is the team's only, said as that, never as a plan to buy.
  if (!videoEditingOpen(intg?.tier)) return { error: NextResponse.json(videoEditingOffBody(), { status: 403 }) }
  // TRYBE MVP Plus includes the Video Builder (lib/trybe-plan).
  if (!videoBuilderOpen(intg?.tier, plan)) return { error: NextResponse.json({ error: 'The Video Builder comes with MVP Pro and TRYBE MVP Plus.' }, { status: 403 }) }
  return { userId: user.id as string, tier: (intg?.tier as string) || null }
}

async function readRow(db: Db, userId: string, brandId: string): Promise<{ row: RulesRow | null; error: string | null }> {
  const { data, error } = await db.from('trybe_brand_rules').select('brand_id, brand_name, sources, history, sheet, questions, built_at, edited_at').eq('user_id', userId).eq('brand_id', brandId).maybeSingle()
  if (error) return { row: null, error: missing(error.message) ? NEEDS_SQL : error.message }
  return { row: (data as RulesRow | null) ?? null, error: null }
}

/** What the page shows: the sources without their whole text. */
function out(row: RulesRow | null) {
  return {
    // What a script written now would follow (lib/brand-direction), said before writing.
    follows: directionFrom(directionParts(row?.sources ?? [])),
    sources: (row?.sources ?? []).map((s) => ({ id: s.id, kind: s.kind, label: s.label, url: s.url ?? null, readAt: s.readAt, changedAt: s.changedAt ?? s.readAt, error: s.error ?? null, hash: s.hash, words: s.text ? s.text.split(/\s+/).length : 0, preview: s.text.slice(0, 280) })),
    history: (row?.history ?? []).map((h) => ({ id: h.id, label: h.label, readAt: h.readAt, replacedAt: h.replacedAt })),
    sheet: row?.sheet ? readSheet(row.sheet) : null,
    questions: readQuestions(row?.questions ?? []),
    builtAt: row?.built_at ?? null, editedAt: row?.edited_at ?? null,
    brandName: row?.brand_name ?? null,
  }
}

export async function GET(req: Request) {
  // Reads a brand's kept info, never an edit.
  const g = await gate({ editing: false })
  if ('error' in g) return g.error
  const brandId = new URL(req.url).searchParams.get('brand') || ''
  if (!BRAND_ID.test(brandId)) return NextResponse.json({ error: 'Which brand?' }, { status: 400 })
  const { row, error } = await readRow(createAdminClient() as Db, g.userId, brandId)
  if (error) return NextResponse.json({ error, needsSql: error === NEEDS_SQL }, { status: error === NEEDS_SQL ? 503 : 500 })
  return NextResponse.json(out(row))
}

// ONE RECORDING, EVERY PART (lib/voice-split; Seb, 2026-11-28: "could I
// send everything at once in one file where I just say all the hooks, all
// the bodies, and all the CTAs, and let MVP do the rest?"). The recording,
// uploaded by the creator, is written down word by word, each part of the
// set's scripts is found in it (or each part's name said aloud), and the
// video server cuts each into its own file for the mixer's columns. The one
// recording is deleted once cut; what was not heard is named. Answered as
// { status, body }: straight to the page, or kept for it (background).
interface SplitOut { status: number; body: { error?: string; noVoice?: boolean; split?: unknown; job?: string; words?: string; how?: SplitHow; missing?: string[]; parts?: CutJob['parts'] } }
async function splitWork(action: string, body: Record<string, unknown>, g: { userId: string; tier: string | null }, db: Db, project: ProjectRow, now: string, jobId?: string): Promise<SplitOut> {
  const url = typeof body.url === 'string' ? body.url : ''
  // FROM A PHONE (Seb, 2026-12-01): the parts are kept for the computer's
  // mixer, named by the recording's file, and offered there until used.
  const fromPhone = body.from === 'phone'
  const takeName = typeof body.name === 'string' ? body.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120) : ''
  const own = ownPath(url, g.userId)
  if (!own || !/\/source-edit-/.test(own)) return { status: 400, body: { error: 'That recording is not one of your uploads. Add it again.' } }
  if (!transcriptionConfigured()) return { status: 503, body: { error: 'MVP cannot write down what you say right now (no speech service set up).' } }
  const audio = await videoServer<{ url: string; durationSeconds?: number }>('/stream-audio', { url, userId: g.userId }, 295_000)
  if (!audio.ok) return { status: 502, body: { error: audio.status === 404 ? 'MVP\u2019s video server is being updated. Try again in a few minutes.' : `MVP could not hear the recording: ${audio.error}.` } }
  // The brand and the product as the hint, so the captions spell their names right.
  const cues = await transcribeToCues(audio.data.url, { prompt: `${project.brand_name || ''} ${project.product}`.trim() })
  recordUsage({ userId: g.userId, tier: g.tier, feature: 'studio_voice_split', model: 'fal-whisper', images: 1 })
  const heardPath = ownPath(audio.data.url, g.userId)
  if (heardPath) await db.storage.from(BUCKET).remove([heardPath]).catch(() => null)
  const words = tidyWordTimes(cleanWords(cues.map((c) => ({ start: c.start, end: c.end, text: c.text }))))
  // NO VOICE IN IT: B-roll added as a recording (lib/voice-split noVoiceHeard). The upload is not needed; the
  // Video Builder puts the file in the B-roll column itself (noVoice), the phone says where to add it.
  if (noVoiceHeard(words, Number(audio.data.durationSeconds) || 0)) {
    await db.storage.from(BUCKET).remove([own]).catch(() => null)
    return { status: 422, body: { error: 'MVP heard no voice in it, so it looks like B-roll. Add it as B-roll instead.', noVoice: true } }
  }
  const duration = Number(audio.data.durationSeconds) || words[words.length - 1].end + 1
  // The scripts and part names first; when they do not explain the
  // recording, it is read by what is said (Seb, 2026-11-28: "MVP shouldn't
  // rely solely on the script"), and by its shape when that cannot run.
  const first = splitVoice(words, project.scripts as ModularScripts | null, duration)
  const meaning = needsMeaning(first, words) ? await splitByMeaning({ words, scripts: project.scripts as ModularScripts | null, product: project.product, duration, who: { userId: g.userId, tier: g.tier } }) : null
  // When the AI editor could not read it, the fallback says so and why (lib/voice-split splitWords).
  const split = pickSplit(first, meaning?.result ?? null, words, duration, meaning && !meaning.result ? meaning.why : undefined)
  if (!split.found.length) return { status: 422, body: { error: splitWords(split), split } }
  const cuts = split.found.map((f) => ({ id: f.label, start: f.start, end: f.end }))

  // A TALKING TAKE (Seb, 2026-11-28: "one long video of me just talking ...
  // and have it properly cut"): minutes of video to cut, so the video server
  // cuts it in the background and posts each part back (cut-callback); the
  // Video Builder asks how it is going (split_status).
  if (action === 'split_video') {
    const cutId = jobId || crypto.randomUUID()
    const job = makeRenderJob({ shortId: `cut-${cutId}`, userId: g.userId, reservationId: null })
    if (!job) return { status: 503, body: { error: 'MVP\u2019s video server is not set up for background work.' } }
    // Each part's own words ride with it, so its clip is never written down again (lib/heard-words).
    const parts = split.found.map((f) => ({ label: f.label, kind: f.kind, heard: f.heard, start: f.start, end: f.end, words: wordsWithin(words, f.start, f.end) }))
    const state: CutJob = { userId: g.userId, projectId: project.id, state: 'cutting', at: now, own, parts, missing: split.missing, words: splitWords(split), how: split.how, heardWords: words.length, ...(split.editorMissed ? { editorMissed: split.editorMissed } : {}), ...(fromPhone ? { phone: true, ...(takeName ? { name: takeName } : {}) } : {}) }
    const kept = await db.from('trybe_directory_meta').upsert({ key: `studiocut:${cutId}`, value: state, updated_at: now })
    if (kept.error) return { status: 500, body: { error: `MVP found the parts but could not keep track of the cut: ${kept.error.message}` } }
    const sent = await videoServer<{ accepted?: boolean }>('/cut-video', { url, userId: g.userId, job, callbackUrl: `${appUrl()}/api/labs/trybe-studio/cut-callback`, cuts }, 60_000)
    if (!sent.ok) {
      await db.from('trybe_directory_meta').upsert({ key: `studiocut:${cutId}`, value: { ...state, state: 'failed', error: sent.error }, updated_at: now })
      return { status: 502, body: { error: sent.status === 404 ? 'MVP found the parts, but its video server is being updated and cannot cut them yet. Try again in a few minutes.' : `MVP found the parts but the video server would not cut them: ${sent.error}.` } }
    }
    return { status: 200, body: { job: cutId, words: splitWords(split), how: split.how, missing: split.missing, parts: parts.map((p) => ({ ...p, words: undefined })) } }
  }

  const cut = await videoServer<{ cuts: Array<{ id: string; url: string; seconds: number; bytes: number }> }>('/cut-audio', { url, userId: g.userId, cuts }, 180_000)
  if (!cut.ok) return { status: 502, body: { error: cut.status === 404 ? 'MVP found the parts, but its video server is being updated and cannot cut them yet. Try again in a few minutes.' : `MVP found the parts but could not cut them: ${cut.error}.` } }
  // The one recording is not needed once cut.
  await db.storage.from(BUCKET).remove([own]).catch(() => null)
  const byId = new Map(cut.data.cuts.map((c) => [c.id, c]))
  if (fromPhone) {
    // Kept for the computer, the same way a talking take's cut is kept.
    const takeId = crypto.randomUUID()
    const kept: CutJob = {
      userId: g.userId, projectId: project.id, state: 'done', at: now, own: '', missing: split.missing, words: splitWords(split), phone: true, ...(takeName ? { name: takeName } : {}),
      parts: split.found.map((f) => { const c = byId.get(f.label); return { label: f.label, kind: f.kind, heard: f.heard, start: f.start, end: f.end, words: wordsWithin(words, f.start, f.end), ...(c ? { url: c.url, seconds: c.seconds, bytes: c.bytes } : {}) } }),
    }
    const keep = await db.from('trybe_directory_meta').upsert({ key: `studiocut:${takeId}`, value: kept, updated_at: now })
    if (keep.error) return { status: 500, body: { error: `MVP cut your recording but could not keep the parts for your computer: ${keep.error.message}. Send it again.` } }
  }
  return { status: 200, body: {
    words: splitWords(split), how: split.how, missing: split.missing,
    parts: split.found.map((f) => ({ label: f.label, kind: f.kind, heard: f.heard, start: f.start, end: f.end, words: wordsWithin(words, f.start, f.end), ...(byId.get(f.label) ? { url: byId.get(f.label)!.url, seconds: byId.get(f.label)!.seconds, bytes: byId.get(f.label)!.bytes } : {}) })).filter((p) => 'url' in p),
  } }
}

// THE VIDEO BUILDER'S PROJECTS (migration 477): one per creator, brand and
// product, holding the video type, the modular scripts and the options.
async function projectAction(action: string, body: Record<string, unknown>, g: { userId: string; tier: string | null }, db: Db): Promise<NextResponse> {
  const now = new Date().toISOString()
  if (action === 'project') {
    const brandId = typeof body.brandId === 'string' ? body.brandId : ''
    const product = typeof body.product === 'string' ? body.product.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
    if (!BRAND_ID.test(brandId) || !product) return NextResponse.json({ error: 'Pick the brand and the product first.' }, { status: 400 })
    const brandName = typeof body.brandName === 'string' ? body.brandName.trim().slice(0, 120) : null
    const { data: had, error: readErr } = await db.from('studio_projects').select(PROJECT_COLS).eq('user_id', g.userId).eq('brand_id', brandId).eq('product', product).maybeSingle()
    if (readErr) return NextResponse.json({ error: projectMissing(readErr.message) ? PROJECT_SQL : readErr.message, needsSql: projectMissing(readErr.message) }, { status: projectMissing(readErr.message) ? 503 : 500 })
    if (had) return NextResponse.json({ project: projectOut(had as ProjectRow) })
    const { data, error } = await db.from('studio_projects').insert({ user_id: g.userId, brand_id: brandId, brand_name: brandName, product }).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: projectMissing(error.message) ? PROJECT_SQL : error.message }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow) })
  }
  const id = typeof body.projectId === 'string' && /^[0-9a-f-]{36}$/i.test(body.projectId) ? body.projectId : ''
  if (!id) return NextResponse.json({ error: 'Which video set?' }, { status: 400 })
  const { data: pr, error: prErr } = await db.from('studio_projects').select(PROJECT_COLS).eq('id', id).eq('user_id', g.userId).maybeSingle()
  if (prErr) return NextResponse.json({ error: projectMissing(prErr.message) ? PROJECT_SQL : prErr.message }, { status: 500 })
  if (!pr) return NextResponse.json({ error: 'That video set is not yours or is gone.' }, { status: 404 })
  const project = pr as ProjectRow

  if (action === 'split_voice' || action === 'split_video') {
    // IN THE BACKGROUND (Seb, 2026-12-10: "when I say send to MVP, no answer comes back from MVP"): the
    // computer's mixer is answered at once with a job, the listening and cutting run after the answer
    // (next/server after), and the page asks how it is going (split_status). No request is held open for
    // minutes, so a connection cut on the way loses nothing: the next question finds the parts.
    if (body.background === true && body.from !== 'phone') {
      const own = ownPath(typeof body.url === 'string' ? body.url : '', g.userId)
      if (!own || !/\/source-edit-/.test(own)) return NextResponse.json({ error: 'That recording is not one of your uploads. Add it again.' }, { status: 400 })
      if (!transcriptionConfigured()) return NextResponse.json({ error: 'MVP cannot write down what you say right now (no speech service set up).' }, { status: 503 })
      const jobId = crypto.randomUUID()
      const start: CutJob = { userId: g.userId, projectId: project.id, state: 'cutting', at: now, own, parts: [], missing: [], words: '', listening: true }
      const kept = await db.from('trybe_directory_meta').upsert({ key: `studiocut:${jobId}`, value: start, updated_at: now })
      if (kept.error) return NextResponse.json({ error: `MVP could not keep track of the recording: ${kept.error.message}. Add it again.` }, { status: 500 })
      after(async () => {
        const out: SplitOut = await splitWork(action, body, g, db, project, now, jobId).catch((e) => ({ status: 500, body: { error: e instanceof Error && e.message ? e.message : 'MVP stopped before it finished' } }))
        // A talking take handed to the video server: its cut is kept under this job, and cut-callback finishes it.
        if (out.status === 200 && out.body.job) return
        const at = new Date().toISOString()
        const value: CutJob = out.status === 200 && Array.isArray(out.body.parts)
          ? { ...start, state: 'done', listening: false, at, parts: out.body.parts, missing: out.body.missing ?? [], words: out.body.words ?? '', ...(out.body.how ? { how: out.body.how } : {}) }
          : { ...start, state: 'failed', at, error: out.body.error || 'MVP stopped before it finished', ...(out.body.noVoice ? { noVoice: true } : {}) }
        // Not kept: split_status says it stopped once LISTEN_STALE_MS has passed.
        try { await db.from('trybe_directory_meta').upsert({ key: `studiocut:${jobId}`, value, updated_at: at }) } catch { /* said by split_status */ }
      })
      return NextResponse.json({ job: jobId, listening: true })
    }
    const out = await splitWork(action, body, g, db, project, now)
    return NextResponse.json(out.body, { status: out.status })
  }

  // HOW THE CREATOR FILMED (Seb, 2026-12-01: "just upload their takes"):
  // set from the product step when they bring their own takes, with no
  // MVP scripts, so the Make step takes talking takes or voice recordings.
  if (action === 'video_type') {
    const type: VideoType = body.videoType === 'voiceover' ? 'voiceover' : 'talking'
    const { data, error } = await db.from('studio_projects').update({ video_type: type, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow) })
  }

  // A PHONE'S RECORDINGS, WAITING FOR THE COMPUTER (lib/voice-split
  // phoneTakes): each recording sent from the phone for this set, cut on MVP's
  // server, its parts kept 7 days until the mixer puts them in its columns.
  if (action === 'takes') {
    const { data, error } = await db.from('trybe_directory_meta').select('key, value').like('key', 'studiocut:%')
      .eq('value->>projectId', project.id).eq('value->>userId', g.userId).eq('value->>phone', 'true').order('updated_at', { ascending: false }).limit(20)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const jobs = ((data || []) as Array<{ key: string; value: CutJob }>).map((r) => ({ id: r.key.slice('studiocut:'.length), job: r.value }))
    return NextResponse.json({ takes: phoneTakes(jobs).map(({ id, job }) => ({
      id, at: job.at, name: job.name || 'A recording from your phone', words: job.words, missing: job.missing,
      state: job.state === 'cutting' && Date.now() - Date.parse(job.at) > CUT_STALE_MS ? 'failed' : job.state,
      ...(job.recorded ? { recorded: true } : {}),
      parts: job.parts.map((p) => ({ label: p.label, kind: p.kind, url: p.url, seconds: p.seconds, bytes: p.bytes, words: p.words })),
    })) })
  }
  // B-ROLL FILMED ON THE PHONE (Seb, 2026-12-02: "what about if they wanted
  // to shoot broll with their phone and record right away to the project on
  // mvp?"): each clip, already uploaded to the creator's folder, kept for this
  // set as a phone take of B-roll, offered on the computer until used, like a
  // recording sent from the phone. Vertical only, as every Video Builder clip.
  // PARTS RECORDED ONE BY ONE WITH THE TELEPROMPTER (lib/phone-studio; Seb,
  // 2026-12-02: "they can record their vocals one by one or in one go"):
  // each take is already its part, so nothing is cut; kept for this set and
  // offered on the computer like a recording sent from the phone.
  if (action === 'phone_parts') {
    const read = recordedParts(body.parts, (url) => { const own = ownPath(url, g.userId); return !!own && /\/source-edit-/.test(own) })
    if ('error' in read) return NextResponse.json({ error: read.error }, { status: 400 })
    const jobId = crypto.randomUUID()
    const kept: CutJob = {
      userId: g.userId, projectId: project.id, state: 'done', at: now, own: '', missing: [], words: '', phone: true, recorded: true,
      name: recordedName(read.parts),
      parts: read.parts.map((p) => ({ label: p.label, kind: p.kind, heard: '', start: 0, end: p.seconds ?? 0, url: p.url, ...(p.seconds != null ? { seconds: p.seconds } : {}), bytes: p.bytes })),
    }
    const keep = await db.from('trybe_directory_meta').upsert({ key: `studiocut:${jobId}`, value: kept, updated_at: now })
    if (keep.error) return NextResponse.json({ error: `Your parts were uploaded but could not be kept for your computer: ${keep.error.message}. Send them again.` }, { status: 500 })
    return NextResponse.json({ ok: true, take: jobId, parts: read.parts.map((p) => p.label) })
  }
  if (action === 'phone_broll') {
    const raw = (Array.isArray(body.clips) ? body.clips : []).slice(0, 20) as Array<Record<string, unknown>>
    const clips: Array<{ url: string; name: string; seconds: number | null; bytes: number }> = []
    for (const c of raw) {
      const url = typeof c.url === 'string' ? c.url : ''
      const own = ownPath(url, g.userId)
      if (!own || !/\/source-edit-/.test(own)) return NextResponse.json({ error: 'A clip is not one of your uploads. Film it again.' }, { status: 400 })
      const w = Number(c.width), h = Number(c.height)
      if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w > h) return NextResponse.json({ error: 'A clip was filmed sideways. The Video Builder takes vertical 9:16 video only: hold the phone upright and film it again.' }, { status: 400 })
      const secs = Number(c.seconds)
      clips.push({ url, name: typeof c.name === 'string' ? c.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120) : 'B-roll', seconds: Number.isFinite(secs) && secs > 0 ? Math.round(secs * 10) / 10 : null, bytes: Math.max(0, Number(c.bytes) || 0) })
    }
    if (!clips.length) return NextResponse.json({ error: 'No clip to keep.' }, { status: 400 })
    const jobId = crypto.randomUUID()
    const kept: CutJob = {
      userId: g.userId, projectId: project.id, state: 'done', at: now, own: '', missing: [], words: '', phone: true,
      name: clips.length === 1 ? `B-roll: ${clips[0].name}` : `${clips.length} B-roll clips`,
      parts: clips.map((c, i) => ({ label: `R${i + 1}`, kind: 'broll' as const, heard: '', start: 0, end: c.seconds ?? 0, url: c.url, ...(c.seconds != null ? { seconds: c.seconds } : {}), bytes: c.bytes })),
    }
    const keep = await db.from('trybe_directory_meta').upsert({ key: `studiocut:${jobId}`, value: kept, updated_at: now })
    if (keep.error) return NextResponse.json({ error: `Your B-roll was uploaded but could not be kept for your computer: ${keep.error.message}. Send it again.` }, { status: 500 })
    return NextResponse.json({ ok: true, take: jobId, clips: clips.length })
  }
  if (action === 'take_used') {
    const jobId = typeof body.take === 'string' && /^[0-9a-f-]{36}$/i.test(body.take) ? body.take : ''
    if (!jobId) return NextResponse.json({ error: 'Which recording?' }, { status: 400 })
    const { data: hit } = await db.from('trybe_directory_meta').select('value').eq('key', `studiocut:${jobId}`).maybeSingle()
    const was = (hit?.value ?? null) as CutJob | null
    if (!was || was.userId !== g.userId || was.projectId !== project.id) return NextResponse.json({ error: 'That recording is not yours or is gone.' }, { status: 404 })
    const { error } = await db.from('trybe_directory_meta').upsert({ key: `studiocut:${jobId}`, value: { ...was, used: true }, updated_at: now })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  // HOW THE CUT IS GOING (split_video): cutting, done with each part's file,
  // or failed with why. One the video server never answered says so.
  if (action === 'split_status') {
    const jobId = typeof body.job === 'string' && /^[0-9a-f-]{36}$/i.test(body.job) ? body.job : ''
    if (!jobId) return NextResponse.json({ error: 'Which cut?' }, { status: 400 })
    const { data: hit } = await db.from('trybe_directory_meta').select('value').eq('key', `studiocut:${jobId}`).maybeSingle()
    const st = (hit?.value ?? null) as CutJob | null
    if (!st || st.userId !== g.userId) return NextResponse.json({ error: 'That cut is not yours or is gone.' }, { status: 404 })
    if (st.state === 'cutting' && st.listening && Date.now() - Date.parse(st.at) > LISTEN_STALE_MS) return NextResponse.json({ ...st, own: undefined, userId: undefined, state: 'failed', error: 'MVP stopped before it finished listening to it (it ran out of time). Add it again.' })
    if (st.state === 'cutting' && Date.now() - Date.parse(st.at) > CUT_STALE_MS) return NextResponse.json({ ...st, own: undefined, userId: undefined, state: 'failed', error: 'MVP\u2019s video server stopped before it finished cutting (it may have restarted). Add the video again.' })
    return NextResponse.json({ ...st, own: undefined, userId: undefined })
  }

  if (action === 'options') {
    const o = (body.options && typeof body.options === 'object' ? body.options : {}) as Record<string, unknown>
    const music = o.music && typeof o.music === 'object' ? o.music as Record<string, unknown> : null
    const options = {
      // The set's sheet and video plan (lib/shoot-sheet) are kept when the options change.
      ...((project.options && typeof project.options === 'object' ? project.options : {}) as Record<string, unknown>),
      settings: cleanSettings({ ...((o.settings as object) || {}), kind: 'trybe' }),
      music: music && typeof music.bedId === 'string' && /^[0-9a-f-]{36}$/i.test(music.bedId) ? { bedId: music.bedId, label: typeof music.label === 'string' ? music.label.slice(0, 120) : '' } : null,
    }
    const type: VideoType = body.videoType === 'voiceover' ? 'voiceover' : 'talking'
    const { data, error } = await db.from('studio_projects').update({ options, video_type: type, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow) })
  }

  // THE BRAND'S SHOOT SHEET (lib/shoot-sheet; Seb, 2026-11-28: "i want MVP to
  // work like my claude local editor works"): the sheet the brand sent, read
  // word for word into this set's scripts, each line with the brand's own id.
  // A PDF or picture is read from storage and deleted; pasted text as is.
  if (action === 'sheet_read') {
    const type: VideoType = body.videoType === 'talking' ? 'talking' : 'voiceover'
    let text = typeof body.text === 'string' ? body.text.trim().slice(0, 40000) : ''
    let from = 'Pasted'
    const path = typeof body.path === 'string' ? body.path : ''
    const spend = await spendGate(g.userId, g.tier, { own: true })
    if (spend) return spend
    if (path) {
      if (!new RegExp(`^${g.userId}/studio-doc-[0-9a-f-]{36}$`).test(path)) return NextResponse.json({ error: 'That file is not one of your uploads.' }, { status: 400 })
      from = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : 'The sheet'
      const dl = await db.storage.from(BUCKET).download(path)
      if (dl.error || !dl.data) return NextResponse.json({ error: `MVP could not find the uploaded sheet: ${dl.error?.message || 'gone'}. Add it again.` }, { status: 400 })
      const r = await readFileBytes(Buffer.from(await (dl.data as Blob).arrayBuffer()), typeof body.type === 'string' ? body.type : '', from, { userId: g.userId, tier: g.tier })
      await db.storage.from(BUCKET).remove([path]).catch(() => null)
      if (!r.text.trim()) return NextResponse.json({ error: r.why || 'MVP found no words in that file. Paste the sheet\u2019s text instead.' }, { status: 400 })
      text = r.text.slice(0, 40000)
    }
    if (text.length < 40) return NextResponse.json({ error: 'Paste the whole shoot sheet, or add it as a PDF or a picture.' }, { status: 400 })
    const read = await readBrandSheet({ text, type, from, who: { userId: g.userId, tier: g.tier } })
    if ('error' in read) return NextResponse.json({ error: read.error }, { status: 502 })
    const { row } = await readRow(db, g.userId, project.brand_id)
    const check = row?.sheet ? checkScripts(read.scripts, readSheet(row.sheet)) : null
    const options = { ...((project.options && typeof project.options === 'object' ? project.options : {}) as Record<string, unknown>), sheet: read.facts, pairs: null, plan: null }
    const { data, error } = await db.from('studio_projects').update({ scripts: read.scripts, script_check: check, video_type: type, options, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: `The sheet was read but not saved: ${error.message}` }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow), words: sheetWords(read.scripts, read.facts) })
  }

  // THE VIDEOS TO MAKE, EVERY HOOK AND BODY READ AS ONE SCRIPT FIRST (the
  // KB01 rule, lib/shoot-sheet). The pairs are read once per set of scripts;
  // a new count plans again from that read.
  if (action === 'mix_plan') {
    const scripts = readScripts(project.scripts)
    if (!scripts) return NextResponse.json({ error: 'Add the scripts first: write them, or read the brand\u2019s shoot sheet.' }, { status: 400 })
    const was = (project.options && typeof project.options === 'object' ? project.options : {}) as Record<string, unknown>
    const key = hashText(JSON.stringify([scripts.hooks.map((h) => h.say), scripts.bodies.map((b) => b.lines.map((l) => l.say))]))
    let check = body.again === true || (was.pairs as { key?: string } | null)?.key !== key ? null : readKeptCheck(was.pairs, scripts)
    if (!check) {
      const spend = await spendGate(g.userId, g.tier, { own: true })
      if (spend) return spend
      const { data: kept } = await db.from('trybe_directory_meta').select('value').eq('key', rulesKey(g.userId)).maybeSingle()
      check = await checkPairs({ scripts, product: project.product, who: { userId: g.userId, tier: g.tier }, rules: rulesText(readRules(kept?.value)) })
    }
    const count = Number(body.count) > 0 ? Math.min(60, Math.round(Number(body.count))) : defaultCount(scripts, check)
    const plan = proposeMixes(scripts, check, count)
    const options = { ...was, pairs: { ...check, key }, plan: { mixes: plan.mixes, count, at: now } }
    const { data, error } = await db.from('studio_projects').update({ options, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: `The videos were planned but not saved: ${error.message}` }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow), plan, words: planWords(plan, check) })
  }

  // ONE RECORDING BECOMES A LINE TABLE (lib/voice-lines): every line of the
  // set's scripts found in it with every good take, the edges measured on
  // the sound by the video server. The recording is kept: each planned
  // video's voice is joined from it (review-edit studio_mixes).
  if (action === 'line_table') {
    const scripts = readScripts(project.scripts)
    if (!scripts) return NextResponse.json({ error: 'Add the scripts first: write them, or read the brand\u2019s shoot sheet.' }, { status: 400 })
    const url = typeof body.url === 'string' ? body.url : ''
    const own = ownPath(url, g.userId)
    if (!own || !/\/source-edit-/.test(own)) return NextResponse.json({ error: 'That recording is not one of your uploads. Add it again.' }, { status: 400 })
    if (!transcriptionConfigured()) return NextResponse.json({ error: 'MVP cannot write down what you say right now (no speech service set up).' }, { status: 503 })
    const audio = await videoServer<{ url: string; durationSeconds?: number }>('/stream-audio', { url, userId: g.userId }, 295_000)
    if (!audio.ok) return NextResponse.json({ error: audio.status === 404 ? 'MVP\u2019s video server is being updated. Try again in a few minutes.' : `MVP could not hear the recording: ${audio.error}.` }, { status: 502 })
    // The brand and the product as the hint, so their names are written right.
    const cues = await transcribeToCues(audio.data.url, { prompt: `${project.brand_name || ''} ${project.product}`.trim() })
    recordUsage({ userId: g.userId, tier: g.tier, feature: 'studio_line_table', model: 'fal-whisper', images: 1 })
    const heardPath = ownPath(audio.data.url, g.userId)
    if (heardPath) await db.storage.from(BUCKET).remove([heardPath]).catch(() => null)
    const words = tidyWordTimes(cleanWords(cues.map((c) => ({ start: c.start, end: c.end, text: c.text }))))
    if (words.length < 2) return NextResponse.json({ error: 'MVP heard almost nothing in that recording. Check that it is the one with your voice.' }, { status: 400 })
    const duration = Number(audio.data.durationSeconds) || words[words.length - 1].end + 1
    const found = findLineTakes(words, scripts, duration)
    if (!found.lines.some((l) => l.takes.length)) return NextResponse.json({ error: 'MVP did not hear any line of this set\u2019s scripts in the recording. Check that it is the recording of this sheet.' }, { status: 422 })
    // The real edges, from the sound itself; the words' edges when the server cannot.
    const m = await videoServer<{ takes: Array<{ id: string; start: number; end: number; edges?: string; silences?: unknown }> }>('/voice-lines', { url, takes: edgeAsk(found.lines) }, 180_000)
    let lines = m.ok && Array.isArray(m.data.takes) ? withEdges(found.lines, m.data.takes) : found.lines
    // THE SECOND LISTEN: each line heard differently from the sheet, its
    // snippet cut and heard again with the sheet's line as the hint.
    const again = relistenAsk(lines, `${project.brand_name || ''} ${project.product}`.trim())
    let relistened: string[] = []
    if (again.length) {
      const cut = await videoServer<{ cuts: Array<{ id: string; url: string }> }>('/cut-audio', { url, userId: g.userId, cuts: again.map((a) => ({ id: a.id.replace(/\./g, '_'), start: a.start, end: a.end })) }, 120_000)
      if (cut.ok && Array.isArray(cut.data.cuts)) {
        const heard: Array<{ id: string; start: number; words: Array<{ start: number; end: number; text: string }> }> = []
        for (const a of again) {
          const c = cut.data.cuts.find((x) => x.id === a.id.replace(/\./g, '_'))
          if (!c) continue
          const cs = await transcribeToCues(c.url, { prompt: a.prompt })
          recordUsage({ userId: g.userId, tier: g.tier, feature: 'studio_line_table', model: 'fal-whisper', images: 1 })
          heard.push({ id: a.id, start: a.start, words: tidyWordTimes(cleanWords(cs.map((x) => ({ start: x.start, end: x.end, text: x.text })))) })
        }
        const r = withRelisten(lines, heard)
        lines = r.lines
        relistened = r.fixed
        const paths = cut.data.cuts.map((c) => ownPath(c.url, g.userId)).filter((x): x is string => !!x)
        if (paths.length) await db.storage.from(BUCKET).remove(paths).catch(() => null)
      }
    }
    const edges = lines.every((l) => l.takes.every((t) => t.edges === 'waveform')) ? 'waveform' : 'transcript'
    const was = (project.options && typeof project.options === 'object' ? project.options : {}) as Record<string, unknown>
    // The recording this one replaces is not needed any more.
    const old = readTable(was.lines)
    if (old && old.path !== own) await db.storage.from(BUCKET).remove([old.path]).catch(() => null)
    const table: LineTable = { url, path: own, duration: Math.round(duration * 100) / 100, lines, missing: found.missing, at: now, edges }
    const { data, error } = await db.from('studio_projects').update({ options: { ...was, lines: table }, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: `The lines were found but not saved: ${error.message}` }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow), words: `${tableWords(table)}${relistened.length ? ` Heard again, closer to the sheet: ${relistened.join(', ')}.` : ''}` })
  }

  // THE SHOT CATALOG (lib/shot-catalog): each B-roll clip made ready once by
  // the video server (1080x1920, 30 fps, a keyframe every 10 frames) and
  // indexed (scene cuts, shake, hands only), then looked at: 8 stills, 16
  // for a clip that matters. The creator's own upload is deleted once the
  // ready clip is in their folder.
  const was = (project.options && typeof project.options === 'object' ? project.options : {}) as Record<string, unknown>
  const saveOptions = async (next: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    const { data, error } = await db.from('studio_projects').update({ options: { ...was, ...next }, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: `Not saved: ${error.message}` }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow), ...extra })
  }
  if (action === 'clip_intake') {
    const url = typeof body.url === 'string' ? body.url : ''
    const own = ownPath(url, g.userId)
    if (!own || !/\/source-edit-/.test(own)) return NextResponse.json({ error: 'That clip is not one of your uploads. Add it again.' }, { status: 400 })
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : 'A clip'
    const bytes = Number(body.bytes) || 0
    const spend = await spendGate(g.userId, g.tier, { own: true })
    if (spend) return spend
    const r = await videoServer<{ url: string; bytes: number; seconds: number; scenes: number[]; shaky: Array<[number, number]>; handsOnly: Array<[number, number]>; stills: Array<{ at: number; jpg: string }> }>('/clip-intake', { url, userId: g.userId, stills: 8 }, 280_000)
    if (!r.ok) return NextResponse.json({ error: r.status === 404 ? 'MVP\u2019s video server is being updated. Try again in a few minutes.' : `MVP could not make ${name} ready: ${r.error}.` }, { status: 502 })
    const readyPath = ownPath(r.data.url, g.userId)
    if (!readyPath) return NextResponse.json({ error: 'The video server put the ready clip somewhere MVP does not expect.' }, { status: 502 })
    const cat = readCatalog(was.catalog)
    const same = cat.clips.find((c) => c.name === name && c.bytes === bytes)
    const n = same?.n ?? Math.max(0, ...cat.clips.map((c) => c.n || 0)) + 1
    const who = { userId: g.userId, tier: g.tier }
    const base = { name, seconds: r.data.seconds, scenes: r.data.scenes, shaky: r.data.shaky, handsOnly: r.data.handsOnly, product: project.product }
    let looked = r.data.stills.length
    let read = readCatalogReply(await lookAtClip({ stills: r.data.stills, ask: catalogAsk({ ...base, stills: r.data.stills.map((s) => s.at) }), who }), { n, ...base })
    // The clips that matter, looked at again more closely.
    if (read.matters) {
      const more = await videoServer<{ frames: Array<{ at: number; jpg: string }> }>('/probe', { url: r.data.url, frames: 16, width: 320 }, 150_000)
      if (more.ok && Array.isArray(more.data.frames) && more.data.frames.length > looked) {
        const again = readCatalogReply(await lookAtClip({ stills: more.data.frames, ask: catalogAsk({ ...base, stills: more.data.frames.map((s) => s.at) }), who }), { n, ...base })
        if (again.moments.length) { read = { ...again, matters: true }; looked = more.data.frames.length }
      }
    }
    if (!read.moments.length) looked = 0
    const clip: CatalogClip = { n, name, bytes, url: r.data.url, path: readyPath, seconds: r.data.seconds, scenes: r.data.scenes, shaky: r.data.shaky, handsOnly: r.data.handsOnly, moments: read.moments, label: read.label, looked, at: now }
    await db.storage.from(BUCKET).remove([own, ...(same && same.path !== readyPath ? [same.path] : [])]).catch(() => null)
    const clips = [...cat.clips.filter((c) => c !== same), clip].sort((a, b) => a.n - b.n)
    const roles = Array.from(new Set(clip.moments.flatMap((m) => m.roles))).filter((x) => x !== 'other').map((x) => ROLE_WORDS[x])
    const words = clip.moments.length
      ? `${name} is ready: ${clip.moments.length} ${clip.moments.length === 1 ? 'moment' : 'moments'}${roles.length ? ` (${roles.join(', ')})` : ''}, looked at in ${looked} stills.${clip.shaky.length ? ` The camera moves at ${clip.shaky.map(([a, b]) => `${a} to ${b} s`).join(', ')}: no shot starts there.` : ''}${clip.label ? ' Packaging text read from it.' : ''}`
      : `${name} is ready, but MVP could not look at it this time, so it has no moments yet. Remove it and add it again.`
    return saveOptions({ catalog: { clips, check: null } }, { words, tone: clip.moments.length ? 'ok' : 'warn' })
  }
  if (action === 'catalog_remove') {
    const path = typeof body.path === 'string' ? body.path : ''
    const cat = readCatalog(was.catalog)
    const gone = cat.clips.find((c) => c.path === path)
    if (!gone) return NextResponse.json({ error: 'That clip is not in this set.' }, { status: 404 })
    if (gone.path.startsWith(`${g.userId}/`)) await db.storage.from(BUCKET).remove([gone.path]).catch(() => null)
    return saveOptions({ catalog: { clips: cat.clips.filter((c) => c !== gone), check: null } })
  }
  // THE SET AS A WHOLE: BEFORE and AFTER paired, claims against the label,
  // shots the sheet asks for that were never filmed.
  if (action === 'catalog_check') {
    const scripts = readScripts(project.scripts)
    const cat = readCatalog(was.catalog)
    if (!scripts || !cat.clips.length) return NextResponse.json({ error: 'Add the scripts and the B-roll first.' }, { status: 400 })
    const spend = await spendGate(g.userId, g.tier, { own: true })
    if (spend) return spend
    const check = await checkCatalog({ scripts, clips: cat.clips, who: { userId: g.userId, tier: g.tier } })
    if (!check) return NextResponse.json({ error: 'MVP could not check the footage against the sheet this time. Try again.' }, { status: 502 })
    return saveOptions({ catalog: { clips: cat.clips, check } }, { words: checkWords(check) })
  }
  // A REJECTED VIDEO TEACHES (lib/studio-learned; Seb's method, step 11): the
  // creator's reason kept as one of their rules, read by every later hook
  // check, shot plan and viewer check.
  if (action === 'reject') {
    const reason = typeof body.reason === 'string' ? body.reason : ''
    const from = typeof body.name === 'string' ? body.name : project.product
    if (reason.trim().length < 8) return NextResponse.json({ error: 'Say in a few words why it is not good enough: that becomes a rule MVP follows.' }, { status: 400 })
    const { data: kept } = await db.from('trybe_directory_meta').select('value').eq('key', rulesKey(g.userId)).maybeSingle()
    const rules = addRule(readRules(kept?.value), reason, from, now)
    const { error } = await db.from('trybe_directory_meta').upsert({ key: rulesKey(g.userId), value: { rules }, updated_at: now })
    if (error) return NextResponse.json({ error: `The rule was not kept: ${error.message}` }, { status: 500 })
    const editId = typeof body.editId === 'string' && /^[0-9a-f-]{36}$/i.test(body.editId) ? body.editId : ''
    if (editId) await db.from('review_edits').update({ note: `Not good enough: ${reason.trim().slice(0, 240)}. Kept as one of your rules.` }).eq('id', editId).eq('user_id', g.userId)
    return NextResponse.json({ ok: true, rules: rules.length, rule: rules[0]?.rule })
  }

  // A TRACK FOR EACH LOOK (lib/variation LOOK_MUSIC): which of the creator's
  // accepted tracks goes with which look of this set.
  if (action === 'music_looks') {
    const map = (body.map && typeof body.map === 'object' ? body.map : {}) as Record<string, unknown>
    const kept = ((was.musicLooks as Record<string, string> | null) ?? {})
    const next: Record<string, string> = { ...kept }
    for (const [k, v] of Object.entries(map)) if (/^[a-z]{3,10}$/.test(k) && typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)) next[k] = v
    return saveOptions({ musicLooks: next })
  }

  // THE CREATOR'S DECISIONS: each claim the label contradicts, cut or kept.
  if (action === 'decide') {
    const claims = (body.claims && typeof body.claims === 'object' ? body.claims : {}) as Record<string, unknown>
    const kept = ((was.decisions as { claims?: Record<string, string> } | null)?.claims ?? {})
    const next: Record<string, 'cut' | 'keep'> = { ...kept } as Record<string, 'cut' | 'keep'>
    for (const [k, v] of Object.entries(claims)) if (/^[HBC]\d{1,2}[a-n]?$/.test(k) && (v === 'cut' || v === 'keep')) next[k] = v
    return saveOptions({ decisions: { ...((was.decisions as object) || {}), claims: next } })
  }

  // SCRIPT WRITER INTO THE VIDEO BUILDER (lib/studio-scripts ideasToScripts;
  // Seb, 2026-12-02: "so it's not lost"): the sets Script writer kept for
  // this set's brand, the same product first; one taken in as the set's
  // script, checked against the brand's rules like any other.
  if (action === 'writer_sets' || action === 'scripts_import') {
    const norm = (t: string | null) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (action === 'writer_sets') {
      const { data, error } = await db.from('trybe_ideas').select('id, product, plan, created_at').eq('user_id', g.userId).eq('brand_id', project.brand_id).order('created_at', { ascending: false }).limit(20)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      const sets = ((data || []) as Array<{ id: string; product: string | null; plan: { videos?: WriterVideo[] } | null; created_at: string }>)
        .map((r) => ({ id: r.id, product: r.product, at: r.created_at, same: norm(r.product) === norm(project.product), videos: (r.plan?.videos ?? []).map((v, i) => ({ i, angle: String(v?.angle || ''), hook: String(v?.hook || v?.say?.[0] || '') })).filter((v) => v.hook) }))
        .filter((r) => r.videos.length)
        .sort((a, b) => Number(b.same) - Number(a.same) || Date.parse(b.at) - Date.parse(a.at))
      return NextResponse.json({ sets })
    }
    const ideaId = typeof body.ideaId === 'string' && /^[0-9a-f-]{36}$/i.test(body.ideaId) ? body.ideaId : ''
    if (!ideaId) return NextResponse.json({ error: 'Which scripts?' }, { status: 400 })
    const { data: idea, error: ideaErr } = await db.from('trybe_ideas').select('id, brand_id, plan').eq('user_id', g.userId).eq('id', ideaId).maybeSingle()
    if (ideaErr) return NextResponse.json({ error: ideaErr.message }, { status: 500 })
    if (!idea || (idea as { brand_id: string }).brand_id !== project.brand_id) return NextResponse.json({ error: 'Those scripts are not for this brand, or are gone.' }, { status: 404 })
    const videos = (((idea as { plan: { videos?: WriterVideo[] } | null }).plan?.videos) ?? [])
    const picks = (Array.isArray(body.picks) ? body.picks : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < videos.length)
    const chosen = (picks.length ? picks.map((n) => videos[n]) : videos).slice(0, MAX_PARTS)
    const type: VideoType = body.videoType === 'voiceover' ? 'voiceover' : body.videoType === 'talking' ? 'talking' : (project.video_type === 'voiceover' ? 'voiceover' : 'talking')
    const scripts = ideasToScripts(chosen, type)
    if (!scripts) return NextResponse.json({ error: 'Those scripts have no hook and body MVP can use.' }, { status: 400 })
    const { row } = await readRow(db, g.userId, project.brand_id)
    const check = row?.sheet ? checkScripts(scripts, readSheet(row.sheet)) : null
    const { data, error } = await db.from('studio_projects').update({ scripts, script_check: check, video_type: type, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: `The scripts were read but not saved: ${error.message}` }, { status: 500 })
    return NextResponse.json({ project: projectOut(data as ProjectRow), parts: { hooks: scripts.hooks.length, bodies: scripts.bodies.length, ctas: scripts.ctas.length } })
  }

  // ONE PART CHANGED BY HAND (Seb, 2026-12-02: "change the script and update
  // it"), on the phone or the computer, checked against the brand's rules.
  if (action === 'scripts_edit') {
    const s = readScripts(project.scripts)
    if (!s) return NextResponse.json({ error: 'This set has no script to change yet.' }, { status: 400 })
    const next = applyScriptEdits(s, body.edits)
    if ('error' in next) return NextResponse.json({ error: next.error }, { status: 400 })
    const { row } = await readRow(db, g.userId, project.brand_id)
    // A hand edit keeps what the scripts were written following.
    const was = (project.script_check as { from?: unknown } | null)?.from
    const check = row?.sheet ? { ...checkScripts(next.scripts, readSheet(row.sheet)), ...(was ? { from: was } : {}) } : project.script_check ?? null
    const { data, error } = await db.from('studio_projects').update({ scripts: next.scripts, script_check: check, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
    if (error) return NextResponse.json({ error: `Not saved: ${error.message}` }, { status: 500 })
    const broken = ((check as { items?: Array<{ tone: string; text: string }> } | null)?.items ?? []).filter((i) => i.tone === 'bad').map((i) => i.text)
    return NextResponse.json({ project: projectOut(data as ProjectRow), broken })
  }
  if (action === 'scripts') {
    // MODULAR SCRIPTS (lib/studio-scripts): from the brand's rules, checked
    // against them, and written again once when a rule is broken.
    const { row } = await readRow(db, g.userId, project.brand_id)
    if (!row?.sheet) return NextResponse.json({ error: 'Read the brand\u2019s rules first: the scripts are written from them.' }, { status: 400 })
    const sheet = readSheet(row.sheet)
    const type: VideoType = body.videoType === 'voiceover' ? 'voiceover' : 'talking'
    const n = (v: unknown, lo: number) => Math.max(lo, Math.min(MAX_PARTS, Math.round(Number(v) || 3)))
    const counts = { hooks: n(body.hooks, 1), bodies: n(body.bodies, 1), ctas: Math.max(0, Math.min(MAX_PARTS, Math.round(Number(body.ctas ?? 3)))) }
    const context = typeof body.context === 'string' ? body.context.slice(0, 2000) : ''
    // A NEW SCRIPT (Seb, 2026-12-02): different from the one the set has, as the creator asked.
    const fresh = body.fresh === true ? freshBlock(readScripts(project.scripts), typeof body.direction === 'string' ? body.direction : '') : ''
    const spend = await spendGate(g.userId, g.tier, { own: true })
    if (spend) return spend
    const system = scriptsSystem({ type, ...counts, bannedRule: BANNED_RULE })
    const brandName = project.brand_name || row.brand_name || 'the brand'
    // WHAT THE CREATOR SAYS THE PRODUCT IS, when MVP asked (knowsProduct
    // below): kept with the brand's rules, so it is never asked again.
    const facts = typeof body.facts === 'string' ? body.facts.replace(/[\u0000-\u0008]/g, '').trim().slice(0, 2000) : ''
    if (facts.length >= 15) {
      const at = new Date().toISOString()
      const next = upsertSource(row.sources || [], row.history || [], { id: 'facts', kind: 'text', label: `What you said ${project.product} is`, text: facts, readAt: at, hash: hashText(facts), error: null }, at)
      await db.from('trybe_brand_rules').update(safeJson({ sources: next.sources, history: next.history, updated_at: at })).eq('user_id', g.userId).eq('brand_id', project.brand_id)
      row.sources = next.sources; row.history = next.history
    }
    // WHAT THE BRAND ASKED FOR (lib/brand-direction; Seb, 2026-12-02: "the
    // latest information in the chat, especially when it comes to hooks and
    // ideas ... if the brief is there ... always"): its brief and chat word for
    // word, not only the do's and don'ts drawn from them; kept with the
    // scripts so the screen says what they followed.
    const dir = directionParts(row.sources)
    // NOTHING KNOWN, NOTHING GUESSED (Seb, 2026-12-03): with no brief, no chat
    // and no notes about the product, MVP asks what it is before writing.
    if (!knowsProduct(dir, `${context} ${facts}`, project.product)) return NextResponse.json({ error: factsAsk(brandName, project.product), needsFacts: true }, { status: 422 })
    const brandAsks = directionText(dir, brandName)
    const from = directionFrom(dir)
    // WINNING TEMPLATES (lib/trybe-templates; Seb, 2026-11-30: "a few
    // iterations of these"): up to 3 bodies on the Top 100's skeletons.
    let templatesRead: TemplatesRead | null = null
    try { const { data: tv } = await db.from('trybe_directory_meta').select('value').eq('key', 'top100_templates').maybeSingle(); templatesRead = readTemplates(tv?.value ?? null) } catch { templatesRead = null }
    const templates = templatesBlock(templatesRead, { need: Math.min(3, counts.bodies), what: 'bodies', field: 'template' })
    // A STRUCTURED ANSWER (lib/studio-scripts SCRIPTS_TOOL): the writer hands
    // the scripts over through a tool, so a quote in the brand's words can
    // never break them. What went wrong, when something did, is kept to say.
    let lastWrong = ''
    let tries = 0
    const asked = Date.now()
    const ask = async (fix?: string[]) => {
      tries++
      const msg = await createAnthropicClient().messages.create({
        model: SCRIPT_MODEL, max_tokens: 12000, system,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        tools: [SCRIPTS_TOOL as any], tool_choice: { type: 'tool', name: SCRIPTS_TOOL.name },
        messages: [{ role: 'user', content: scriptsInput({ brandName, product: project.product, sheet, context, templates, fix, fresh, brandAsks }) }],
      }, { signal: AbortSignal.timeout(140_000) })
      try { const u = usageFromAnthropic(msg); recordUsage({ userId: g.userId, tier: g.tier, feature: 'studio_scripts', model: SCRIPT_MODEL, input: u.input, output: u.output }) } catch { /* best-effort */ }
      const got = parseScripts(scriptsReplyText(msg.content as Array<{ type: string; text?: string; input?: unknown }>), type)
      if (!got) lastWrong = msg.stop_reason === 'max_tokens' ? 'its answer was cut off before the end' : 'its answer had no hook or body MVP could read'
      return got
    }
    try {
      let scripts = await ask()
      // Asked once more when the first answer could not be read and there is time for it.
      if (!scripts && Date.now() - asked < 120_000) scripts = await ask()
      if (!scripts) return NextResponse.json({ error: `MVP wrote scripts it could not read (${lastWrong || 'no answer'})${tries > 1 ? ', twice' : ''}. Try again in a minute.` }, { status: 502 })
      let check = checkScripts(scripts, sheet)
      // One rewrite when a rule is broken; what is still wrong after it is said.
      if (check.state === 'red') {
        const again = await ask(check.items.filter((i) => i.tone === 'bad').map((i) => i.text)).catch(() => null)
        if (again) { const c2 = checkScripts(again, sheet); if (c2.items.filter((i) => i.tone === 'bad').length <= check.items.filter((i) => i.tone === 'bad').length) { scripts = again; check = c2 } }
      }
      const { data, error } = await db.from('studio_projects').update({ scripts, script_check: { ...check, from }, video_type: type, updated_at: now }).eq('id', id).select(PROJECT_COLS).single()
      if (error) return NextResponse.json({ error: `The scripts were written but not saved: ${error.message}` }, { status: 500 })
      return NextResponse.json({ project: projectOut(data as ProjectRow) })
    } catch (e) {
      return NextResponse.json({ error: `MVP could not write the scripts: ${e instanceof Error ? e.message.slice(0, 160) : 'no answer'}` }, { status: 502 })
    }
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === 'string' ? body.action : ''
  const g = await gate({ editing: !BRAND_INFO_ACTIONS.has(action) })
  if ('error' in g) return g.error
  const db = createAdminClient() as Db
  const now = new Date().toISOString()
  const who = { userId: g.userId, tier: g.tier }

  // THE PHONE'S LIST OF VIDEO SETS (Seb, 2026-12-01: TRYBE on a phone is a
  // companion): every set made on the computer, newest first, opened on the
  // phone to film from and to send a recording to, with no SCOUT needed.
  // THE PHONE'S BRANDS (lib/phone-studio; Seb, 2026-12-02: "they select their
  // brand, they select their item"): the phone has no SCOUT, so these are the
  // brands MVP already keeps: TRYBE samples as SCOUT read them on the
  // computer, brands whose rules were read, and sets already made.
  if (action === 'phone_brands') {
    const samplesWith = await db.from('trybe_samples').select('brand_id, brand_name, product, due_at, due_estimated, submitted_at, created_at').eq('user_id', g.userId).not('brand_id', 'is', null).order('created_at', { ascending: false }).limit(400)
    const samples = samplesWith.error ? await db.from('trybe_samples').select('brand_id, brand_name, product, submitted_at, created_at').eq('user_id', g.userId).not('brand_id', 'is', null).order('created_at', { ascending: false }).limit(400) : samplesWith
    const [rules, sets] = await Promise.all([
      db.from('trybe_brand_rules').select('brand_id, brand_name, built_at, updated_at').eq('user_id', g.userId).limit(300),
      db.from('studio_projects').select('brand_id, brand_name, product, updated_at').eq('user_id', g.userId).order('updated_at', { ascending: false }).limit(200),
    ])
    const brands = brandsForPhone((samples.error ? [] : samples.data) ?? [], (rules.error ? [] : rules.data) ?? [], (sets.error ? [] : sets.data) ?? [])
    const unread = [samples.error && 'your TRYBE samples', rules.error && 'brand rules', sets.error && 'your video sets'].filter(Boolean)
    return NextResponse.json({ brands, ...(unread.length ? { partial: `MVP could not read ${unread.join(' or ')}, so some brands may be missing.` } : {}) })
  }

  // CURRENT EDITS (lib/current-edits; Seb, 2026-12-02: "a continuation of
  // what the phone was doing ... a submenu says current edits, maybe with a
  // little notification number"): the sets with phone takes or B-roll the
  // computer has not used yet, each opened at its Make step.
  if (action === 'current_edits') {
    const { data, error } = await db.from('trybe_directory_meta').select('key, value').like('key', 'studiocut:%')
      .eq('value->>userId', g.userId).eq('value->>phone', 'true').order('updated_at', { ascending: false }).limit(300)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const jobs = ((data || []) as Array<{ key: string; value: CutJob }>).map((r) => ({ id: r.key.slice('studiocut:'.length), job: r.value }))
    const ids = [...new Set(jobs.map((j) => j.job?.projectId).filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))].slice(0, 100)
    if (!ids.length) return NextResponse.json({ edits: [] })
    const sets = await db.from('studio_projects').select('id, brand_id, brand_name, product, video_type, scripts, updated_at').eq('user_id', g.userId).in('id', ids)
    if (sets.error) return NextResponse.json({ error: projectMissing(sets.error.message) ? PROJECT_SQL : sets.error.message }, { status: 500 })
    return NextResponse.json({ edits: currentEdits(jobs, (sets.data || []) as ProjectLite[]) })
  }

  if (action === 'projects') {
    const { data, error } = await db.from('studio_projects').select(PROJECT_COLS).eq('user_id', g.userId).order('updated_at', { ascending: false }).limit(30)
    if (error) return NextResponse.json({ error: projectMissing(error.message) ? PROJECT_SQL : error.message, needsSql: projectMissing(error.message) }, { status: projectMissing(error.message) ? 503 : 500 })
    return NextResponse.json({ projects: ((data || []) as ProjectRow[]).map((r) => ({ ...projectOut(r), brandName: r.brand_name })) })
  }

  if (action === 'project' || action === 'scripts' || action === 'options' || action === 'split_voice' || action === 'split_video' || action === 'split_status' || action === 'sheet_read' || action === 'mix_plan' || action === 'line_table' || action === 'clip_intake' || action === 'catalog_remove' || action === 'catalog_check' || action === 'decide' || action === 'reject' || action === 'music_looks' || action === 'takes' || action === 'take_used' || action === 'phone_broll' || action === 'phone_parts' || action === 'scripts_edit' || action === 'writer_sets' || action === 'scripts_import' || action === 'video_type') return projectAction(action, body, g, db)

  // A PDF or picture goes straight to storage (it can be bigger than a request
  // to MVP may carry); the server reads it from there and deletes it.
  if (action === 'file_url') {
    const bytes = Number(body.bytes || 0)
    if (!(bytes > 0)) return NextResponse.json({ error: 'That file is empty.' }, { status: 400 })
    if (bytes > READ_MAX_BYTES) return NextResponse.json({ error: `That file is ${Math.round(bytes / 1048576)} MB. MVP reads files up to ${Math.round(READ_MAX_BYTES / 1048576)} MB: save the pages that matter as a smaller PDF.` }, { status: 413 })
    const path = `${g.userId}/studio-doc-${crypto.randomUUID()}`
    const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data?.signedUrl) return NextResponse.json({ error: `MVP could not open an upload for it: ${error?.message || 'no address'}` }, { status: 500 })
    return NextResponse.json({ uploadUrl: data.signedUrl, path })
  }

  const brandId = typeof body.brandId === 'string' ? body.brandId : ''
  if (!BRAND_ID.test(brandId)) return NextResponse.json({ error: 'Which brand?' }, { status: 400 })
  const { row, error: readErr } = await readRow(db, g.userId, brandId)
  if (readErr) return NextResponse.json({ error: readErr, needsSql: readErr === NEEDS_SQL }, { status: readErr === NEEDS_SQL ? 503 : 500 })
  const brandName = (typeof body.brandName === 'string' && body.brandName.trim() ? body.brandName.trim().slice(0, 120) : '') || row?.brand_name || ''
  let sources: RuleSource[] = row?.sources ?? []
  let history: OldSource[] = row?.history ?? []
  const save = async (patch: Record<string, unknown>) => {
    const { data, error } = await db.from('trybe_brand_rules').upsert(safeJson({ user_id: g.userId, brand_id: brandId, brand_name: brandName || null, sources, history, updated_at: now, ...patch }), { onConflict: 'user_id,brand_id' })
      .select('brand_id, brand_name, sources, history, sheet, questions, built_at, edited_at').single()
    if (error) return NextResponse.json({ error: missing(error.message) ? NEEDS_SQL : error.message }, { status: 500 })
    return NextResponse.json(out(data as RulesRow))
  }
  // Kept as the database can store it (safeText): no null character, no half emoji.
  const add = (raw: Omit<RuleSource, 'hash' | 'readAt'>) => { const s = safeJson(raw); ({ sources, history } = upsertSource(sources, history, { ...s, readAt: now, hash: hashText(s.text) }, now)) }

  if (action === 'source') {
    const kind = body.kind as SourceKind
    if (kind === 'trybe_brief') {
      // Read by the page through SCOUT from the brand's own TRYBE page.
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, SOURCE_TEXT_MAX) : ''
      if (text) add({ id: 'trybe_brief', kind, label: 'TRYBE brief', text, error: null })
      const briefUrl = typeof body.briefUrl === 'string' ? body.briefUrl.trim().slice(0, 1000) : ''
      if (briefUrl) {
        // A PDF or picture is read by AI: the month's ceiling and a failed
        // card apply first (audit, 2026-12-21).
        const spend = await spendGate(g.userId, g.tier, { own: true })
        if (spend) return spend
        const r = await readLinkText(briefUrl, who)
        add({ id: 'brief_link', kind: 'brief_link', label: 'Brief document on TRYBE', url: briefUrl, text: r.text, error: r.why })
      }
      if (!text && !briefUrl) return NextResponse.json({ error: 'TRYBE showed no brief for this brand.' }, { status: 400 })
      return save({})
    }
    if (kind === 'link') {
      const url = typeof body.url === 'string' ? body.url.trim().slice(0, 1000) : ''
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ error: 'Paste the whole link, starting with https://' }, { status: 400 })
      const spend = await spendGate(g.userId, g.tier, { own: true })
      if (spend) return spend
      const r = await readLinkText(url, who)
      let site = 'A link'
      try { site = new URL(url).hostname.replace(/^www\./, '') } catch { /* keep "A link" */ }
      add({ id: `link:${hashText(url)}`, kind, label: site, url, text: r.text, error: r.why })
      return save({})
    }
    if (kind === 'text') {
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, SOURCE_TEXT_MAX) : ''
      if (text.length < 10) return NextResponse.json({ error: 'Paste the words the brand gave you first.' }, { status: 400 })
      const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 80) : 'Pasted by you'
      add({ id: `text:${hashText(label)}`, kind, label, text, error: null })
      return save({})
    }
    return NextResponse.json({ error: 'Unknown source.' }, { status: 400 })
  }

  // WHAT THE BRAND SENT IN CHAT, kept as sources: its messages one by one,
  // what Messages already read (msglinks), and every link in them not read
  // before (a PDF or picture behind one is read by Claude, within the day's
  // spend; when the spend is used up the links wait). nothing: there was no
  // word to keep. Shared by the chat button and Save brand info to memory.
  const keepChat = async (given: boolean, raw: unknown): Promise<{ nothing: boolean; spend: Response | null }> => {
    const { data: hit } = await db.from('trybe_directory_meta').select('value').eq('key', `msglinks:${g.userId}:${brandId}`).maybeSingle()
    const digest = (hit?.value ?? null) as LinksDigest | null
    const sent = docsForScripts(digest)
    const lines = given ? cleanLines(raw) : []
    const words = chatText(lines)
    // Links Messages already read are not read again.
    const done = new Set((digest?.links ?? []).filter((l) => l.ok && l.text).map((l) => l.url))
    // Nor links read here before (the chat is read again on every visit).
    for (const s of sources) if (s.id.startsWith('chatlink:') && s.url && s.text) done.add(s.url)
    const links = chatLinks(lines).filter((l) => !done.has(l.url))
    if (!words && !sent.text.trim() && !links.length) return { nothing: true, spend: null }
    if (words || sent.text.trim()) {
      const n = lines.length
      add({ id: 'chat', kind: 'chat', label: n ? `Your chat with ${brandName} (${n} ${n === 1 ? 'message' : 'messages'} from them${sent.docs.length ? `, ${sent.docs.length} ${sent.docs.length === 1 ? 'document' : 'documents'} read in Messages` : ''})` : `From your chat (${sent.docs.length || 'its'} ${sent.docs.length === 1 ? 'document' : 'documents'})`,
        text: [words ? `Messages from ${brandName}:\n${words}` : '', sent.text].filter(Boolean).join('\n\n'), error: null, ...(lines.length ? { lines } : {}) })
    }
    if (links.length) {
      const spend = await spendGate(g.userId, g.tier, { own: true })
      if (spend) return { nothing: false, spend }
      const read = await Promise.all(links.map(async (l) => ({ l, r: await readLinkText(l.url, who).catch(() => ({ text: '', why: 'MVP could not open the link.' })) })))
      for (const { l, r } of read) {
        let host = l.url
        try { host = new URL(l.url).hostname.replace(/^www\./, '') } catch { /* the address itself */ }
        add({ id: `chatlink:${hashText(l.url)}`, kind: 'link', label: `Link from your chat: ${host}`, url: l.url, text: r.text, error: r.why })
      }
    }
    return { nothing: false, spend: null }
  }

  if (action === 'chat') {
    // WHAT THE BRAND SENT IN CHAT (lib/studio-chat; Seb, 2026-11-28: "I've
    // opened the chat, I've read the chat, it just doesn't want to
    // automatically add it"). The brand's own messages, found on TRYBE by the
    // Video Builder through SCOUT, every link in them read here, and what
    // Messages already read and kept (msglinks). Each is a source, with what
    // could not be read said.
    const chat = body.chat && typeof body.chat === 'object' ? body.chat as Record<string, unknown> : null
    const r = await keepChat(!!chat, chat?.messages)
    if (r.nothing) {
      return NextResponse.json({ error: chat
        ? `Your chat with ${brandName} on TRYBE has no messages from them yet, so there is nothing to add. When they send their brief or links, press this again.`
        : 'MVP has not read anything this brand sent you in chat yet. Open your chat with them in Messages and read its links, or add the files here.' }, { status: 400 })
    }
    if (r.spend) return r.spend
    return save({})
  }

  // SAVE BRAND INFO TO MEMORY (Seb, 2026-12-02: "a button that sends to
  // memory all the brand's information ... for later use"): what SCOUT read
  // on the computer, the brief on the brand's TRYBE page and the chat with
  // it, kept for the phone and every script writer (lib/brand-direction).
  // The brief document is read only when its link is new; the do's and don'ts
  // are written later, where they are needed, so this costs no AI writing.
  // What was kept comes back in follows; links left for a later press, said.
  if (action === 'remember') {
    const brief = typeof body.brief === 'string' ? body.brief.trim().slice(0, SOURCE_TEXT_MAX) : ''
    if (brief) add({ id: 'trybe_brief', kind: 'trybe_brief', label: 'TRYBE brief', text: brief, error: null })
    const briefUrl = typeof body.briefUrl === 'string' && /^https?:\/\//i.test(body.briefUrl.trim()) ? body.briefUrl.trim().slice(0, 1000) : ''
    // The brief document's words when the page already read them (brief_read), else read here once per link.
    const briefDoc = typeof body.briefDoc === 'string' ? body.briefDoc.trim().slice(0, SOURCE_TEXT_MAX) : ''
    const keptDoc = sources.find((x) => x.id === 'brief_link')
    // TRYBE signs its brief links afresh on every read, so the same document
    // is matched without its signature, never read by AI again on each Save.
    const sameDoc = (a: string | null | undefined, b: string) => !!a && a.split('?')[0] === b.split('?')[0]
    if (briefUrl && briefDoc) add({ id: 'brief_link', kind: 'brief_link', label: 'Brief document on TRYBE', url: briefUrl, text: briefDoc, error: null })
    else if (briefUrl && !(keptDoc && sameDoc(keptDoc.url, briefUrl) && keptDoc.text)) {
      // The month's ceiling and a failed card apply first (audit, 2026-12-21);
      // refused, the brief's own words are still kept and the document waits.
      const spend = await spendGate(g.userId, g.tier, { own: true })
      const r = spend ? { text: '', why: 'Not read: AI reads are paused on your account right now. Press Save again later.' } : await readLinkText(briefUrl, who).catch(() => ({ text: '', why: 'MVP could not open the brief document.' }))
      add({ id: 'brief_link', kind: 'brief_link', label: 'Brief document on TRYBE', url: briefUrl, text: r.text, error: r.why })
    }
    // THE BRAND'S TRYBE BRIEF, SHARED (it is on the brand's page for every
    // creator, like a brief document, brief:<id>): kept so a phone with no
    // SCOUT finds it (adopt). Never the chat or anything the creator added.
    if (brief || briefDoc) {
      try { await db.from('trybe_directory_meta').upsert({ key: `trybebrief:${brandId}`, value: safeJson({ name: brandName || null, text: brief || null, url: briefUrl || null, doc: briefDoc || null, at: now }), updated_at: now }) } catch { /* the creator's own copy is kept below */ }
    }
    // The chat only when it was read now: a brief alone never touches the messages kept.
    const chat = body.chat && typeof body.chat === 'object' ? body.chat as Record<string, unknown> : null
    const r = chat ? await keepChat(true, chat.messages) : { nothing: true, spend: null }
    const res = await save({})
    if (!r.spend || !res.ok) return res
    const j = await res.json()
    return NextResponse.json({ ...j, linksWaiting: 'Links in the chat were not read: today\u2019s AI spend is used up. Press Save again tomorrow.' })
  }

  // WHAT MVP ALREADY KNOWS FOR A BRAND (Seb, 2026-12-02, on the phone: "it
  // shouldn't be asking me this since you already know ... the brief"): when
  // this brand has nothing kept for the creator, the brief from wherever MVP
  // has it: the creator's own rules kept under another id with the same
  // brand name, the brand's TRYBE brief kept for every creator
  // (trybebrief:<id>), its brief document read before (brief:<id>), and what
  // Messages read from the chat. Kept here, and said where it came from.
  if (action === 'adopt') {
    const readable = (xs: RuleSource[]) => xs.some((x) => x.text && x.text.trim())
    if (readable(sources)) return NextResponse.json({ ...out(row), found: 'kept' })
    const from: string[] = []
    // The same brand by name, spaces and signs aside ("Zip String", "ZipString").
    const keyOf = (n: string | null) => (n || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
    const nameKey = keyOf(brandName)
    if (nameKey) {
      const { data: same } = await db.from('trybe_brand_rules').select('brand_id, brand_name, sources').eq('user_id', g.userId).neq('brand_id', brandId).limit(300)
      const twin = ((same ?? []) as Array<{ brand_id: string; brand_name: string | null; sources: RuleSource[] }>).find((x) => keyOf(x.brand_name) === nameKey && readable(x.sources ?? []))
      if (twin) { for (const x of twin.sources) if (x.text && x.text.trim()) add({ ...x }); from.push('your saved brand info for the same brand') }
    }
    if (!readable(sources)) {
      const [{ data: tb }, { data: bd }] = await Promise.all([
        db.from('trybe_directory_meta').select('value').eq('key', `trybebrief:${brandId}`).maybeSingle(),
        db.from('trybe_directory_meta').select('value').eq('key', `brief:${brandId}`).maybeSingle(),
      ])
      const t = (tb?.value ?? null) as { text?: string | null; url?: string | null; doc?: string | null } | null
      if (t?.text) { add({ id: 'trybe_brief', kind: 'trybe_brief', label: 'TRYBE brief', text: String(t.text).slice(0, SOURCE_TEXT_MAX), error: null }); from.push('the brief from its TRYBE page') }
      const docText = t?.doc || (bd?.value as { text?: string } | null)?.text || ''
      if (docText) { add({ id: 'brief_link', kind: 'brief_link', label: 'Brief document on TRYBE', url: t?.url ?? null, text: String(docText).slice(0, SOURCE_TEXT_MAX), error: null }); from.push('its brief document') }
    }
    // What Messages read from the chat with this brand (documents and links), kept for the
    // creator, unless messages were kept already (they hold those documents too).
    if (!sources.some((x) => x.id === 'chat' && x.text)) {
      const c = await keepChat(false, null)
      if (!c.nothing) from.push('what it sent you in Messages')
    }
    if (!from.length) return NextResponse.json({ ...out(row), found: null })
    const res = await save({})
    if (!res.ok) return res
    return NextResponse.json({ ...(await res.json()), found: from.join(', ') })
  }

  if (action === 'file') {
    const path = typeof body.path === 'string' ? body.path : ''
    if (!new RegExp(`^${g.userId}/studio-doc-[0-9a-f-]{36}$`).test(path)) return NextResponse.json({ error: 'That file is not one of your uploads.' }, { status: 400 })
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : 'A file'
    const dl = await db.storage.from(BUCKET).download(path)
    if (dl.error || !dl.data) return NextResponse.json({ error: `MVP could not find the uploaded file: ${dl.error?.message || 'gone'}. Add it again.` }, { status: 400 })
    const bytes = Buffer.from(await (dl.data as Blob).arrayBuffer())
    const spend = await spendGate(g.userId, g.tier, { own: true })
    if (spend) { await db.storage.from(BUCKET).remove([path]).catch(() => null); return spend }
    const r = await readFileBytes(bytes, typeof body.type === 'string' ? body.type : '', name, who)
    // Read, then gone: MVP keeps the words, not the brand's file.
    await db.storage.from(BUCKET).remove([path]).catch(() => null)
    add({ id: `file:${hashText(name)}`, kind: 'file', label: name, text: r.text, error: r.why })
    return save({})
  }

  if (action === 'remove') {
    const id = typeof body.id === 'string' ? body.id : ''
    sources = sources.filter((s) => s.id !== id)
    return save({})
  }

  if (action === 'build') {
    const usable = sources.filter((s) => s.text.trim())
    if (!usable.length) return NextResponse.json({ error: 'MVP has nothing readable for this brand yet. Add its brief, a link, a PDF or the words they sent.' }, { status: 400 })
    const spend = await spendGate(g.userId, g.tier, { own: true })
    if (spend) return spend
    try {
      const msg = await createAnthropicClient().messages.create({
        model: SHEET_MODEL, max_tokens: 6000, system: SHEET_SYSTEM,
        messages: [{ role: 'user', content: sheetInput({ brandName, sources: usable, questions: readQuestions(row?.questions ?? []) }) }],
      }, { signal: AbortSignal.timeout(180_000) })
      try { const u = usageFromAnthropic(msg); recordUsage({ userId: g.userId, tier: g.tier, feature: 'studio_rules', model: SHEET_MODEL, input: u.input, output: u.output }) } catch { /* best-effort */ }
      const text = (msg.content as Array<{ type: string; text?: string }>).map((b) => (b.type === 'text' ? b.text || '' : '')).join('')
      const got = sheetFromReply(text, readQuestions(row?.questions ?? []))
      if (!got) return NextResponse.json({ error: 'MVP read the sources but could not write the rules from them. Try again.' }, { status: 502 })
      return save({ sheet: got.sheet, questions: got.questions, built_at: now })
    } catch (e) {
      return NextResponse.json({ error: `MVP could not read the rules: ${e instanceof Error ? e.message.slice(0, 160) : 'no answer'}` }, { status: 502 })
    }
  }

  if (action === 'save') {
    if (!body.sheet || typeof body.sheet !== 'object') return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 })
    return save({ sheet: readSheet(body.sheet), edited_at: now })
  }

  if (action === 'answer') {
    const qs = readQuestions(row?.questions ?? [])
    const idx = Number(body.idx)
    if (!Number.isInteger(idx) || !qs[idx]) return NextResponse.json({ error: 'Which question?' }, { status: 400 })
    const answer = typeof body.answer === 'string' ? body.answer.trim().slice(0, 400) : ''
    qs[idx] = { ...qs[idx], ...(answer ? { answer } : {}) }
    if (!answer) delete qs[idx].answer
    return save({ questions: qs })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
