// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Bust a member's YouTube video cache so the next load scans afresh (after an
// Apply push, a channel switch or a disconnect). Moved here from
// app/api/youtube/drafts/route.ts (overnight audit, 2026-12-20): a route file
// may export only its handlers and route settings, and Next.js refuses a build
// whose route exports anything else.

import type { createServerClient } from '@/lib/supabase/server'

export async function bustYouTubeCache(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabase as any)
    .from('youtube_video_cache')
    .update({ cached_at: new Date(0).toISOString() })
    .eq('user_id', userId)
}
