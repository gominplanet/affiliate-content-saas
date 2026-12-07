import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { encryptIntegrationWrite } from '@/lib/integration-secrets'
import { maybeEncrypt } from '@/lib/secrets'
import { normalizeTier } from '@/lib/tier'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { ytFetch, isQuotaRefusalBody } from '@/lib/youtube-quota'
import { consumeOAuthState, OAUTH_STATE_EXPIRED_MESSAGE } from '@/lib/oauth-state'
import { createAdminClient } from '@/lib/supabase/admin'
import { finishDriveConnect } from '@/lib/google-drive'
import { driveReturnUrl } from '@/lib/drive-return'
import { clearChannelFailures } from '@/lib/channel-health'
import { canUpload } from '@/lib/youtube-upload-grant'

export async function GET(request: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL!
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const error = searchParams.get('error')
  const state = searchParams.get('state')

  // CONSUME THE ONE-TIME STATE FIRST (lib/oauth-state): the cookie is deleted
  // whatever happens next, so a callback URL can never be replayed. The return
  // path and the "add another channel" flag come from the httpOnly cookie, so
  // BOTH the error and success paths can route back to where the flow began.
  const verified = await consumeOAuthState('youtube', state, `${appUrl}/api/auth/youtube/callback`)
  const userId: string | null = verified?.uid ?? null
  let returnTo = ''
  // Re-validate the return path on the way out too: same-origin relative only.
  const rt = verified?.data.rt
  if (typeof rt === 'string' && /^\/(?!\/)/.test(rt)) returnTo = rt
  // True when the user clicked "Connect ANOTHER channel". Lets us tell a real
  // new-channel add from Google handing back the same channel they already have.
  const wantNew = verified?.data.add === true
  // True when the member was sent here to add upload access (intent=upload).
  const wantUpload = verified?.data.up === true

  // Build a redirect that returns to the funnel (returnTo) when present, else
  // the existing /setup destination. Appends the marker query param correctly
  // whether or not the path already has a query string.
  const dest = (params: string) =>
    returnTo
      ? `${appUrl}${returnTo}${returnTo.includes('?') ? '&' : '?'}${params}`
      : `${appUrl}/connect-youtube?${params}`

  if (error || !code) {
    return NextResponse.redirect(dest(`youtube_error=${encodeURIComponent(error || 'no_code')}`))
  }
  // THE STATE MUST BE OURS AND NAME THE SIGNED-IN USER (2026-10-06 security
  // audit). This used to trust the uid in `state` and fall back to the session only when it
  // was missing, so a callback link carrying the attacker's own Google code and
  // no state connected the ATTACKER's channel to whoever clicked it, and every
  // upload of theirs went to a channel they do not own. Every other OAuth
  // callback here already refuses a state that is not the session user.
  {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.redirect(`${appUrl}/login`)
    if (!userId || userId !== user.id) {
      console.warn('[youtube/callback] state mismatch, possible CSRF', { hasState: !!userId, sessionUid: user.id })
      return NextResponse.redirect(dest(`youtube_error=${encodeURIComponent(OAUTH_STATE_EXPIRED_MESSAGE)}`))
    }
  }

  // A GOOGLE DRIVE CONNECT (app/api/auth/google-drive), which comes back here
  // because this is the address registered with Google. Its own exchange and
  // its own table; nothing below runs for it.
  if (verified?.data.drive === true) {
    const done = await finishDriveConnect(createAdminClient(), userId!, code, `${appUrl}/api/auth/youtube/callback`)
    // Back where the connect started (the Video Builder for TRYBE MVP Plus), a same-site path only.
    return NextResponse.redirect(driveReturnUrl(appUrl, verified.data.rt, done.ok ? { ok: true } : { ok: false, error: done.error }))
  }

  let step = 'token_exchange'
  try {
    const redirectUri = `${appUrl}/api/auth/youtube/callback`
    const tokenRes = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    })
    if (!tokenRes.ok) {
      // Surface Google's real reason (redirect_uri_mismatch,
      // invalid_client, invalid_grant…) instead of a generic failure.
      const raw = await tokenRes.text().catch(() => '')
      let detail = raw
      try { const j = JSON.parse(raw); detail = j.error_description || j.error || raw } catch { /* keep raw */ }
      throw new Error(`Token exchange ${tokenRes.status}: ${String(detail).slice(0, 200)} (redirect_uri=${redirectUri})`)
    }
    const tokens = await tokenRes.json() as {
      access_token: string
      refresh_token?: string
      expires_in: number
      scope?: string
    }
    // What Google really gave, for an upload grant: Google's page lets the
    // member untick upload, and that came back looking like success.
    const uploadGiven = canUpload(tokens.scope)
    const uploadUnticked = wantUpload && typeof tokens.scope === 'string' && !uploadGiven
    const UNTICKED = 'Google did not give MVP permission to upload: the box for managing your YouTube videos was left unticked. Press Post again and tick it on Google\u2019s page.'

    // Auto-derive the channel ID from the authorized account so the user
    // never has to paste it (2026-06-12 onboarding simplification). The
    // OAuth'd account already knows its own channel — one channels.list
    // call with mine=true returns it. Best-effort: if it fails we still
    // save the tokens (the manual channel-ID field stays as a fallback),
    // so a transient YouTube API hiccup never blocks the connect.
    step = 'fetch_channel_id'
    let channelId: string | null = null
    let channelTitle: string | null = null
    let quotaRefused = false
    try {
      // Through the counter like every other YouTube call (lib/youtube-quota).
      const chRes = await ytFetch(
        'https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true',
        { headers: { Authorization: `Bearer ${tokens.access_token}` } },
      )
      if (chRes.ok) {
        const data = await chRes.json() as { items?: Array<{ id?: string; snippet?: { title?: string } }> }
        channelId = data.items?.[0]?.id ?? null
        channelTitle = data.items?.[0]?.snippet?.title ?? null
      } else {
        quotaRefused = isQuotaRefusalBody(await chRes.text().catch(() => ''))
      }
    } catch { /* leave channelId null — manual field remains the fallback */ }

    step = 'save_token'
    const supabase = await createServerClient()
    const expiry = Date.now() + tokens.expires_in * 1000

    // Helper: write the OAuth tokens (and channel id when resolved) to the
    // legacy integrations singleton. This stays the source of truth for the
    // DEFAULT channel until Phase 3 reads everything via youtube_channels.
    const writeIntegrations = async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: saveErr } = await supabase.from('integrations').upsert(
        encryptIntegrationWrite({
          user_id: userId,
          youtube_oauth_access_token: tokens.access_token,
          ...(tokens.refresh_token && { youtube_oauth_refresh_token: tokens.refresh_token }),
          youtube_oauth_token_expiry: expiry,
          ...(channelId && { youtube_channel_id: channelId }),
        }),
        { onConflict: 'user_id' },
      )
      if (saveErr) throw new Error(saveErr.message || 'token save failed')
      // A fresh, working token — drop any "YouTube needs reconnecting" flag so
      // the dashboard banner clears at once instead of waiting for the next probe.
      try { const { clearConnectionHealth } = await import('@/lib/connection-probe'); await clearConnectionHealth(supabase, userId, 'youtube') } catch { /* non-fatal */ }
      // AND ITS FAILED POSTS, as every other platform's reconnect does
      // (lib/channel-health). Without it the "YouTube needs reconnecting"
      // alert came back after a good reconnect, until some later post
      // happened to work (Seb, 2026-12-03: "asking to reconnect youtube every time").
      await clearChannelFailures(supabase, userId!, 'youtube')
    }

    if (!channelId) {
      // A USED-UP ALLOWANCE, WITH CHANNELS ALREADY CONNECTED. MVP cannot tell
      // which channel this login is, and the legacy save below would put it
      // over the DEFAULT channel's token (the hijack the multi-channel path
      // guards against) while saying "connected". Nothing is saved; it says so.
      if (quotaRefused) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { count: have } = await (supabase as any).from('youtube_channels')
          .select('id', { count: 'exact', head: true }).eq('user_id', userId)
        if (((have as number | null) ?? 0) > 0) {
          return NextResponse.redirect(dest(`youtube_error=${encodeURIComponent('YouTube’s daily allowance is used up, so MVP could not ask which channel you signed in with. Nothing was changed. Connect again after midnight Pacific.')}`))
        }
      }
      // Couldn't identify the channel — legacy save only (the manual
      // channel-ID field on /connect-youtube remains the fallback).
      await writeIntegrations()
      if (uploadUnticked) return NextResponse.redirect(dest(`youtube_error=${encodeURIComponent(UNTICKED)}`))
      return NextResponse.redirect(dest(`youtube_oauth_connected=1${wantUpload && uploadGiven ? '&yt_up=1' : ''}`))
    }

    // ── Multi-channel (migration 127) ──────────────────────────────────────
    // Record this channel in youtube_channels so a Pro user can run several
    // channels (a default per WP site + pull from others). Re-connecting an
    // existing channel just refreshes its tokens; a brand-new channel beyond
    // the first is gated to Pro.
    step = 'save_channel'
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any
    const { data: existing } = await sb
      .from('youtube_channels')
      .select('id, is_default')
      .eq('user_id', userId)
      .eq('channel_id', channelId)
      .maybeSingle()
    const { count } = await sb
      .from('youtube_channels')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
    const total = (count as number | null) ?? 0

    if (existing) {
      // Re-connect / token refresh — update tokens + title, keep is_default.
      await sb.from('youtube_channels').update({
        oauth_access_token: maybeEncrypt(tokens.access_token),
        ...(tokens.refresh_token ? { oauth_refresh_token: maybeEncrypt(tokens.refresh_token) } : {}),
        oauth_token_expiry: expiry,
        ...(channelTitle ? { channel_title: channelTitle } : {}),
      }).eq('id', existing.id)
    } else {
      // New channel. The FIRST channel is free for everyone (it's their main
      // account); additional channels are a Pro feature.
      if (total >= 1) {
        const { data: intRow } = await sb.from('integrations').select('tier').eq('user_id', userId).maybeSingle()
        const tier = normalizeTier((intRow as { tier?: string } | null)?.tier)
        if (tier !== 'pro' && tier !== 'admin') {
          return NextResponse.redirect(dest('youtube_error=multi_channel_is_pro'))
        }
      }
      await sb.from('youtube_channels').insert({
        user_id: userId,
        channel_id: channelId,
        channel_title: channelTitle,
        oauth_access_token: maybeEncrypt(tokens.access_token),
        oauth_refresh_token: tokens.refresh_token ? maybeEncrypt(tokens.refresh_token) : null,
        oauth_token_expiry: expiry,
        is_default: total === 0, // the first channel becomes the default
        display_order: total,
      })
    }

    // Keep the legacy integrations singleton in sync ONLY for the DEFAULT
    // channel, so connecting an ADDITIONAL channel never hijacks the existing
    // default (or its push token) before the Phase-3 picker lands.
    const isDefaultChannel = existing ? existing.is_default : total === 0
    if (isDefaultChannel) await writeIntegrations()

    // The user clicked "Connect ANOTHER channel" but Google handed back a
    // channel they already have (almost always: their 2nd channel is a Brand
    // Account under the same Google login, and the account chooser can't reach
    // it). Tokens were refreshed, but no new channel was added — say so clearly
    // instead of a misleading "connected!".
    if (existing && wantNew) {
      return NextResponse.redirect(dest('youtube_error=same_channel'))
    }

    // AN UPLOAD GRANT, SAID AS WHAT HAPPENED. Upload access on a channel
    // that is not the default does not let MVP post to the default, which
    // is where Shorts go: say both names, so the next try picks the right one.
    if (uploadUnticked) return NextResponse.redirect(dest(`youtube_error=${encodeURIComponent(UNTICKED)}`))
    if (wantUpload && !isDefaultChannel) {
      const { data: def } = await sb.from('youtube_channels').select('channel_title').eq('user_id', userId).eq('is_default', true).maybeSingle()
      const defTitle = (def as { channel_title?: string | null } | null)?.channel_title || 'your default channel'
      const got = channelTitle || 'another channel'
      return NextResponse.redirect(dest(`youtube_error=${encodeURIComponent(`Google gave upload access to ${got}, but MVP posts to ${defTitle}. Press Post again and choose ${defTitle} in Google\u2019s list.`)}`))
    }

    // Pass the connected channel's name back so the UI can show WHICH channel was
    // connected. Lets a user spot immediately if Google handed back the wrong one
    // (the root of most "second channel won't publish" confusion).
    const chParam = channelTitle ? `&yt_ch=${encodeURIComponent(channelTitle)}` : ''
    return NextResponse.redirect(dest(`youtube_oauth_connected=1${chParam}${wantUpload && uploadGiven ? '&yt_up=1' : ''}`))
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    // eslint-disable-next-line no-console
    console.error(`[youtube callback] ${step} failed:`, msg)
    const detail = encodeURIComponent(`${step}: ${msg}`.slice(0, 300))
    return NextResponse.redirect(dest(`youtube_error=${detail}`))
  }
}
