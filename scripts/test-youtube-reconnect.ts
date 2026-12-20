// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// "Do you know why it's asking to reconnect youtube every time too? New
// Shorts are not being updated using clip factory" (Seb, 2026-12-03).
//
// 1. A good YouTube reconnect clears YouTube's old failed posts, as every
//    other platform's does, so the "needs reconnecting" alert does not come back.
// 2. Posting asks Google what the connection may do, and sends the member to
//    Google only when upload is missing, at most once in ten minutes; any other
//    refusal is said in YouTube's words.
// 3. The upload grant shows Google's channel list, and the callback says when
//    upload went to another channel or its box was left unticked; the page the
//    member comes back to says Google's answer.
// 4. The channel sync judges Shorts with YouTube's API first and never writes
//    "not a Short" over what it knew; Clip Factory asks YouTube for new uploads
//    when its Shorts list opens, and says what it found.

import { readFileSync } from 'node:fs'
import {
  canUpload, UPLOAD_SCOPE, grantRecentlyStarted, UPLOAD_GRANT_WINDOW_MS, uploadGrantUrl, youtubeReturnNotice, withoutReturnNotice, GRANT_LOOP_MESSAGE, OWN_NOTICE_PATHS,
} from '../lib/youtube-upload-grant'
import { shortsAfterSync, shortsCheckNote, SHORT_MAX } from '../lib/shorts-sync-merge'
import { SHORT_MAX_SECONDS } from '../lib/shorts-detect'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// ── what a connection may do ──
const FORCE_SSL = 'https://www.googleapis.com/auth/youtube.force-ssl'
check('upload, or the full YouTube scope, can upload; read and write alone cannot', canUpload(`${FORCE_SSL} ${UPLOAD_SCOPE}`) && canUpload(['https://www.googleapis.com/auth/youtube']) && !canUpload(FORCE_SSL) && !canUpload('') && !canUpload(null))

// ── one trip to Google in ten minutes ──
const now = 1_800_000_000_000
check('a trip a minute ago blocks another; one eleven minutes ago or none does not', grantRecentlyStarted(String(now - 60_000), now) && !grantRecentlyStarted(String(now - UPLOAD_GRANT_WINDOW_MS - 60_000), now) && !grantRecentlyStarted(null, now) && !grantRecentlyStarted('junk', now) && UPLOAD_GRANT_WINDOW_MS === 600_000)
check('the trip asks for upload and brings the member back', uploadGrantUrl('/clip-factory') === '/api/auth/youtube?intent=upload&returnTo=%2Fclip-factory')
check('a second ask in ten minutes says what happened and where to look, with no dashes', /did not send you to Google again/.test(GRANT_LOOP_MESSAGE) && /Open Connect YouTube/.test(GRANT_LOOP_MESSAGE) && !DASH.test(GRANT_LOOP_MESSAGE))

// ── Google's answer, said on the page ──
check('upload granted says the channel and to press Post again', youtubeReturnNotice('?youtube_oauth_connected=1&yt_ch=Seb%20Reviews&yt_up=1')?.text === 'Upload access is on for Seb Reviews. Press Post again.')
check('a plain connect says the channel', youtubeReturnNotice('?youtube_oauth_connected=1&yt_ch=Seb')?.text === 'YouTube is connected: Seb.')
check('a closed Google page is said in words, never as a code', youtubeReturnNotice('?youtube_error=access_denied')?.kind === 'error' && /closed Google/.test(youtubeReturnNotice('?youtube_error=access_denied')!.text))
check('an error MVP wrote is shown as written', youtubeReturnNotice(`?youtube_error=${encodeURIComponent('Google gave upload access to B, but MVP posts to A.')}`)?.text === 'Google gave upload access to B, but MVP posts to A.')
check('nothing to say on an ordinary address', youtubeReturnNotice('?tab=short') === null && youtubeReturnNotice('') === null)
check('said once: the notice leaves the address, the rest stays', withoutReturnNotice('?tab=short&youtube_oauth_connected=1&yt_ch=A&yt_up=1') === '?tab=short' && withoutReturnNotice('?youtube_error=x') === '')
check('pages that say it themselves are left to it', ['/connect-youtube', '/review-editor', '/onboarding'].every((p) => OWN_NOTICE_PATHS.includes(p)))

// ── Shorts after a sync ──
const ids = ['new1', 'old1', 'old2', 'unk', 'long']
const detected = new Map<string, boolean | null>([['new1', true], ['old1', null], ['old2', false], ['unk', null], ['long', null]])
const prev = new Map<string, boolean | null>([['old1', true], ['old2', true], ['long', true]])
const merged = shortsAfterSync(ids, detected, prev, new Map([['long', 600], ['new1', 40]]))
check('a fresh answer wins, "could not tell" keeps what MVP knew, never-judged stays unknown, over three minutes is never a Short',
  merged.vertical.get('new1') === true && merged.vertical.get('old1') === true && merged.vertical.get('old2') === false && merged.vertical.get('unk') === null && merged.vertical.get('long') === false, [...merged.vertical])
check('it counts the Shorts and the unknown', merged.shorts === 2 && merged.unknown === 1, merged)
check('three minutes, the same number the detector uses', SHORT_MAX === SHORT_MAX_SECONDS && SHORT_MAX === 180)

const at = new Date(Date.UTC(2026, 11, 3, 18, 5))
const n1 = shortsCheckNote({ newCount: 2, shortsUnknown: 0 }, at), n2 = shortsCheckNote({ newCount: 0, shortsUnknown: 3 }, at)
const n3 = shortsCheckNote({ error: 'YouTube daily quota used up' }, at), n4 = shortsCheckNote(null, at)
check('Clip Factory says what the check found', n1.ok && /: 2 new uploads\.$/.test(n1.text))
check('and what it could not judge, as not listed', !n2.ok && /no new uploads\. MVP could not tell whether 3 of your latest videos are Shorts, so they are not listed\./.test(n2.text))
check('and that it could not look, so an old list never passes for a fresh one', !n3.ok && /could not check YouTube for new Shorts: YouTube daily quota used up\. These are the Shorts it had before\./.test(n3.text) && !n4.ok && /New ones may be missing/.test(n4.text))
check('no dashes in what members read', ![n1, n2, n3, n4].some((n) => DASH.test(n.text)))

// ── where it is wired ──
const CB = read('app/api/auth/youtube/callback/route.ts')
check('a good reconnect clears YouTube’s old failed posts, as every other platform does', /await clearChannelFailures\(supabase, userId!, 'youtube'\)/.test(CB) && CB.indexOf('clearChannelFailures(supabase') > CB.indexOf('const writeIntegrations') && CB.indexOf('clearChannelFailures(supabase') < CB.indexOf('if (!channelId)'))
check('the callback checks what Google gave: an unticked upload box is said', /const uploadUnticked = wantUpload && typeof tokens\.scope === 'string' && !uploadGiven/.test(CB) && (CB.match(/if \(uploadUnticked\) return NextResponse\.redirect/g) || []).length === 2)
check('upload on a channel MVP does not post to is said with both names', /if \(wantUpload && !isDefaultChannel\) \{/.test(CB) && /Google gave upload access to \$\{got\}, but MVP posts to \$\{defTitle\}/.test(CB))
check('a granted upload is marked on the way back', (CB.match(/wantUpload && uploadGiven \? '&yt_up=1' : ''/g) || []).length === 2)
const AUTH = read('app/api/auth/youtube/route.ts')
check('the upload grant shows Google’s channel list too, and says it is an upload grant', /url\.searchParams\.set\('prompt', 'select_account consent'\)/.test(AUTH) && !/wantUpload \? 'consent'/.test(AUTH) && /up: addUploadScope/.test(AUTH))
for (const p of ['app/api/youtube/upload-short/route.ts', 'app/api/youtube/upload-video/route.ts']) {
  const R = read(p)
  check(`${p}: asks Google what the connection may do before uploading`, /const scopes = await grantedScopes\(token\)/.test(R) && /if \(scopes && !canUpload\(scopes\)\)/.test(R) && R.indexOf('grantedScopes(token)') < R.search(/(fetchWithTimeout|safeFetch)\(videoUrl/) && R.search(/(fetchWithTimeout|safeFetch)\(videoUrl/) > 0)
  check(`${p}: any other refusal is said in YouTube’s words, never sent round to Google`, !/\/403\|insufficient\|insufficientPermissions\|scope\/i/.test(R) && /const reconnectRequired = scopes === null && \/insufficientPermissions/.test(R) && /YouTube refused the upload: \$\{msg\}/.test(R))
}
check('the token check goes only to Google', /https:\/\/oauth2\.googleapis\.com\/tokeninfo\?access_token=/.test(read('lib/youtube-token-scopes.ts')) && !/console\./.test(read('lib/youtube-token-scopes.ts')))
for (const p of ['components/clip-factory/ClipFactory.tsx', 'components/content/ShortsStudioModal.tsx', 'app/(dashboard)/launchpad/page.tsx']) {
  const S = read(p)
  check(`${p}: goes to Google through the ten minute guard`, /startUploadGrant\(/.test(S) && !/window\.location\.href = `\/api\/auth\/youtube\?intent=upload/.test(S))
}
const SHELL = read('components/layout/DashboardShellV2.tsx')
check('every dashboard page says what Google answered', /<YouTubeReturnNotice \/>/.test(SHELL) && /youtubeReturnNotice\(window\.location\.search\)/.test(read('components/layout/YouTubeReturnNotice.tsx')))
check('an answer the member can fix (another channel, an unticked box) frees the next trip; a yes keeps the guard', /if \(n\.kind === 'error'\) \{ clearUploadGrant\(\);/.test(read('components/layout/YouTubeReturnNotice.tsx')) && /removeItem\(UPLOAD_GRANT_KEY\)/.test(read('lib/youtube-upload-grant.ts')))
const SYNC = read('app/api/youtube/sync/route.ts')
check('the sync judges Shorts with YouTube’s API first and keeps what it knew', /getChannelVideos\(channelId, 50, pageToken, \{ probeShorts: false \}\)/.test(SYNC) && /await detectShorts\(incomingIds, ownerToken\)/.test(SYNC) && /shortsAfterSync\(incomingIds, detected, prevVertical,/.test(SYNC) && /select\('youtube_video_id,thumbnail_url,is_vertical'\)/.test(SYNC) && !/is_vertical: v\.isVertical/.test(SYNC))
check('the sync says how many were Shorts and how many it could not judge', /shortsFound: shorts\.shorts, shortsUnknown: shorts\.unknown/.test(SYNC))
const CF = read('components/clip-factory/ClipFactory.tsx')
check('Clip Factory asks YouTube for new uploads when its Shorts open, and on Check YouTube again', /fetch\('\/api\/youtube\/sync', \{[\s\S]{0,200}body: JSON\.stringify\(\{ fresh: true \}\)/.test(CF) && /setShortsNote\(shortsCheckNote\(s, new Date\(\)\)\)/.test(CF) && /onClick=\{\(\) => void loadShorts\(true\)\}/.test(CF) && /Check YouTube again/.test(CF))

if (failures.length) { console.error(`youtube reconnect: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('youtube reconnect: a reconnect clears old failures, Google only when upload is missing and at most once in ten minutes, its answer said, Shorts judged by the API and pulled into Clip Factory')
