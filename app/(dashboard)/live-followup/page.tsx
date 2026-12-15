/**
 * /live-followup — Amazon Live follow-up (Pro). Drafts only.
 * Clips and a roundup post from a Live replay; see lib/live-followup.ts.
 */
'use client'

import { Loader2 } from 'lucide-react'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import ProUpgradePanel from '@/components/upgrade/ProUpgradePanel'
import { canUsePreview, hadPreview } from '@/lib/labs-preview'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import VideoEditingOff from '@/components/ui/VideoEditingOff'
import LiveFollowup from '@/components/labs/LiveFollowup'

export default function LiveFollowupPage() {
  const tier = useEffectiveTier()

  if (tier !== null && canUsePreview('live_followup', tier)) return <>{VIDEO_EDITING_OFF && <div className="max-w-5xl mx-auto px-4 pt-4"><VideoEditingOff feature="Live follow-up" team /></div>}<LiveFollowup /></>
  // VIDEO EDITING SWITCHED OFF (lib/video-editing): its clips are editing. Said as that, never as an upgrade.
  if (tier !== null && hadPreview('live_followup', tier)) return <div className="max-w-3xl mx-auto px-4 py-6"><VideoEditingOff feature="Live follow-up" /></div>
  // Not on this plan: say so, never a silent bounce.
  if (tier !== null) return <ProUpgradePanel feature="Live follow-up" body="Live follow-up turns an Amazon Live replay into one clip per product and a post listing everything you showed, ready to review and post." />

  return (
    <div className="flex items-center justify-center py-24 text-sm text-[#86868b] dark:text-[#8e8e93]">
      <Loader2 size={16} className="animate-spin" />
    </div>
  )
}
