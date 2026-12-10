// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVERY UPLOAD SAYS "INCLUDES PAID PROMOTION", AND SAYS WHEN YOUTUBE DID NOT KEEP IT.
//
// Seb, 2026-12-10: members got YouTube's notice that it "detected undeclared
// promotional material" and "automatically applied a viewer disclosure label".
// Clip Factory, Shorts Studio, Drop and the TikTok cross-post uploaded straight
// to public through /api/youtube/upload-short without the box, because MVP
// believed YouTube's API could not set it. YouTube's docs now list
// paidProductPlacementDetails as writable on videos.insert and videos.update,
// and since 2026-11-16 an upload that leaves it out is undeclared. So:
//
//   - the upload itself carries the box (both upload paths, one builder),
//   - a refusal of that part at the start falls back to an upload without it,
//     never to no upload,
//   - every upload reads the box back and the screen says when it was not kept,
//   - the Co-Pilot push asks YouTube to tick it when a read says No, and only
//     the read after decides.
import { readFileSync } from 'node:fs'
import { paidPromotionNote } from '../lib/youtube-disclosure'

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => {
  if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8')
const live = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(?:\/\/|\*)/.test(l)).join('\n')

// ── the note the screen shows ───────────────────────────────────────────────
{
  check('nothing to say when the box was not asked for', paidPromotionNote(false, null) === null && paidPromotionNote(false, false) === null)
  check('nothing to say when YouTube kept it', paidPromotionNote(true, true) === null)
  const no = paidPromotionNote(true, false) || ''
  check('a No says YouTube did not keep it and where to tick it', /did not keep the Includes paid promotion box/.test(no) && /YouTube Studio/.test(no))
  const unknown = paidPromotionNote(true, null) || ''
  check('an unread box is not called a No', /could not read back/.test(unknown) && !/did not keep/.test(unknown))
  for (const t of [no, unknown]) check('house style: no dashes', !/[–—]| - /.test(t), t)
}

// ── the service: one builder, the part named, a fallback that still uploads ──
const YT = read('services/youtube/index.ts')
{
  check('both upload paths build their metadata with uploadMeta', (YT.match(/const meta = uploadMeta\(opts\)/g) ?? []).length === 2)
  check('uploadMeta carries the paid promotion answer when one is given',
    /function uploadMeta\([\s\S]{0,1600}?paidProductPlacementDetails: \{ hasPaidProductPlacement: opts\.paidPromotion \}/.test(YT))
  check('the part list names paidProductPlacementDetails only when it is sent',
    /return meta\.paidProductPlacementDetails \? 'snippet,status,paidProductPlacementDetails' : 'snippet,status'/.test(YT))
  check('both upload starts go through openUpload', (YT.match(/await this\.openUpload\(meta, /g) ?? []).length === 2
    && (YT.match(/uploadType=resumable&part=\$\{uploadParts\(m\)\}/g) ?? []).length === 1)
}

// ── run the real upload against a stand-in for YouTube ──────────────────────
type Seen = { url: string; method: string; body: string }
async function run(refusePart: boolean, paidPromotion: boolean | undefined) {
  const seen: Seen[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const body = typeof init?.body === 'string' ? init.body : ''
    seen.push({ url, method: init?.method || 'GET', body })
    if (url.includes('/upload/youtube/v3/videos?uploadType=resumable')) {
      if (refusePart && url.includes('paidProductPlacementDetails')) {
        return new Response(JSON.stringify({ error: { code: 400, message: "'paidProductPlacementDetails' is not a valid part", errors: [{ reason: 'unexpectedPart' }] } }), { status: 400 })
      }
      return new Response('', { status: 200, headers: { location: 'https://upload.example.test/session/1' } })
    }
    if (url.startsWith('https://upload.example.test/session/1')) {
      return new Response(JSON.stringify({ id: 'vid00000001', snippet: { channelId: 'UCx' } }), { status: 200 })
    }
    return new Response('{}', { status: 200 })
  }) as typeof fetch
  try {
    const { createYouTubeOAuthService } = await import('../services/youtube')
    const yt = createYouTubeOAuthService('test-token')
    const out = await yt.uploadShort(new Uint8Array([1, 2, 3, 4]), {
      title: 'A test', description: 'Desc', tags: ['a'], privacyStatus: 'public', notifySubscribers: false,
      ...(typeof paidPromotion === 'boolean' ? { paidPromotion } : {}),
    })
    return { out, seen, error: null as string | null }
  } catch (e) {
    return { out: null, seen, error: e instanceof Error ? e.message : String(e) }
  } finally {
    globalThis.fetch = real
  }
}

async function main() {
  {
    const r = await run(false, true)
    const starts = r.seen.filter((x) => x.url.includes('uploadType=resumable'))
    check('an upload asked to declare it uploads', r.out?.id === 'vid00000001', r.error || '')
    check('and opens one session, naming the part', starts.length === 1 && /part=snippet,status,paidProductPlacementDetails&/.test(starts[0]?.url || ''), starts.map((x) => x.url).join(' | '))
    const meta = starts[0] ? JSON.parse(starts[0].body) : {}
    check('with the box ticked in the body', meta?.paidProductPlacementDetails?.hasPaidProductPlacement === true, starts[0]?.body)
  }
  {
    const r = await run(false, undefined)
    const starts = r.seen.filter((x) => x.url.includes('uploadType=resumable'))
    check('an upload not asked about it names only snippet and status', starts.length === 1 && /part=snippet,status&/.test(starts[0]?.url || '') && !/paidProductPlacementDetails/.test(starts[0]?.body || ''))
  }
  {
    const r = await run(true, true)
    const starts = r.seen.filter((x) => x.url.includes('uploadType=resumable'))
    check('a refused part still uploads the video', r.out?.id === 'vid00000001', r.error || '')
    check('by opening the session once more without the part', starts.length === 2
      && /paidProductPlacementDetails/.test(starts[0].url) && !/paidProductPlacementDetails/.test(starts[1].url + starts[1].body),
      starts.map((x) => x.url).join(' | '))
  }

  // ── the routes: ask by default, read back, report ───────────────────────
  for (const p of ['app/api/youtube/upload-short/route.ts', 'app/api/youtube/upload-video/route.ts']) {
    const R = live(read(p))
    const name = p.split('/')[3]
    check(`${name}: the box is ticked unless a caller says false`, /paidPromotion: body\.paidPromotion !== false,/.test(R))
    check(`${name}: it is read back after the upload`, /const disclosure = await yt\.readDisclosures\(id\)\.catch\(\(\) => null\)/.test(R))
    check(`${name}: the answer and any note go back to the page`,
      /const disclosureNote = paidPromotionNote\(body\.paidPromotion !== false, paidPromotion\)/.test(R) && /paidPromotion, \.\.\.\(disclosureNote \? \{ disclosureNote \} : \{\}\)/.test(R))
  }

  // ── every caller shows the note; none turns the box off ─────────────────
  const callers = ['components/clip-factory/ClipFactory.tsx', 'components/content/ShortsStudioModal.tsx', 'components/launchpad/UploadStage.tsx', 'components/TikTokDirectModal.tsx', 'lib/drop-places.ts', 'app/(dashboard)/launchpad/page.tsx']
  for (const p of callers) {
    const C = live(read(p))
    check(`${p}: never sends paidPromotion: false`, !/paidPromotion: false/.test(C))
  }
  for (const p of ['components/clip-factory/ClipFactory.tsx', 'components/content/ShortsStudioModal.tsx', 'components/launchpad/UploadStage.tsx', 'components/TikTokDirectModal.tsx', 'lib/drop-places.ts']) {
    check(`${p}: says the note when YouTube did not keep it`, /disclosureNote/.test(live(read(p))))
  }
  check('Drop calls it marked only when YouTube read back Yes',
    /paidPromotion === true/.test(live(read('lib/drop-places.ts'))))
  check('Launchpad asks for the box with its disclosure step', /paidPromotion: finishDetails/.test(live(read('app/(dashboard)/launchpad/page.tsx'))))

  // ── Liftoff batches and the Co-Pilot push ──────────────────────────────
  const DRAIN = live(read('app/api/cron/launch-drain/route.ts'))
  check('a Liftoff batch ticks it in both uploads', (DRAIN.match(/\.\.\.\(disclose \? \{ containsSyntheticMedia: false, paidPromotion: true \} : \{\}\)/g) ?? []).length === 2)
  const AP = live(read('app/api/youtube/apply/route.ts'))
  const readAt = AP.indexOf('const rb = await yt.readDisclosures(body.videoId)')
  const setAt = AP.indexOf('await yt.setPaidPromotion(body.videoId, true)')
  const reread = AP.indexOf('const rb3 = await yt.readDisclosures(body.videoId)')
  check('the Co-Pilot push sets it only after a read says No, and reads again', readAt > -1 && setAt > readAt && reread > setAt
    && /if \(disclosures\.paidPromotion === false && !disclosures\.error\) \{/.test(AP))
  check('and still holds the video back unless the read says Yes', /if \(goesOut && disclosures\.paidPromotion !== true\) \{/.test(AP)
    || /\} else if \(goesOut && disclosures\.paidPromotion !== true\) \{/.test(AP))

  if (failures.length) {
    console.error(`❌ youtube-paid-promotion: ${failures.length} failure(s)\n`)
    for (const f of failures) console.error(`   • ${f}`)
    process.exit(1)
  }
  console.log('✅ youtube-paid-promotion: every upload ticks Includes paid promotion, reads it back, and says when YouTube did not keep it')
}
void main()
