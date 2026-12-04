'use client'

/**
 * /connect-youtube — a focused, standalone YouTube connection page.
 *
 * YouTube is the most important integration (it's what every video→blog flow
 * starts from), so it gets its own SET UP entry rather than being buried in the
 * full Connect Socials grid. Reuses the same OAuth start/callback + disconnect
 * endpoints as the funnel and the Settings panel — single source of truth for
 * the token; this page is just a dedicated surface for it.
 */

import { useEffect, useState, useCallback } from 'react'
import PageHero from '@/components/layout/PageHero'
import { createBrowserClient } from '@/lib/supabase/client'
import { Youtube, Check, Loader2, LogOut, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { YouTubeChannelsManager } from '@/components/youtube/YouTubeChannelsManager'
import { YouTubeDescriptionSettings } from '@/components/youtube/YouTubeDescriptionSettings'

export default function ConnectYouTubePage() {
  const [loading, setLoading] = useState(true)
  const [connected, setConnected] = useState(false)
  const [channelId, setChannelId] = useState<string | null>(null)
  // Bumped after connect/disconnect so the channels list below re-fetches
  // instead of showing a stale row.
  const [channelsNonce, setChannelsNonce] = useState(0)
  const [disconnecting, setDisconnecting] = useState(false)

  const load = useCallback(async () => {
    try {
      const supabase = createBrowserClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).from('integrations')
        .select('youtube_oauth_access_token, youtube_channel_id')
        .eq('user_id', user.id).maybeSingle()
      setConnected(!!data?.youtube_oauth_access_token)
      setChannelId(data?.youtube_channel_id ?? null)
    } catch { /* leave as not-connected */ }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  // The OAuth callback returns here (returnTo=/connect-youtube) with a result
  // marker — surface it, refresh, then strip the params.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const ok = sp.get('youtube_oauth_connected')
    const err = sp.get('youtube_error')
    if (!ok && !err) return
    if (ok) {
      // Show WHICH channel connected so a wrong pick (Brand Account mixup) is
      // obvious right away instead of only surfacing as a 403 at publish time.
      const ch = sp.get('yt_ch')
      toast.success(ch ? `Connected: ${ch}. If that isn’t the channel your videos are on, disconnect and reconnect, picking the right one.` : 'YouTube connected.', { duration: ch ? 9000 : 4000 })
      void load()
    }
    else if (err) {
      const decoded = decodeURIComponent(err)
      if (decoded === 'multi_channel_is_pro') {
        toast.error('Connecting more than one YouTube channel is a Pro feature.', {
          action: { label: 'Upgrade', onClick: () => { window.location.href = '/pricing' } },
        })
      } else if (decoded === 'va_owner_connects') {
        // A Virtual Assistant: Google sign-in would connect their own empty
        // account, so it is stopped before Google and this says what works.
        toast.error('You are signed in as a VA on someone else’s team, so Google sign-in would connect your own login instead of the account you work in. Use Connect it by link further down this page to add the channel, or ask the account owner to press Connect YouTube once from their login.', { duration: 14000 })
      } else if (decoded === 'same_channel') {
        // Not a failure — Google returned a channel they already had. Tell them
        // how to actually reach the other one.
        toast('That’s the channel you already connected. To add a different one, sign in with the other Google account, or if it’s a Brand channel on the same login, switch your active YouTube channel at youtube.com first, then click “Connect another channel” again.', { duration: 12000 })
        void load()
      } else {
        toast.error(`Couldn’t connect YouTube: ${decoded}`)
      }
    }
    const url = new URL(window.location.href)
    url.searchParams.delete('youtube_oauth_connected')
    url.searchParams.delete('youtube_error')
    url.searchParams.delete('yt_ch')
    window.history.replaceState({}, '', url.pathname)
  }, [load])

  async function disconnect() {
    setDisconnecting(true)
    try {
      const res = await fetch('/api/auth/youtube/disconnect', { method: 'POST' })
      if (res.ok) { toast.success('YouTube disconnected.'); setConnected(false); setChannelId(null); setChannelsNonce(n => n + 1) }
      else toast.error('Could not disconnect. Try again.')
    } catch { toast.error('Something went wrong. Try again.') }
    finally { setDisconnecting(false) }
  }

  return (
    <>
      <PageHero
        title="YouTube"
        subtitle="The heart of MVP. Connect once and we can pull your videos and drafts to turn any of them into a blog post. One click, sign in with Google, done. We figure out your channel automatically."
      />

      <div className="max-w-2xl">
        <div data-tour="yt-connect" className="card p-6">
          <div className="flex items-center gap-3 mb-4">
            <span className="grid place-items-center w-10 h-10 rounded-xl bg-[#ff0000]/10 text-[#ff0000]">
              <Youtube size={20} />
            </span>
            <div className="flex-1">
              <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">YouTube</p>
              <p className="text-xs text-[#6e6e73] dark:text-[#8e8e93]">
                {loading ? 'Checking connection…' : connected ? 'Connected' : 'Not connected yet'}
              </p>
            </div>
            {!loading && connected && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#34c759]">
                <Check size={14} /> Connected
              </span>
            )}
          </div>

          {loading ? (
            <Loader2 size={18} className="animate-spin text-[#86868b]" />
          ) : connected ? (
            <div className="space-y-3">
              {channelId && (
                <p className="text-xs text-[#6e6e73] dark:text-[#8e8e93]">
                  Channel ID: <code className="font-mono text-[11px] bg-black/5 dark:bg-white/10 px-1.5 py-0.5 rounded">{channelId}</code>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <a href="/co-pilot" className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white bg-[#7C3AED] hover:bg-[#6d28d9] transition-colors">
                  Open YouTube Co-Pilot <ExternalLink size={13} />
                </a>
                <button
                  onClick={disconnect}
                  disabled={disconnecting}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#6e6e73] dark:text-[#ebebf0] hover:bg-black/[0.03] disabled:opacity-50 transition-colors"
                >
                  {disconnecting ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />} Disconnect
                </button>
              </div>
            </div>
          ) : (
            <a
              href="/api/auth/youtube?returnTo=/connect-youtube"
              className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white bg-[#7C3AED] hover:bg-[#6d28d9] transition-colors"
            >
              <Youtube size={16} /> Connect YouTube
            </a>
          )}
        </div>

        {/* Channel manager — set a default, per-site mapping, remove, and connect
            a channel by its URL (the reliable path for Brand Accounts OAuth can't
            pick). Rendered regardless of OAuth state so the URL-connect option is
            always reachable; it self-hides while loading. */}
        {!loading && <YouTubeChannelsManager refreshNonce={channelsNonce} />}

        <p className="text-xs text-[#86868b] dark:text-[#8e8e93] mt-3">
          Need to connect Instagram, TikTok, Pinterest, X and the rest? Those live on{' '}
          <a href="/connect-socials" className="text-[#7C3AED] hover:underline">Connect Socials</a>.
        </p>
      </div>

      {/* What MVP adds to every YouTube description Co-Pilot writes. Slightly
          wider than the connect card so the name → link rows have room. */}
      <div className="max-w-3xl">
        <YouTubeDescriptionSettings />
      </div>
    </>
  )
}
