/**
 * GET /api/proxy-short/[videoId] — serve a vertical MP4 from MVP's
 * verified domain so TikTok's Content Posting API will accept it as the
 * PULL_FROM_URL source.
 *
 * TikTok rejects `PULL_FROM_URL` whenever the source domain isn't
 * verified under Content Posting API → Domain Verification. We only
 * verified mvpaffiliate.io, not *.supabase.co, so a direct Supabase
 * Storage URL fails with `url_ownership_unverified`.
 *
 * This route bridges that: the actual MP4 lives in Supabase Storage,
 * but TikTok pulls from https://www.mvpaffiliate.io/api/proxy-short/<id>
 * — which IS on our verified domain. We stream the upstream bytes
 * through without buffering the full file in memory.
 *
 * Auth: none. The videoId is a Supabase UUID — practically unguessable,
 * and the only thing returned is the MP4 the user already chose to host
 * on a public-read Supabase bucket. Same effective exposure as the raw
 * Supabase URL.
 *
 * Caching: 1h public, since TikTok may retry the pull and we'd rather
 * Vercel's edge cache shoulders the bandwidth than our Node function.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchWithTimeout } from '@/lib/fetch-timeout'

// Node runtime serverless function. We buffer the upstream body to an
// ArrayBuffer before responding instead of piping a ReadableStream —
// that avoids Vercel's known issue with chunked-transfer-encoding on
// binary streams (which TikTok's CDN rejected, leaving posts stuck on
// PROCESSING_DOWNLOAD). Shorts are well under the function memory cap.
//
// 300s function ceiling — gives us room for a 240 MB worst-case file
// over a slow upstream + a downstream TikTok pull that re-reads it.
export const runtime = 'nodejs'
export const maxDuration = 300

// Pass-through HEAD so TikTok / Instagram CDN crawlers can probe size +
// content-type before initiating the actual download. Some downstream
// fetchers reject the proxy if HEAD returns 405.
export async function HEAD(
  _request: Request,
  { params }: { params: Promise<{ videoId: string }> },
) {
  return serveProxy(_request, await params, true)
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ videoId: string }> },
) {
  return serveProxy(request, await params, false)
}

async function serveProxy(
  request: Request,
  params: { videoId: string },
  headOnly: boolean,
) {
  const t0 = Date.now()
  // Accept either `<uuid>` or `<uuid>.mp4`. TikTok's CDN downloader sniffs
  // the URL extension and prefers an explicit `.mp4` — bare UUIDs work in
  // browsers but get rejected by TikTok's pull-from-URL pre-check.
  const videoId = params.videoId.replace(/\.mp4$/i, '')
  if (!videoId || !/^[0-9a-f-]{36}$/i.test(videoId)) {
    return NextResponse.json({ error: 'Invalid videoId' }, { status: 400 })
  }
  // Log every hit so we can see in Vercel logs whether TikTok actually
  // reached us, what Range it asked for, and what User-Agent it sent.
  const ua = request.headers.get('user-agent') || '-'
  const rangeHdr = request.headers.get('range') || '-'
  // eslint-disable-next-line no-console
  console.log(`[proxy-short] ${headOnly ? 'HEAD' : 'GET'} videoId=${videoId} range=${rangeHdr} ua="${ua}"`)

  // Service role — no user context to scope by since TikTok hits this
  // route unauthenticated.
  const admin = createAdminClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: row } = await admin
    .from('youtube_videos')
    .select('instagram_video_url')
    .eq('id', videoId)
    .maybeSingle()
  const upstreamUrl = row?.instagram_video_url as string | undefined
  if (!upstreamUrl || !/^https:\/\//.test(upstreamUrl)) {
    return NextResponse.json({ error: 'Video not found' }, { status: 404 })
  }

  // Sanity check: only proxy URLs that look like our Supabase Storage
  // hostname. Without this someone could use this route as an open
  // proxy. (Service-role-fetched URLs should always match, but cheap
  // safety belt.)
  // MVP'S OWN STORAGE ONLY (overnight audit, 2026-12-20): any *.supabase.co
  // host was accepted, so a member could point their row at a file in a
  // Supabase project of their own and have it served from MVP's domain.
  try {
    const host = new URL(upstreamUrl).hostname
    let ours: string | null = null
    try { ours = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : null } catch { ours = null }
    const okHost = ours ? host === ours : host.endsWith('.supabase.co') || host.endsWith('.supabase.in')
    if (!okHost) {
      return NextResponse.json({ error: 'Unsupported upstream host' }, { status: 400 })
    }
  } catch {
    return NextResponse.json({ error: 'Bad upstream URL' }, { status: 400 })
  }

  // Forward Range to Supabase. TikTok's downloader uses HTTP Range
  // requests to fetch the MP4 in chunks; without this we'd always
  // respond with the full body (200 OK) even when TikTok asked for
  // bytes 0-1000, breaking its size handshake.
  const range = request.headers.get('range') || undefined
  const upstreamHeaders: Record<string, string> = {}
  if (range) upstreamHeaders.Range = range

  // Stream-fetch from Supabase.
  let upstream: Response
  try {
    upstream = await fetchWithTimeout(upstreamUrl, {
      method: headOnly ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      // NOT the 30s default. This route buffers a whole short (up to ~240 MB
      // worst case, per the note above) and TikTok's CDN pulls it back through
      // here, so a normal slow transfer legitimately runs for minutes. The
      // point of the ceiling is only that a dead upstream cannot hold the
      // function to its own 300s limit, so it sits just under that.
      timeoutMs: 240_000,
    })
  } catch (e) {
    return NextResponse.json({
      error: `Upstream fetch failed: ${e instanceof Error ? e.message : 'unknown'}`,
    }, { status: 502 })
  }
  // 200 OK and 206 Partial Content are both valid downstream responses.
  // Anything else is a real error.
  if (upstream.status !== 200 && upstream.status !== 206) {
    return NextResponse.json({
      error: `Upstream returned ${upstream.status}`,
    }, { status: 502 })
  }

  // Pass-through the headers TikTok's downloader actually cares about.
  const passThrough = [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'etag',
    'last-modified',
  ] as const
  const headers: Record<string, string> = {
    // 1h edge cache — TikTok retries shouldn't re-burn our function time.
    'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    // CORS open so the same URL can also be used as an HTML5 video src
    // on the modal preview without browser blocks.
    'Access-Control-Allow-Origin': '*',
    // Always advertise we support byte-ranges — even if upstream didn't
    // set Accept-Ranges, Supabase does in practice.
    'Accept-Ranges': 'bytes',
  }
  for (const k of passThrough) {
    const v = upstream.headers.get(k)
    if (v) headers[k] = v
  }
  // A VIDEO, AND NOTHING THE BROWSER WOULD RUN (overnight audit, 2026-12-20):
  // the upstream content type was passed through, so an HTML or SVG file
  // would have run as a page on MVP's domain. Only video goes out, it is
  // never sniffed as anything else, and it is sandboxed like proxy-image.
  const upType = (headers['content-type'] || '').toLowerCase().split(';')[0].trim()
  if (upType && !upType.startsWith('video/') && upType !== 'application/octet-stream' && upType !== 'binary/octet-stream') {
    return NextResponse.json({ error: 'Not a video' }, { status: 415 })
  }
  headers['content-type'] = upType.startsWith('video/') ? upType : 'video/mp4'
  headers['X-Content-Type-Options'] = 'nosniff'
  headers['Content-Security-Policy'] = "default-src 'none'; sandbox"


  // HEAD: just headers, no body.
  if (headOnly) {
    // eslint-disable-next-line no-console
    console.log(`[proxy-short] HEAD done videoId=${videoId} status=${upstream.status} len=${headers['content-length'] || '?'} took=${Date.now() - t0}ms`)
    return new NextResponse(null, { status: upstream.status, headers })
  }
  // Buffer to ArrayBuffer instead of piping the ReadableStream. This
  // avoids the Vercel serverless chunked-transfer issue that TikTok's
  // downloader can't handle. A finite Content-Length goes out instead
  // of `Transfer-Encoding: chunked`.
  const buf = await upstream.arrayBuffer()
  // Recompute Content-Length from the actual buffer in case upstream's
  // value disagreed with the bytes we got.
  headers['content-length'] = String(buf.byteLength)
  // eslint-disable-next-line no-console
  console.log(`[proxy-short] GET done videoId=${videoId} status=${upstream.status} bytes=${buf.byteLength} took=${Date.now() - t0}ms`)
  return new NextResponse(buf, {
    status: upstream.status,
    headers,
  })
}
