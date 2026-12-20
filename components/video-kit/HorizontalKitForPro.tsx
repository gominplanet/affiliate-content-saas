'use client'
// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// THE MVP HORIZONTAL VIDEO KIT, WHERE A PRO MEMBER MAKES VIDEOS (Seb,
// 2026-12-20: "This is what's going to replace any form of editing for
// YouTube videos and Amazon videos as well. So have this available to any
// paying MVP Pro affiliate"). The kit banner (components/trybe/VideoKitBanner)
// with the horizontal kit's words, shown only when the account's plan is Pro
// or the team (lib/video-kit horizontalKitFor). Folds to one line, remembered
// per browser, and never goes away.

import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { HORIZONTAL_KIT, horizontalKitFor } from '@/lib/video-kit'
import VideoKitBanner from '@/components/trybe/VideoKitBanner'

export default function HorizontalKitForPro({ className = '' }: { className?: string }) {
  const tier = useEffectiveTier()
  if (!horizontalKitFor(tier)) return null
  return <div className={className}><VideoKitBanner kit={HORIZONTAL_KIT} /></div>
}
