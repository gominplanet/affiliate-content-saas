/**
 * POST /api/youtube/upload-short — publish a vertical video to the creator's
 * YouTube channel as a Short (cross-post target). Feature-flagged: stays dark
 * until NEXT_PUBLIC_YOUTUBE_UPLOAD_ENABLED=true (set only after Google verifies
 * the youtube.upload scope and creators reconnect).
 *
 * Body: { videoUrl, title?, description?, privacyStatus?, channelId?, notifySubscribers? }
 * Returns: { ok, videoId, url } | { error, reconnectRequired? }
 *
 * Pro-only. videoUrl is a vertical render we host (burner output / stored Short).
 */
import { youtubeTagsFor } from '@/lib/youtube-search-tags'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getPublishContext } from '@/lib/agency-publish'
import { normalizeTier, type Tier } from '@/lib/tier'
import { getChannelOAuthToken } from '@/lib/youtube-channels'
import { YouTubeOAuthService } from '@/services/youtube'
import { youtubeUploadEnabled } from '@/lib/feature-flags'
import { recordUsage } from '@/lib/ai-usage'
import { recordReachSample } from '@/lib/reach-pulse'
import { fetchWithTimeout, UPLOAD_TIMEOUT_MS } from '@/lib/fetch-timeout'
import { grantedScopes } from '@/lib/youtube-token-scopes'
import { canUpload } from '@/lib/youtube-upload-grant'
import { paidPromotionNote } from '@/lib/youtube-disclosure'

export const runtime = 'nodejs'
export const maxDuration = 300

const MAX_BYTES = 300 * 1024 * 1024

export async function POST(request: Request) {
  // No feature-flag gate: publishing works whenever the connection carries the
  // youtube.upload scope. A connection without it returns reconnectRequired
  // below, and the client kicks off the incremental-auth flow to grant it.
  // A Virtual Assistant publishes through the owner's accounts (lib/agency-publish).
  const pub = await getPublishContext(await createServerClient())
  if ('error' in pub) return pub.error
  const { supabase, user } = pub

  let body: { videoUrl?: string; title?: string; description?: string; tags?: string[]; researchTags?: boolean; privacyStatus?: 'public' | 'unlisted' | 'private'; channelId?: string; notifySubscribers?: boolean; paidPromotion?: boolean }
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }) }
  const videoUrl = (body.videoUrl || '').trim()
  if (!/^https:\/\//i.test(videoUrl)) return NextResponse.json({ error: 'A video URL is required.' }, { status: 400 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: intRow } = await (supabase as any).from('integrations').select('tier').eq('user_id', user.id).single()
  const tier = normalizeTier(intRow?.tier) as Tier
  if (tier !== 'pro' && tier !== 'admin') {
    return NextResponse.json({ error: 'Publishing to YouTube is a Pro feature.', tierRequired: 'pro' }, { status: 403 })
  }
  // Dark to the public until Google verifies the youtube.upload scope. Admins
  // pass so we can record the verification demo + dogfood; everyone else gets a
  // clean "not yet" until NEXT_PUBLIC_YOUTUBE_UPLOAD_ENABLED flips on.
  if (!youtubeUploadEnabled({ tier })) {
    return NextResponse.json({ error: "Publishing to YouTube isn't available yet — it's coming soon.", notEnabled: true }, { status: 403 })
  }

  const token = await getChannelOAuthToken(supabase, user.id, body.channelId ?? null)
  if (!token) {
    return NextResponse.json({ error: "YouTube isn't connected. Connect it first.", reconnectRequired: true }, { status: 412 })
  }

  // ASK GOOGLE WHAT THIS CONNECTION MAY DO before uploading (Seb, 2026-12-03:
  // "asking to reconnect youtube every time"). Only a connection without
  // upload access is sent to Google for it; any other refusal is said as
  // YouTube's own words (lib/youtube-upload-grant).
  const scopes = await grantedScopes(token)
  if (scopes && !canUpload(scopes)) {
    return NextResponse.json({ error: 'Your YouTube connection can read your channel but cannot upload to it yet. Allow uploads on Google\u2019s page, then press Post again.', reconnectRequired: true, missingUpload: true }, { status: 412 })
  }

  // Pull the video bytes (the render lives on our storage / Cloudinary).
  let bytes: Uint8Array
  try {
    // A whole video off a CDN — upload budget, not the API-call default.
    const res = await fetchWithTimeout(videoUrl, { timeoutMs: UPLOAD_TIMEOUT_MS })
    if (!res.ok) throw new Error(`fetch ${res.status}`)
    const len = Number(res.headers.get('content-length') || 0)
    if (len && len > MAX_BYTES) return NextResponse.json({ error: 'Video is over 300MB.' }, { status: 400 })
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.byteLength > MAX_BYTES) return NextResponse.json({ error: 'Video is over 300MB.' }, { status: 400 })
    bytes = new Uint8Array(buf)
  } catch (e) {
    return NextResponse.json({ error: `Couldn't read the video: ${e instanceof Error ? e.message : 'unknown'}` }, { status: 502 })
  }

  const title = (body.title || '').trim().slice(0, 100) || 'New Short'
  // #Shorts in the description helps YouTube classify it as a Short.
  const description = `${(body.description || '').trim()}\n\n#Shorts`.trim().slice(0, 4900)

  let tags = Array.isArray(body.tags) ? body.tags.map(t => String(t)).filter(Boolean).slice(0, 15) : []
  // TAGS FROM REAL YOUTUBE SEARCHES (lib/youtube-search-tags) for a caller
  // that shows the creator no tags before it posts (Shorts Studio, Drop):
  // what people type that is about this Short, then the given ones that are.
  // A caller whose tags the creator saw and may have edited (Clip Factory)
  // does not ask, so what was shown is what posts.
  if (body.researchTags) {
    const r = await youtubeTagsFor(createAdminClient(), { videoTitle: title, text: (body.description || '').slice(0, 3000), writer: tags })
    if (r.tags.length) tags = r.tags.slice(0, 20)
  }

  try {
    const yt = new YouTubeOAuthService(token)
    const { id } = await yt.uploadShort(bytes, {
      title, description, tags, privacyStatus: body.privacyStatus || 'public',
      // The creator's toggle. Anything but true is No, including a page that
      // never sent it: YouTube's own default is to notify.
      notifySubscribers: body.notifySubscribers === true,
      // "Includes paid promotion", ticked IN THE UPLOAD unless the page says the video is not promotional.
      // Everything MVP posts carries affiliate links or a brand's product; left out, YouTube leaves the
      // video undeclared, labels it itself and writes to the creator about undeclared promotion.
      paidPromotion: body.paidPromotion !== false,
    })
    // WHAT YOUTUBE KEPT, said on the result: Yes, No (tick it in Studio), or unknown.
    const disclosure = await yt.readDisclosures(id).catch(() => null)
    const paidPromotion = disclosure ? disclosure.paidPromotion : null
    const disclosureNote = paidPromotionNote(body.paidPromotion !== false, paidPromotion)
    recordUsage({ userId: user.id, tier, feature: 'youtube_short_upload', model: 'youtube-data-api', images: 1 })
    // Pulse: log this Short so the collector reads its views ~a day later and
    // learns which hashtags/times earn reach on YouTube. Best-effort, never blocks.
    void recordReachSample({
      userId: user.id, platform: 'youtube', mediaId: id,
      // The description's real hashtags, not the keyword tags: a phrase like
      // "wavy hair tool" is a search term, not a hashtag anyone follows.
      caption: description,
      productText: title,
    }).catch(() => {})
    return NextResponse.json({ ok: true, videoId: id, url: `https://youtube.com/shorts/${id}`, paidPromotion, ...(disclosureNote ? { disclosureNote } : {}) })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'YouTube upload failed.'
    // 403 / insufficientPermissions → the stored token predates the upload scope.
    // Quota is a 403 too, and reconnecting does not fix it: it is said as
    // quota, so the page never loops through Google's permission screen.
    if (/quotaExceeded|dailyLimitExceeded|exceeded your quota|uploadLimitExceeded/i.test(msg)) {
      return NextResponse.json({ error: 'YouTube\u2019s daily upload limit is used up, so nothing was uploaded. It resets at midnight Pacific time.', quotaExceeded: true }, { status: 429 })
    }
    // Sent to Google only when Google could not say what the connection holds
    // and YouTube named a missing permission. Any other 403 is said as it is:
    // upload access cannot fix it, and asking again was the loop.
    const reconnectRequired = scopes === null && /insufficientPermissions|insufficient (authentication )?scopes?/i.test(msg)
    return NextResponse.json({
      error: reconnectRequired ? 'Your YouTube connection cannot upload yet. Allow uploads on Google\u2019s page, then press Post again.' : `YouTube refused the upload: ${msg}`,
      reconnectRequired,
    }, { status: reconnectRequired ? 412 : 502 })
  }
}
